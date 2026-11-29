import { ConsoleStdout, File, OpenFile, WASI } from '@bjorn3/browser_wasi_shim';
import { buildClangArgs } from '../lib/flags.ts';
import { appendCapped } from '../lib/output.ts';
import type { RunRequest, WorkerMessage } from './messages.ts';

const OUTPUT_CAP = 1024 * 1024;
const encoder = new TextEncoder();

const post = (message: WorkerMessage) => self.postMessage(message);

type Stream = 'stdout' | 'stderr' | 'diagnostics';

/** Keeps a 1 MiB UTF-8 cap per stream and emits only the text that fit. */
function cappedEmitter(stream: Stream) {
  let text = '';
  let truncated = false;
  return {
    emit(line: string) {
      const result = appendCapped(text, line, OUTPUT_CAP);
      const appended = result.text.slice(text.length);
      text = result.text;
      truncated = truncated || result.truncated;
      if (appended) post({ type: 'output', stream, text: appended });
    },
    get truncated() {
      return truncated;
    },
  };
}

/** Splits byte chunks into lines; callers flush a trailing partial line. */
class LineBuffer {
  private pending = '';
  private decoder = new TextDecoder('utf-8');

  constructor(private readonly emit: (line: string) => void) {}

  write(bytes: Uint8Array | null) {
    if (bytes === null) {
      this.flush();
      return;
    }
    this.pending += this.decoder.decode(bytes, { stream: true });
    const lines = this.pending.split('\n');
    this.pending = lines.pop() ?? '';
    for (const line of lines) this.emit(`${line}\n`);
  }

  flush() {
    if (this.pending) {
      this.emit(this.pending);
      this.pending = '';
    }
    const tail = this.decoder.decode();
    if (tail) this.emit(tail);
  }
}

self.onmessage = async (event: MessageEvent<RunRequest>) => {
  const request = event.data;
  if (request?.type !== 'run') return;

  const startedAt = performance.now();
  const diagnostics = cappedEmitter('diagnostics');
  const stdout = cappedEmitter('stdout');
  const stderr = cappedEmitter('stderr');
  const diagnosticLines: string[] = [];
  const diagnosticBuffer = new LineBuffer((line) => {
    diagnosticLines.push(line);
    diagnostics.emit(line);
  });

  try {
    post({ type: 'status', phase: 'loading', progress: 'Loading Clang 21' });
    const bundle = (await import(/* @vite-ignore */ request.toolchainUrl)) as {
      commands: Record<
        string,
        (
          args: string[],
          files: Record<string, string | Uint8Array>,
          options?: {
            stdout?: (bytes: Uint8Array | null) => void;
            stderr?: (bytes: Uint8Array | null) => void;
            decodeASCII?: boolean;
          },
        ) => Promise<Record<string, Uint8Array | string>>
      >;
    };

    post({ type: 'status', phase: 'compiling', progress: 'Compiling main.c' });
    const files = await bundle.commands['clang'](
      buildClangArgs(request.standard, []),
      { 'main.c': request.code },
      {
        stdout: (bytes) => diagnosticBuffer.write(bytes),
        stderr: (bytes) => diagnosticBuffer.write(bytes),
        decodeASCII: false,
      },
    );
    diagnosticBuffer.flush();

    const compiled = files['main.wasm'];
    if (!compiled) {
      const firstError = diagnosticLines.find((line) => /\b(error|fatal error)\b/i.test(line));
      post({
        type: 'error',
        message: firstError?.trim() || 'Compilation failed without a diagnostic.',
      });
      return;
    }

    post({ type: 'status', phase: 'running', progress: 'Running main.wasm' });
    const binary = new Uint8Array(
      compiled instanceof Uint8Array ? compiled : encoder.encode(String(compiled)),
    );
    const module = await WebAssembly.compile(binary);
    const stdoutBuffer = new LineBuffer(stdout.emit);
    const stderrBuffer = new LineBuffer(stderr.emit);
    const wasi = new WASI(
      ['main'],
      [],
      [
        new OpenFile(new File(encoder.encode(request.stdin))),
        new ConsoleStdout((bytes) => stdoutBuffer.write(bytes)),
        new ConsoleStdout((bytes) => stderrBuffer.write(bytes)),
      ],
    );
    const instance = await WebAssembly.instantiate(module, {
      wasi_snapshot_preview1: wasi.wasiImport,
    } as WebAssembly.Imports);
    const exitCode = wasi.start(instance as Parameters<typeof wasi.start>[0]);
    stdoutBuffer.flush();
    stderrBuffer.flush();

    post({
      type: 'result',
      exitCode,
      truncated: diagnostics.truncated || stdout.truncated || stderr.truncated,
      durationMs: Math.round(performance.now() - startedAt),
    });
  } catch (error) {
    post({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
};
