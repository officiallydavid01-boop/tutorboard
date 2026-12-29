"use client";

import { useEffect, useRef } from "react";
import { paintBoard, type BoardStroke } from "@/lib/board";

// Draws a Study board. The parent gives it a box with a 16:10 shape.
export function BoardCanvas({ strokes, className }: { strokes: BoardStroke[]; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;

    paintBoard(canvas, strokes);

    const parent = canvas.parentElement;
    if (!parent || typeof ResizeObserver === "undefined") return;

    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => paintBoard(canvas, strokes));
    });
    observer.observe(parent);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [strokes]);

  return <canvas ref={ref} className={className} aria-label="Study board" />;
}
