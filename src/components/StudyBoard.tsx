"use client";

import { useRoomContext } from "@livekit/components-react";
import { RoomEvent, type Participant } from "livekit-client";
import type { PointerEvent as ReactPointerEvent } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BoardCanvas } from "@/components/BoardCanvas";
import { createClient } from "@/lib/supabase/client";
import {
  BOARD_COLORS,
  BOARD_H,
  BOARD_MAX_POINTS,
  BOARD_SIZES,
  BOARD_W,
  appendPoints,
  applyBoardOp,
  clampPoint,
  parseBoardOp,
  parsePoints,
  parseStroke,
  strokeHit,
  wrapTextLines,
  BOARD_CHAR_W,
  BOARD_PAD,
  type BoardOp,
  type BoardPoint,
  type BoardStroke,
  type BoardTool,
} from "@/lib/board";

type StudyBoardProps = {
  code: string;
  sessionId: string;
  isTutor: boolean;
  guestId: string | null;
  viewerName: string;
  canDraw: boolean; // tutor, or a student invited to talk
};

type Drawing = {
  stroke: BoardStroke;
  pointerId: number;
  pending: BoardPoint[];
  lastSent: number;
};

type Erasing = {
  pointerId: number;
  found: Set<string>;
};

function makeId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `tb-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

function senderCanDraw(p: Participant | undefined): boolean {
  if (!p) return false;
  if (p.identity.startsWith("tutor_")) return true;
  return Boolean(p.permissions?.canPublish);
}

function pointFromEvent(wrapper: HTMLElement | null, clientX: number, clientY: number): BoardPoint | null {
  if (!wrapper) return null;
  const rect = wrapper.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return null;
  return clampPoint([
    ((clientX - rect.left) / rect.width) * BOARD_W,
    ((clientY - rect.top) / rect.height) * BOARD_H,
  ]);
}

export function StudyBoard({
  code,
  sessionId,
  isTutor,
  guestId,
  viewerName,
  canDraw,
}: StudyBoardProps) {
  const room = useRoomContext();
  const supabase = useMemo(() => createClient(), []);
  const identity = room.localParticipant.identity;
  const myName = viewerName.trim() || (isTutor ? "Tutor" : "Student");

  const [committed, setCommitted] = useState<BoardStroke[]>([]);
  const [live, setLive] = useState<Record<string, BoardStroke>>({});
  const [erased, setErased] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [tool, setTool] = useState<BoardTool>("pen");
  const [color, setColor] = useState<string>(BOARD_COLORS[0].value);
  const [sizeIdx, setSizeIdx] = useState(1);
  const [big, setBig] = useState(false);
  const [textAt, setTextAt] = useState<{ x: number; y: number; value: string } | null>(null);

  const committedRef = useRef<BoardStroke[]>([]);
  const appliedOpIds = useRef<Set<number>>(new Set());
  const lastOpId = useRef(0);
  const drawingRef = useRef<Drawing | null>(null);
  const erasingRef = useRef<Erasing | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<{ x: number; y: number; value: string } | null>(null);
  const canDrawRef = useRef(canDraw);

  useEffect(() => {
    committedRef.current = committed;
  }, [committed]);

  useEffect(() => {
    canDrawRef.current = canDraw;
  }, [canDraw]);

  // ---------- Saving and sending changes ----------

  const publish = useCallback(
    async (payload: Record<string, unknown>) => {
      try {
        await room.localParticipant.publishData(
          new TextEncoder().encode(JSON.stringify(payload)),
          { reliable: true, topic: "tb-board" }
        );
      } catch {
        // Saved to the class history. The board check brings it to everyone else.
      }
    },
    [room]
  );

  const saveOp = useCallback(
    async (op: BoardOp): Promise<number | null> => {
      try {
        if (isTutor) {
          const { data, error: dbError } = await supabase
            .from("tb_board_ops")
            .insert({ session_id: sessionId, op })
            .select("id")
            .single();
          if (dbError || !data) throw new Error(dbError?.message || "save failed");
          const id = Number(data.id);
          return Number.isFinite(id) ? id : null;
        }
        if (!guestId) throw new Error("Join the class first.");
        const { data, error: rpcError } = await supabase.rpc("tb_board_apply", {
          p_code: code,
          p_guest_id: guestId,
          p_op: op,
        });
        if (rpcError) {
          const message =
            rpcError.message &&
            rpcError.message.length < 120 &&
            !rpcError.message.toLowerCase().includes("row-level")
              ? rpcError.message
              : null;
          throw new Error(message || "Could not save your writing.");
        }
        const id = Number(data);
        return Number.isFinite(id) ? id : null;
      } catch (err) {
        const raw = err instanceof Error ? err.message : "";
        const known = raw && raw.length < 120 && !/fetch|network|load failed/i.test(raw) ? raw : null;
        setError(known || "Could not save your writing. Try again.");
        return null;
      }
    },
    [isTutor, sessionId, guestId, code, supabase]
  );

  const pruneLive = useCallback((prev: Record<string, BoardStroke>, op: BoardOp) => {
    if (op.type === "add") {
      if (!(op.stroke.id in prev)) return prev;
      const next = { ...prev };
      delete next[op.stroke.id];
      return next;
    }
    if (op.type === "remove") {
      let changed = false;
      const next = { ...prev };
      for (const id of op.ids) {
        if (id in next) {
          delete next[id];
          changed = true;
        }
      }
      return changed ? next : prev;
    }
    return Object.keys(prev).length === 0 ? prev : {};
  }, []);

  // ---------- History: first load, then a check now and then ----------

  const applyServerItems = useCallback((items: { id: number; op: unknown }[]) => {
    const validOps: BoardOp[] = [];
    for (const item of items) {
      if (!item || typeof item.id !== "number" || !Number.isFinite(item.id)) continue;
      if (appliedOpIds.current.has(item.id)) continue;
      appliedOpIds.current.add(item.id);
      if (item.id > lastOpId.current) lastOpId.current = item.id;
      const op = parseBoardOp(item.op);
      if (op) validOps.push(op);
    }
    if (validOps.length === 0) return;
    setCommitted((prev) => validOps.reduce(applyBoardOp, prev));
    setLive((prev) => validOps.reduce(pruneLive, prev));
  }, [pruneLive]);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const { data, error: rpcError } = await supabase.rpc("tb_board_read", {
        p_code: code,
        p_after: lastOpId.current,
      });
      if (cancelled || rpcError || !Array.isArray(data)) return;
      applyServerItems(data as { id: number; op: unknown }[]);
    }

    void load();
    const poll = setInterval(() => void load(), 3000);
    return () => {
      cancelled = true;
      clearInterval(poll);
    };
  }, [code, supabase, applyServerItems]);

  async function resync() {
    appliedOpIds.current = new Set();
    lastOpId.current = 0;
    const { data, error: rpcError } = await supabase.rpc("tb_board_read", {
      p_code: code,
      p_after: 0,
    });
    if (rpcError || !Array.isArray(data)) return;
    let list: BoardStroke[] = [];
    for (const item of data as { id: number; op: unknown }[]) {
      if (!item || typeof item.id !== "number") continue;
      appliedOpIds.current.add(item.id);
      if (item.id > lastOpId.current) lastOpId.current = item.id;
      const op = parseBoardOp(item.op);
      if (op) list = applyBoardOp(list, op);
    }
    setCommitted(list);
    setLive({});
    setErased(new Set());
    setTextAt(null);
    textRef.current = null;
  }

  // ---------- Live strokes and changes inside the room ----------

  useEffect(() => {
    const onData = (
      payload: Uint8Array,
      participant: Participant | undefined,
      _kind: unknown,
      topic?: string
    ) => {
      if (topic !== "tb-board" || !participant) return;

      let msg: unknown;
      try {
        msg = JSON.parse(new TextDecoder().decode(payload));
      } catch {
        return;
      }
      if (!msg || typeof msg !== "object") return;
      const m = msg as Record<string, unknown>;

      if (m.type === "start") {
        if (!senderCanDraw(participant)) return;
        const stroke = parseStroke(m.stroke);
        if (!stroke || stroke.authorId !== participant.identity) return;
        setLive((prev) => ({ ...prev, [stroke.id]: stroke }));
        return;
      }

      if (m.type === "points") {
        const id = typeof m.id === "string" ? m.id : "";
        const pts = parsePoints(m.pts);
        if (!id || !pts || pts.length === 0) return;
        setLive((prev) => {
          const cur = prev[id];
          if (!cur) return prev;
          return { ...prev, [id]: { ...cur, points: appendPoints(cur.points, pts) } };
        });
        return;
      }

      if (m.type === "cancel") {
        const id = typeof m.id === "string" ? m.id : "";
        if (!id) return;
        setLive((prev) => {
          const cur = prev[id];
          if (!cur || cur.authorId !== participant.identity) return prev;
          const next = { ...prev };
          delete next[id];
          return next;
        });
        return;
      }

      if (m.type === "op") {
        if (!senderCanDraw(participant)) return;
        const op = parseBoardOp(m.op);
        if (!op) return;
        if (op.type === "add" && op.stroke.authorId !== participant.identity) return;
        if (op.type === "clear" && !participant.identity.startsWith("tutor_")) return;

        const opId = typeof m.opId === "number" && Number.isFinite(m.opId) ? m.opId : null;
        if (opId !== null) {
          if (appliedOpIds.current.has(opId)) return;
          appliedOpIds.current.add(opId);
          if (opId > lastOpId.current) lastOpId.current = opId;
        }

        const senderIsGuest = participant.identity.startsWith("guest_");
        setCommitted((prev) => {
          if (op.type === "remove" && senderIsGuest) {
            const own = new Set(
              prev.filter((s) => s.authorId === participant.identity).map((s) => s.id)
            );
            const ids = op.ids.filter((id) => own.has(id));
            if (ids.length === 0) return prev;
            return applyBoardOp(prev, { type: "remove", ids });
          }
          return applyBoardOp(prev, op);
        });
        setLive((prev) => pruneLive(prev, op));
      }
    };

    room.on(RoomEvent.DataReceived, onData);
    return () => {
      room.off(RoomEvent.DataReceived, onData);
    };
  }, [room, pruneLive]);

  // Drop live strokes when a guest is no longer invited to talk, or leaves.
  useEffect(() => {
    const sync = () => {
      setLive((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const [id, stroke] of Object.entries(prev)) {
          if (stroke.author !== "student") continue;
          if (stroke.authorId === room.localParticipant.identity) {
            if (!room.localParticipant.permissions?.canPublish) {
              delete next[id];
              changed = true;
            }
          } else {
            const person = room.remoteParticipants.get(stroke.authorId);
            if (!person || !person.permissions?.canPublish) {
              delete next[id];
              changed = true;
            }
          }
        }
        return changed ? next : prev;
      });
    };

    const onDisconnected = (person: Participant) => {
      setLive((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const [id, stroke] of Object.entries(prev)) {
          if (stroke.authorId === person.identity) {
            delete next[id];
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    };

    room.on(RoomEvent.ParticipantPermissionsChanged, sync);
    room.on(RoomEvent.ParticipantDisconnected, onDisconnected);
    return () => {
      room.off(RoomEvent.ParticipantPermissionsChanged, sync);
      room.off(RoomEvent.ParticipantDisconnected, onDisconnected);
    };
  }, [room]);

  // When drawing is no longer allowed, drop any stroke in progress.
  useEffect(() => {
    if (canDraw) return;
    const d = drawingRef.current;
    drawingRef.current = null;
    if (d) {
      const id = d.stroke.id;
      setLive((prev) => {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
      void publish({ type: "cancel", id });
    }
    erasingRef.current = null;
    setErased(new Set());
    textRef.current = null;
    setTextAt(null);
    setTool((t) => (t === "eraser" ? "pen" : t));
  }, [canDraw, publish]);

  // ---------- Sending changes from this device ----------

  async function applyOwnOp(op: BoardOp) {
    setError(null);
    setCommitted((prev) => applyBoardOp(prev, op));
    setLive((prev) => pruneLive(prev, op));
    const opId = await saveOp(op);
    if (opId === null) {
      setError("Could not change the board. It was put back.");
      await resync();
      return;
    }
    appliedOpIds.current.add(opId);
    if (opId > lastOpId.current) lastOpId.current = opId;
    void publish({ type: "op", opId, op });
  }

  async function commitStroke(stroke: BoardStroke) {
    setError(null);
    setCommitted((prev) => applyBoardOp(prev, { type: "add", stroke }));
    const op: BoardOp = { type: "add", stroke };
    const opId = await saveOp(op);
    if (opId === null) {
      setCommitted((prev) => applyBoardOp(prev, { type: "remove", ids: [stroke.id] }));
      return;
    }
    appliedOpIds.current.add(opId);
    if (opId > lastOpId.current) lastOpId.current = opId;
    void publish({ type: "op", opId, op });
  }

  function undo() {
    const mine = [...committedRef.current].reverse().find((s) => s.authorId === identity);
    if (!mine) return;
    void applyOwnOp({ type: "remove", ids: [mine.id] });
  }

  function clearBoard() {
    if (!isTutor || committedRef.current.length === 0) return;
    if (!window.confirm("Clear the whole board? This removes all writing for everyone.")) return;
    void applyOwnOp({ type: "clear" });
  }

  // ---------- Pointer input ----------

  function eraseAt(p: BoardPoint) {
    const er = erasingRef.current;
    if (!er) return;
    const hits: string[] = [];
    for (const s of committedRef.current) {
      if (er.found.has(s.id)) continue;
      if (!isTutor && s.authorId !== identity) continue;
      if (strokeHit(s, p[0], p[1], 22)) hits.push(s.id);
    }
    if (hits.length === 0) return;
    for (const id of hits) er.found.add(id);
    setErased((prev) => {
      const next = new Set(prev);
      for (const id of hits) next.add(id);
      return next;
    });
  }

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (!canDrawRef.current || textAt) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const p = pointFromEvent(wrapperRef.current, e.clientX, e.clientY);
    if (!p) return;
    setError(null);
    // Keep the browser from moving focus off the note box as it opens.
    e.preventDefault();

    if (tool === "text") {
      const draft = {
        x: Math.min(p[0], BOARD_W - 80),
        y: Math.min(p[1], BOARD_H - 60),
        value: "",
      };
      textRef.current = draft;
      setTextAt(draft);
      return;
    }

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Capture is a nice-to-have. Drawing still works inside the board.
    }

    if (tool === "eraser") {
      erasingRef.current = { pointerId: e.pointerId, found: new Set() };
      setErased(new Set());
      eraseAt(p);
      return;
    }

    const size = BOARD_SIZES[sizeIdx];
    const stroke: BoardStroke = {
      id: makeId(),
      kind: "pen",
      author: isTutor ? "tutor" : "student",
      authorId: identity,
      authorName: myName,
      color,
      width: size.pen,
      points: [p],
      text: "",
      x: 0,
      y: 0,
    };
    drawingRef.current = { stroke, pointerId: e.pointerId, pending: [], lastSent: 0 };
    setLive((prev) => ({ ...prev, [stroke.id]: stroke }));
    void publish({ type: "start", stroke });
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!canDrawRef.current) return;
    const p = pointFromEvent(wrapperRef.current, e.clientX, e.clientY);
    if (!p) return;

    if (erasingRef.current && erasingRef.current.pointerId === e.pointerId) {
      eraseAt(p);
      return;
    }

    const d = drawingRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    if (d.stroke.points.length >= BOARD_MAX_POINTS) return;
    const last = d.stroke.points[d.stroke.points.length - 1];
    if (last && last[0] === p[0] && last[1] === p[1]) return;
    if (last && Math.hypot(last[0] - p[0], last[1] - p[1]) < 3) return;

    d.stroke.points.push(p);
    d.pending.push(p);
    const id = d.stroke.id;
    const snapshot: BoardStroke = { ...d.stroke, points: d.stroke.points.slice() };
    setLive((prev) => (prev[id] ? { ...prev, [id]: snapshot } : prev));

    const now = performance.now();
    if (now - d.lastSent > 45 && d.pending.length > 0) {
      const pts = d.pending.splice(0);
      d.lastSent = now;
      void publish({ type: "points", id, pts });
    }
  }

  function onPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    const er = erasingRef.current;
    if (er && er.pointerId === e.pointerId) {
      erasingRef.current = null;
      const ids = [...er.found];
      setErased(new Set());
      if (ids.length > 0) void applyOwnOp({ type: "remove", ids });
      return;
    }

    const d = drawingRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    drawingRef.current = null;
    const stroke: BoardStroke = { ...d.stroke, points: d.stroke.points.slice() };
    if (d.pending.length > 0) {
      const pts = d.pending.splice(0);
      void publish({ type: "points", id: stroke.id, pts });
    }
    setLive((prev) => {
      if (!(stroke.id in prev)) return prev;
      const next = { ...prev };
      delete next[stroke.id];
      return next;
    });
    void commitStroke(stroke);
  }

  function onPointerCancel(e: ReactPointerEvent<HTMLDivElement>) {
    if (erasingRef.current && erasingRef.current.pointerId === e.pointerId) {
      erasingRef.current = null;
      setErased(new Set());
      return;
    }
    const d = drawingRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    drawingRef.current = null;
    const id = d.stroke.id;
    setLive((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    void publish({ type: "cancel", id });
  }

  // ---------- Text notes ----------

  function updateText(value: string) {
    if (!textRef.current) return;
    textRef.current = { ...textRef.current, value };
    setTextAt({ ...textRef.current });
  }

  function commitText() {
    const draft = textRef.current;
    textRef.current = null;
    setTextAt(null);
    if (!draft) return;
    const text = draft.value.trim().slice(0, 200);
    if (!text || !canDrawRef.current) return;
    const size = BOARD_SIZES[sizeIdx].text;
    // A long note moves left and up as needed, so the whole note stays on the board.
    const longestPara = Math.max(1, ...text.split("\n").map((line) => line.length));
    const need = Math.min(BOARD_W - 2 * BOARD_PAD, longestPara * size * BOARD_CHAR_W);
    const x = Math.max(BOARD_PAD, Math.min(draft.x, Math.round(BOARD_W - BOARD_PAD - need)));
    const lines = wrapTextLines(text, size, x, 0);
    const blockH = lines.length * size * 1.3;
    const y = Math.max(8, Math.min(draft.y, Math.round(BOARD_H - 8 - blockH)));
    const stroke: BoardStroke = {
      id: makeId(),
      kind: "text",
      author: isTutor ? "tutor" : "student",
      authorId: identity,
      authorName: myName,
      color,
      width: size,
      points: [],
      text,
      x,
      y,
    };
    void commitStroke(stroke);
  }

  function cancelText() {
    textRef.current = null;
    setTextAt(null);
  }

  // ---------- Render ----------

  const visible = useMemo(() => {
    const list = erased.size === 0 ? committed : committed.filter((s) => !erased.has(s.id));
    const liveList = Object.values(live).filter((s) => !erased.has(s.id));
    return [...list, ...liveList];
  }, [committed, live, erased]);

  const toolButton = (active: boolean) =>
    `rounded-lg px-2.5 py-1.5 text-xs font-extrabold transition-colors ${
      active
        ? "bg-board text-chalk"
        : "border border-line bg-paper text-ink hover:border-primary/40"
    }`;

  const chipButton =
    "rounded-lg border border-line bg-paper px-2.5 py-1.5 text-xs font-extrabold text-ink transition-colors hover:border-primary/40 disabled:opacity-50";

  const boardBox = (
    <div
      ref={wrapperRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      className={`relative overflow-hidden rounded-2xl border border-line bg-[#fffdf8] ${
        canDraw ? (tool === "eraser" ? "cursor-cell" : "cursor-crosshair") : ""
      } ${big ? "mx-auto w-full" : "w-full"}`}
      style={{
        aspectRatio: "16 / 10",
        touchAction: canDraw ? "none" : "auto",
        ...(big ? { width: "min(100%, calc((100dvh - 210px) * 1.6))" } : {}),
      }}
    >
      <BoardCanvas strokes={visible} className="absolute inset-0 h-full w-full select-none" />
      {visible.length === 0 && (
        <p className="pointer-events-none absolute inset-0 flex items-center justify-center px-4 text-center text-sm font-semibold text-muted/70">
          {canDraw
            ? "Pick a pen and write on the board. Everyone in class sees it at once."
            : "Nothing on the board yet."}
        </p>
      )}
      {textAt && (
        <div
          className="absolute z-10 flex items-center gap-1.5"
          style={{
            left: `${(textAt.x / BOARD_W) * 100}%`,
            top: `${(textAt.y / BOARD_H) * 100}%`,
            maxWidth: "80%",
          }}
        >
          <input
            autoFocus
            value={textAt.value}
            onChange={(e) => updateText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commitText();
              } else if (e.key === "Escape") {
                e.preventDefault();
                cancelText();
              }
            }}
            onBlur={() => commitText()}
            maxLength={200}
            placeholder="Type a note…"
            aria-label="Board note"
            className="w-44 rounded-lg border border-primary bg-surface px-2 py-1 text-sm font-bold shadow-md outline-none sm:w-56"
            style={{ color }}
          />
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => commitText()}
            className="rounded-lg bg-primary px-2 py-1 text-xs font-extrabold text-white hover:bg-primary-dark"
          >
            Add
          </button>
        </div>
      )}
    </div>
  );

  return (
    <section
      className={
        big
          ? "fixed inset-0 z-[70] flex flex-col overflow-y-auto bg-paper p-3 sm:p-6"
          : "rounded-3xl border border-line bg-surface p-4 shadow-sm"
      }
    >
      <div className={big ? "mx-auto flex w-full max-w-6xl flex-col gap-3" : "flex flex-col gap-3"}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h2 className="font-display text-base font-extrabold text-ink">Study board</h2>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                canDraw
                  ? isTutor
                    ? "bg-board text-chalk"
                    : "bg-primary/10 text-primary"
                  : "bg-paper text-muted"
              }`}
            >
              {canDraw ? "You can draw" : "Watch only"}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setBig((b) => !b)}
            className="shrink-0 rounded-lg border border-line bg-paper px-2.5 py-1.5 text-xs font-extrabold text-ink transition-colors hover:border-primary/40"
          >
            {big ? "Close big view" : "Make big"}
          </button>
        </div>

        {canDraw && (
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex gap-1" role="group" aria-label="Board tools">
              <button
                type="button"
                aria-pressed={tool === "pen"}
                onClick={() => setTool("pen")}
                className={toolButton(tool === "pen")}
              >
                Pen
              </button>
              <button
                type="button"
                aria-pressed={tool === "text"}
                onClick={() => setTool("text")}
                className={toolButton(tool === "text")}
              >
                Text
              </button>
              <button
                type="button"
                aria-pressed={tool === "eraser"}
                onClick={() => setTool("eraser")}
                className={toolButton(tool === "eraser")}
              >
                Eraser
              </button>
            </div>

            <div className="flex items-center gap-1" role="group" aria-label="Pen colour">
              {BOARD_COLORS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  title={c.name}
                  aria-label={`${c.name} colour`}
                  aria-pressed={color === c.value}
                  onClick={() => {
                    setColor(c.value);
                    if (tool === "eraser") setTool("pen");
                  }}
                  style={{ backgroundColor: c.value }}
                  className={`h-6 w-6 rounded-full transition-transform ${
                    color === c.value
                      ? "ring-2 ring-ink/50 ring-offset-1 ring-offset-surface"
                      : "hover:scale-110"
                  }`}
                />
              ))}
            </div>

            <div className="flex items-center gap-1" role="group" aria-label="Pen size">
              {BOARD_SIZES.map((s, i) => (
                <button
                  key={s.name}
                  type="button"
                  title={s.name}
                  aria-label={`${s.name} size`}
                  aria-pressed={sizeIdx === i}
                  onClick={() => setSizeIdx(i)}
                  className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
                    sizeIdx === i
                      ? "bg-board text-chalk"
                      : "border border-line bg-paper text-ink hover:border-primary/40"
                  }`}
                >
                  <span
                    className="rounded-full bg-current"
                    style={{ width: 4 + i * 3, height: 4 + i * 3 }}
                  />
                </button>
              ))}
            </div>

            <div className="ml-auto flex gap-1">
              <button type="button" onClick={undo} className={chipButton}>
                Undo
              </button>
              {isTutor && (
                <button type="button" onClick={clearBoard} className={chipButton}>
                  Clear
                </button>
              )}
            </div>
          </div>
        )}

        {boardBox}

        {error && <p className="text-sm font-semibold text-danger">{error}</p>}

        {canDraw && (
          <p className="text-xs font-semibold text-muted">
            {isTutor
              ? "Write with your mouse, finger, or stylus. Eraser removes any writing. Undo removes your last stroke."
              : "You are invited to talk, so you can write on the board too. The tutor sees your writing right away."}
          </p>
        )}
        {!canDraw && (
          <p className="text-xs font-semibold text-muted">
            Students can write when the tutor invites them to talk.
          </p>
        )}
      </div>
    </section>
  );
}
