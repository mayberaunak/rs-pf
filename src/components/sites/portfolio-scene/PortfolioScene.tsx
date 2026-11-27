"use client";

import { useEffect, useRef, useState } from "react";
import {
  createSceneRenderer,
  type SceneData,
  type SceneRenderer,
} from "./scene-renderer";
import styles from "./portfolio-scene.module.css";

const ASSET_BASE = "/sites/portfolio-scene";

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Could not load ${src}`));
    image.src = src;
  });
}

export function PortfolioScene() {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let disposed = false;
    let frame = 0;
    let renderer: SceneRenderer | undefined;

    const handlePointer = (event: PointerEvent) => {
      const stage = stageRef.current;
      if (!stage || !renderer) return;
      renderer.setPointer(event.clientX, event.clientY, stage.getBoundingClientRect());
    };

    const handleResize = () => renderer?.resize();

    async function start() {
      try {
        const [sceneResponse, sourceImage] = await Promise.all([
          fetch(`${ASSET_BASE}/scene.json`),
          loadImage(`${ASSET_BASE}/wasteland.png`),
        ]);
        if (!sceneResponse.ok) {
          throw new Error(`Scene request failed with ${sceneResponse.status}`);
        }
        const scene = (await sceneResponse.json()) as SceneData;
        if (disposed || !canvasRef.current) return;
        renderer = createSceneRenderer(canvasRef.current, scene, sourceImage);
        renderer.resize();

        const draw = (now: number) => {
          renderer?.render(now);
          frame = requestAnimationFrame(draw);
        };
        frame = requestAnimationFrame(draw);
      } catch (cause) {
        if (!disposed) {
          setError(cause instanceof Error ? cause.message : "Scene failed to load");
        }
      }
    }

    void start();
    window.addEventListener("pointermove", handlePointer);
    window.addEventListener("resize", handleResize);

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", handlePointer);
      window.removeEventListener("resize", handleResize);
      renderer?.dispose();
    };
  }, []);

  return (
    <div className={styles.stage} ref={stageRef}>
      <canvas
        aria-label="Portfolio scene"
        className={styles.canvas}
        ref={canvasRef}
        role="img"
      />
      <div className={styles.title}>RAUNAK</div>
      <div className={`${styles.label} ${styles.labelLeft}`}>portfolio</div>
      <div className={`${styles.label} ${styles.labelRight}`}>soon</div>
      {error ? <p className={styles.error}>{error}</p> : null}
    </div>
  );
}
