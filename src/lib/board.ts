// Shared Study board model: strokes, changes (ops), checks, and the canvas painter.
// Coordinates use a fixed logical board of BOARD_W x BOARD_H, so the same
// strokes look the same on a laptop and on a phone.

export const BOARD_W = 1600;
export const BOARD_H = 1000;
export const BOARD_MAX_POINTS = 800;
export const BOARD_MAX_OP_POINTS = 2000;
export const BOARD_PAD = 10;
export const BOARD_CHAR_W = 0.58; // average letter width, as a share of the font size

export type BoardPoint = [number, number];
export type BoardTool = "pen" | "text" | "eraser";

export type BoardStroke = {
  id: string;
  kind: "pen" | "text";
  author: "tutor" | "student";
  authorId: string;
  authorName: string;
  color: string;
  width: number; // pen width in logical px; font size in logical px for text
  points: BoardPoint[];
  text: string;
  x: number;
  y: number;
};

export type BoardOp =
  | { type: "add"; stroke: BoardStroke }
  | { type: "remove"; ids: string[] }
  | { type: "clear" };

export const BOARD_COLORS = [
  { name: "Ink", value: "#1d2a24" },
  { name: "Green", value: "#1f7a5c" },
  { name: "Red", value: "#b4432f" },
  { name: "Amber", value: "#c07a12" },
  { name: "Blue", value: "#2f5d9e" },
] as const;

export const BOARD_SIZES = [
  { name: "Small", pen: 5, text: 30 },
  { name: "Medium", pen: 10, text: 44 },
  { name: "Big", pen: 18, text: 60 },
] as const;

export function clampPoint(p: BoardPoint): BoardPoint {
  return [
    Math.min(BOARD_W, Math.max(0, Math.round(p[0]))),
    Math.min(BOARD_H, Math.max(0, Math.round(p[1]))),
  ];
}

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function parseColor(value: unknown): string {
  return typeof value === "string" && /^#[0-9a-fA-F]{3,8}$/.test(value) ? value : "#1d2a24";
}

export function parsePoints(value: unknown): BoardPoint[] | null {
  if (!Array.isArray(value)) return null;
  const out: BoardPoint[] = [];
  for (const raw of value.slice(0, BOARD_MAX_OP_POINTS)) {
    if (!Array.isArray(raw) || raw.length < 2) return null;
    const x = finite(raw[0]);
    const y = finite(raw[1]);
    if (x === null || y === null) return null;
    out.push(clampPoint([x, y]));
  }
  return out;
}

export function parseStroke(value: unknown): BoardStroke | null {
  if (!value || typeof value !== "object") return null;
  const s = value as Record<string, unknown>;
  const id = typeof s.id === "string" ? s.id.trim() : "";
  if (id.length < 8 || id.length > 60) return null;
  if (s.kind !== "pen" && s.kind !== "text") return null;
  const authorId = typeof s.authorId === "string" ? s.authorId.trim().slice(0, 90) : "";
  if (!authorId) return null;

  const points = s.kind === "pen" ? parsePoints(s.points ?? []) : [];
  if (points === null) return null;

  const text = typeof s.text === "string" ? s.text.slice(0, 200) : "";
  if (s.kind === "text" && !text.trim()) return null;

  const widthRaw = finite(s.width);
  const xRaw = finite(s.x);
  const yRaw = finite(s.y);
  const isTutor = authorId.startsWith("tutor_");
  const authorName =
    typeof s.authorName === "string" && s.authorName.trim()
      ? s.authorName.trim().slice(0, 40)
      : isTutor
        ? "Tutor"
        : "Student";

  return {
    id,
    kind: s.kind,
    author: isTutor ? "tutor" : "student",
    authorId,
    authorName,
    color: parseColor(s.color),
    width: Math.min(80, Math.max(1, widthRaw === null ? 8 : widthRaw)),
    points,
    text,
    x: Math.min(BOARD_W - 20, Math.max(0, xRaw ?? 0)),
    y: Math.min(BOARD_H - 20, Math.max(0, yRaw ?? 0)),
  };
}

export function parseBoardOp(value: unknown): BoardOp | null {
  if (!value || typeof value !== "object") return null;
  const o = value as Record<string, unknown>;
  if (o.type === "add") {
    const stroke = parseStroke(o.stroke);
    return stroke ? { type: "add", stroke } : null;
  }
  if (o.type === "remove") {
    if (!Array.isArray(o.ids)) return null;
    const ids = o.ids
      .filter((id): id is string => typeof id === "string" && id.length >= 8 && id.length <= 60)
      .slice(0, 100);
    return ids.length > 0 ? { type: "remove", ids } : null;
  }
  if (o.type === "clear") return { type: "clear" };
  return null;
}

export function applyBoardOp(strokes: BoardStroke[], op: BoardOp): BoardStroke[] {
  if (op.type === "add") {
    const { stroke } = op;
    const index = strokes.findIndex((s) => s.id === stroke.id);
    if (index === -1) return [...strokes, stroke];
    const next = strokes.slice();
    next[index] = stroke;
    return next;
  }
  if (op.type === "remove") {
    const drop = new Set(op.ids);
    const next = strokes.filter((s) => !drop.has(s.id));
    return next.length === strokes.length ? strokes : next;
  }
  return strokes.length === 0 ? strokes : [];
}

// Adds points to a stroke in progress, without duplicates, up to the max.
export function appendPoints(existing: BoardPoint[], incoming: BoardPoint[]): BoardPoint[] {
  const out = existing.slice(0, BOARD_MAX_POINTS);
  for (const p of incoming) {
    if (out.length >= BOARD_MAX_POINTS) break;
    const last = out[out.length - 1];
    if (last && last[0] === p[0] && last[1] === p[1]) continue;
    out.push(p);
  }
  return out;
}

function distanceToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// How many lines of a note fit on the board from y down.
export function textLineRoom(size: number, y: number): number {
  return Math.max(1, Math.floor((BOARD_H - y - 4) / (size * 1.3)));
}

// Breaks a note into lines that start at x and stay inside the board.
// Long words are broken, and only the lines that fit the board height are kept.
export function wrapTextLines(text: string, size: number, x: number, y: number): string[] {
  const charW = Math.max(1, size * BOARD_CHAR_W);
  const maxW = Math.max(size * 2, BOARD_W - x - BOARD_PAD);
  const maxChars = Math.max(2, Math.floor(maxW / charW));
  const lines: string[] = [];

  for (const para of text.split("\n")) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push("");
      continue;
    }
    let line = "";
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (next.length <= maxChars) {
        line = next;
        continue;
      }
      if (line) lines.push(line);
      let rest = word;
      while (rest.length > maxChars) {
        lines.push(rest.slice(0, maxChars));
        rest = rest.slice(maxChars);
      }
      line = rest;
    }
    if (line) lines.push(line);
  }

  return lines.slice(0, textLineRoom(size, y));
}

// True when the eraser at (x, y) touches this stroke.
export function strokeHit(stroke: BoardStroke, x: number, y: number, radius: number): boolean {
  if (stroke.kind === "text") {
    const size = Math.max(10, stroke.width);
    const lines = wrapTextLines(stroke.text, size, stroke.x, stroke.y);
    const longest = Math.max(1, ...lines.map((line) => line.length));
    const w = longest * size * BOARD_CHAR_W;
    const h = lines.length * size * 1.3;
    return (
      x >= stroke.x - radius &&
      x <= stroke.x + w + radius &&
      y >= stroke.y - radius &&
      y <= stroke.y + h + radius
    );
  }
  const pts = stroke.points;
  if (pts.length === 0) return false;
  const reach = radius + stroke.width / 2;
  if (pts.length === 1) return Math.hypot(x - pts[0][0], y - pts[0][1]) <= reach;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    if (distanceToSegment(x, y, a[0], a[1], b[0], b[1]) <= reach) return true;
  }
  return false;
}

// Draws the strokes onto the canvas in its current CSS size.
export function paintBoard(canvas: HTMLCanvasElement, strokes: BoardStroke[]): void {
  const rect = canvas.getBoundingClientRect();
  const cssW = rect.width;
  const cssH = rect.height;
  if (cssW < 1 || cssH < 1) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.round(cssW * dpr));
  const h = Math.max(1, Math.round(cssH * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const scale = (cssW * dpr) / BOARD_W;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const family = getComputedStyle(canvas).fontFamily || "sans-serif";

  for (const stroke of strokes) {
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;

    if (stroke.kind === "text") {
      const size = Math.max(10, stroke.width);
      ctx.font = `800 ${size}px ${family}`;
      ctx.textBaseline = "top";
      const lines = wrapTextLines(stroke.text, size, stroke.x, stroke.y);
      lines.forEach((line, i) => {
        ctx.fillText(line, stroke.x, stroke.y + i * size * 1.3);
      });
      continue;
    }

    const pts = stroke.points;
    if (pts.length === 0) continue;
    ctx.lineWidth = Math.max(1, stroke.width);

    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0][0], pts[0][1], Math.max(1, stroke.width / 2), 0, Math.PI * 2);
      ctx.fill();
      continue;
    }

    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2;
      const my = (pts[i][1] + pts[i + 1][1]) / 2;
      ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last[0], last[1]);
    ctx.stroke();
  }
}
