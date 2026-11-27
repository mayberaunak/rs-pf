type SceneLayer = {
  id?: string;
  layerType?: string;
  type?: string;
  compiledFragmentShaders?: string[];
};

export type SceneData = {
  layers: SceneLayer[];
};

type Target = {
  framebuffer: WebGLFramebuffer;
  texture: WebGLTexture;
  width: number;
  height: number;
};

export type SceneRenderer = {
  resize: () => void;
  render: (nowMs: number) => void;
  dispose: () => void;
  setPointer: (clientX: number, clientY: number, bounds: DOMRect) => void;
};

const VERTEX_SHADER = `#version 300 es
in vec2 aPosition;
out vec2 vTextureCoord;
out vec3 vVertexPosition;
void main() {
  vTextureCoord = aPosition * 0.5 + 0.5;
  vVertexPosition = vec3(aPosition, 0.0);
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`;

const LAYER_VERTEX_SHADER = `#version 300 es
in vec2 aPosition;
uniform vec4 uRect;
out vec2 vTextureCoord;
out vec3 vVertexPosition;
void main() {
  vec2 local = aPosition * 0.5 + 0.5;
  vec2 artboardPosition = uRect.xy + local * uRect.zw;
  vec2 clipPosition = artboardPosition * 2.0 - 1.0;
  vTextureCoord = local;
  vVertexPosition = vec3(clipPosition, 0.0);
  gl_Position = vec4(clipPosition, 0.0, 1.0);
}`;

const OVER_SHADER = `#version 300 es
precision highp float;
in vec2 vTextureCoord;
uniform sampler2D uBgTexture;
uniform sampler2D uTexture;
out vec4 fragColor;
void main() {
  vec4 background = texture(uBgTexture, vTextureCoord);
  vec4 foreground = texture(uTexture, vTextureCoord);
  fragColor = vec4(foreground.rgb + background.rgb * (1.0 - foreground.a), 1.0);
}`;

const WHITE_SHADER = `#version 300 es
precision highp float;
in vec2 vTextureCoord;
uniform sampler2D uTexture;
out vec4 fragColor;
void main() {
  vec4 color = texture(uTexture, vTextureCoord);
  float alpha = smoothstep(0.92, 1.0, color.a);
  fragColor = vec4(mix(vec3(1.0), color.rgb, alpha), 1.0);
}`;

class Program {
  readonly handle: WebGLProgram;
  private readonly locations = new Map<string, WebGLUniformLocation | null>();

  constructor(
    private readonly gl: WebGL2RenderingContext,
    fragmentSource: string,
    vertexSource = VERTEX_SHADER,
  ) {
    const vertex = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
    const fragment = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
    const program = gl.createProgram();
    if (!program) {
      throw new Error("Unable to create WebGL program");
    }
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program) ?? "Unknown link error";
      gl.deleteProgram(program);
      throw new Error(`WebGL program link failed: ${log}`);
    }
    this.handle = program;
  }

  use(): void {
    this.gl.useProgram(this.handle);
  }

  private location(name: string): WebGLUniformLocation | null {
    if (!this.locations.has(name)) {
      this.locations.set(name, this.gl.getUniformLocation(this.handle, name));
    }
    return this.locations.get(name) ?? null;
  }

  float(name: string, value: number): void {
    const location = this.location(name);
    if (location) this.gl.uniform1f(location, value);
  }

  vec2(name: string, x: number, y: number): void {
    const location = this.location(name);
    if (location) this.gl.uniform2f(location, x, y);
  }

  vec4(name: string, x: number, y: number, z: number, w: number): void {
    const location = this.location(name);
    if (location) this.gl.uniform4f(location, x, y, z, w);
  }

  sampler(name: string, texture: WebGLTexture, unit: number): void {
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(this.gl.TEXTURE_2D, texture);
    const location = this.location(name);
    if (location) this.gl.uniform1i(location, unit);
  }

  dispose(): void {
    this.gl.deleteProgram(this.handle);
  }
}

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) {
    throw new Error("Unable to create WebGL shader");
  }
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? "Unknown compile error";
    gl.deleteShader(shader);
    throw new Error(`WebGL shader compile failed: ${log}`);
  }
  return shader;
}

function makeTexture(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  source?: TexImageSource,
): WebGLTexture {
  const texture = gl.createTexture();
  if (!texture) {
    throw new Error("Unable to create WebGL texture");
  }
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  if (source) {
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  } else {
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      width,
      height,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null,
    );
  }
  return texture;
}

function makeTarget(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
): Target {
  const texture = makeTexture(gl, width, height);
  const framebuffer = gl.createFramebuffer();
  if (!framebuffer) {
    throw new Error("Unable to create WebGL framebuffer");
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(
    gl.FRAMEBUFFER,
    gl.COLOR_ATTACHMENT0,
    gl.TEXTURE_2D,
    texture,
    0,
  );
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
    throw new Error("WebGL framebuffer is incomplete");
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { framebuffer, texture, width, height };
}

function layerShader(scene: SceneData, id: string): string {
  const layer = scene.layers.find((item) => item.id === id);
  const shader = layer?.compiledFragmentShaders?.[0];
  if (!shader) throw new Error(`Missing shader for layer ${id}`);
  return shader;
}

function typedLayerShader(scene: SceneData, type: string): string {
  const layer = scene.layers.find((item) => item.layerType === "effect" && item.type === type);
  const shader = layer?.compiledFragmentShaders?.[0];
  if (!shader) throw new Error(`Missing shader for effect ${type}`);
  return shader;
}

function shapeShader(scene: SceneData): string {
  const layer = scene.layers.find((item) => item.layerType === "shape");
  const shader = layer?.compiledFragmentShaders?.[0];
  if (!shader) throw new Error("Missing shader for shape layer");
  return shader;
}

function fogShaders(scene: SceneData): string[] {
  const layer = scene.layers.find((item) => item.id === "fog");
  const shaders = layer?.compiledFragmentShaders;
  if (!shaders || shaders.length !== 5) throw new Error("Missing fog shaders");
  return shaders;
}

function backOut(x: number): number {
  const c1 = 1.70158;
  return 1 + (c1 + 1) * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

export function createSceneRenderer(
  canvas: HTMLCanvasElement,
  scene: SceneData,
  sourceImage: HTMLImageElement,
): SceneRenderer {
  const context = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
  });
  if (!context) throw new Error("WebGL2 is unavailable");
  const gl: WebGL2RenderingContext = context;

  const programs = {
    image: new Program(gl, layerShader(scene, "image"), LAYER_VERTEX_SHADER),
    polar: new Program(gl, layerShader(scene, "polar")),
    fog: fogShaders(scene).map((source) => new Program(gl, source)),
    glass: new Program(gl, layerShader(scene, "3d_shape")),
    caustics: new Program(gl, typedLayerShader(scene, "caustics")),
    shape: new Program(gl, shapeShader(scene)),
    over: new Program(gl, OVER_SHADER),
    white: new Program(gl, WHITE_SHADER),
  };
  const allPrograms = [
    programs.image,
    programs.polar,
    ...programs.fog,
    programs.glass,
    programs.caustics,
    programs.shape,
    programs.over,
    programs.white,
  ];

  const vao = gl.createVertexArray();
  const buffer = gl.createBuffer();
  if (!vao || !buffer) throw new Error("Unable to create WebGL geometry");
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    gl.STATIC_DRAW,
  );
  const position = gl.getAttribLocation(programs.image.handle, "aPosition");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  const sourceTexture = makeTexture(gl, 1, 1, sourceImage);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.clearColor(1, 1, 1, 1);

  let width = 1;
  let height = 1;
  let artboardWidth = 1;
  let artboardHeight = 1;
  const dpr = 1.5;
  let targets: Target[] = [];
  let fogWidth = 1;
  let fogHeight = 1;
  const mouse = { x: 0.5, y: 0.5, targetX: 0.5, targetY: 0.5 };
  const startedAt = performance.now();

  function disposeTargets(): void {
    for (const target of targets) {
      gl.deleteFramebuffer(target.framebuffer);
      gl.deleteTexture(target.texture);
    }
    targets = [];
  }

  function resize(): void {
    artboardWidth = 1000;
    artboardHeight = 700;
    const nextWidth = Math.max(1, Math.round(artboardWidth * dpr));
    const nextHeight = Math.max(1, Math.round(artboardHeight * dpr));
    if (nextWidth === width && nextHeight === height && targets.length > 0) return;
    width = nextWidth;
    height = nextHeight;
    canvas.width = width;
    canvas.height = height;
    disposeTargets();
    fogWidth = Math.max(1, Math.ceil(width / 4));
    fogHeight = Math.max(1, Math.ceil(height / 4));
    // image, polar, four fog blurs, fog composite, glass, glass-over, caustics, shape
    targets = [
      makeTarget(gl, width, height),
      makeTarget(gl, width, height),
      makeTarget(gl, fogWidth, fogHeight),
      makeTarget(gl, fogWidth, fogHeight),
      makeTarget(gl, fogWidth, fogHeight),
      makeTarget(gl, fogWidth, fogHeight),
      makeTarget(gl, width, height),
      makeTarget(gl, width, height),
      makeTarget(gl, width, height),
      makeTarget(gl, width, height),
      makeTarget(gl, width, height),
    ];
  }

  function pass(
    program: Program,
    target: Target | null,
    setup: (program: Program) => void,
  ): void {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target?.framebuffer ?? null);
    gl.viewport(0, 0, target?.width ?? width, target?.height ?? height);
    program.use();
    setup(program);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function render(nowMs: number): void {
    resize();
    const elapsedMs = nowMs - startedAt;
    const time = (elapsedMs / 1000) * 60;
    mouse.x += (mouse.targetX - mouse.x) * 0.08;
    mouse.y += (mouse.targetY - mouse.y) * 0.08;
    const appearProgress = Math.min(1, Math.max(0, (elapsedMs - 200) / 675));
    const scale = 0.05 + (0.636 - 0.05) * backOut(appearProgress);

    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.bindFramebuffer(gl.FRAMEBUFFER, targets[0].framebuffer);
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.clearColor(1, 1, 1, 1);

    const layerWidth = 450 / artboardWidth;
    const layerHeight = (450 / (1376 / 768)) / artboardHeight;
    pass(programs.image, targets[0], (p) => {
      p.sampler("uSourceImage", sourceTexture, 0);
      p.vec2("uArtboardResolution", artboardWidth, artboardHeight);
      p.vec2("uMousePos", mouse.x, mouse.y);
      p.vec4(
        "uRect",
        (1 - layerWidth) / 2,
        (1 - layerHeight) / 2,
        layerWidth,
        layerHeight,
      );
    });

    pass(programs.polar, targets[1], (p) => {
      p.sampler("uTexture", targets[0].texture, 0);
      p.float("uTime", time * 0.25);
      p.vec2("uMousePos", mouse.x, mouse.y);
      p.vec2("uResolution", width, height);
    });

    let input = targets[1].texture;
    for (let index = 0; index < 4; index += 1) {
      const output = targets[2 + index];
      pass(programs.fog[index], output, (p) => {
        p.sampler("uTexture", input, 0);
        p.float("uTime", time * 0.5);
        p.vec2("uMousePos", mouse.x, mouse.y);
        p.vec2("uResolution", fogWidth, fogHeight);
      });
      input = output.texture;
    }

    pass(programs.fog[4], targets[6], (p) => {
      p.sampler("uTexture", input, 0);
      p.sampler("uBgTexture", targets[1].texture, 1);
      p.float("uTime", time * 0.5);
      p.vec2("uMousePos", mouse.x, mouse.y);
      p.vec2("uResolution", width, height);
    });

    pass(programs.white, targets[7], (p) => {
      p.sampler("uTexture", targets[6].texture, 0);
    });

    pass(programs.glass, targets[8], (p) => {
      p.sampler("uTexture", targets[7].texture, 0);
      p.float("uScale", scale);
      p.float("uTime", time * 0.08);
      p.vec2("uMousePos", mouse.x, mouse.y);
      p.vec2("uResolution", width, height);
    });

    pass(programs.over, targets[9], (p) => {
      p.sampler("uBgTexture", targets[7].texture, 0);
      p.sampler("uTexture", targets[8].texture, 1);
    });

    pass(programs.caustics, targets[10], (p) => {
      p.sampler("uTexture", targets[9].texture, 0);
      p.float("uTime", time * 0.5);
      p.float("uDistortion", 0);
      p.float("uMix", 0);
      p.vec2("uMousePos", mouse.x, mouse.y);
      p.vec2("uResolution", width, height);
    });

    pass(programs.shape, null, (p) => {
      p.sampler("uBgTexture", targets[10].texture, 0);
      p.vec2("uArtboardResolution", artboardWidth, artboardHeight);
      p.vec2("uMousePos", mouse.x, mouse.y);
    });
  }

  function dispose(): void {
    disposeTargets();
    gl.deleteTexture(sourceTexture);
    gl.deleteBuffer(buffer);
    gl.deleteVertexArray(vao);
    for (const program of allPrograms) program.dispose();
  }

  return {
    resize,
    render,
    dispose,
    setPointer(clientX: number, clientY: number, bounds: DOMRect) {
      mouse.targetX = Math.min(1, Math.max(0, (clientX - bounds.left) / bounds.width));
      mouse.targetY = Math.min(1, Math.max(0, 1 - (clientY - bounds.top) / bounds.height));
    },
  };
}
