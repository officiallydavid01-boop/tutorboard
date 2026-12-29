"use client";

import { useMemo } from "react";
import { BoardCanvas } from "@/components/BoardCanvas";
import { applyBoardOp, parseBoardOp, type BoardStroke } from "@/lib/board";

// Read-only view of a saved board, for the tutor to open again from the dashboard.
export function BoardPreview({ ops }: { ops: unknown[] }) {
  const strokes = useMemo<BoardStroke[]>(() => {
    let list: BoardStroke[] = [];
    for (const raw of ops) {
      const op = parseBoardOp(raw);
      if (op) list = applyBoardOp(list, op);
    }
    return list;
  }, [ops]);

  return (
    <div
      className="relative mx-auto w-full max-w-4xl overflow-hidden rounded-3xl border border-line bg-[#fffdf8] shadow-xl shadow-board/10"
      style={{ aspectRatio: "16 / 10" }}
    >
      <BoardCanvas strokes={strokes} className="absolute inset-0 h-full w-full" />
      {strokes.length === 0 && (
        <p className="absolute inset-0 flex items-center justify-center px-6 text-center text-sm font-semibold text-muted">
          Nothing was written on the board in this class.
        </p>
      )}
    </div>
  );
}
