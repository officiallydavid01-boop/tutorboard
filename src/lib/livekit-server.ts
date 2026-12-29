// Server-only helpers for the live classroom (LiveKit).
// Never import this file from a Client Component.

export type LivekitEnv = {
  url: string;
  host: string;
  apiKey: string;
  apiSecret: string;
};

export function livekitEnv(): LivekitEnv | null {
  const url = process.env.LIVEKIT_URL;
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  if (!url || !apiKey || !apiSecret) return null;
  return {
    url,
    host: url.replace(/^ws/, "http"),
    apiKey,
    apiSecret,
  };
}

export function roomNameFor(sessionId: string): string {
  return `tb_${sessionId}`;
}
