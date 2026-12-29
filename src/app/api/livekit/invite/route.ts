import { NextResponse } from "next/server";
import { RoomServiceClient, TrackSource } from "livekit-server-sdk";
import { livekitEnv, roomNameFor } from "@/lib/livekit-server";
import { createClient } from "@/lib/supabase/server";
import type { ClassInfo } from "@/lib/types";

const BASE_PERMISSION = {
  canSubscribe: true,
  canPublishData: true,
  canUpdateMetadata: true,
  hidden: false,
  recorder: false,
  agent: false,
};

const TALK_PERMISSION = {
  ...BASE_PERMISSION,
  canPublish: true,
  canPublishSources: [TrackSource.MICROPHONE, TrackSource.CAMERA],
};

const WATCH_PERMISSION = {
  ...BASE_PERMISSION,
  canPublish: false,
  canPublishSources: [],
};

// The tutor invites one student to talk (mic and camera), or sends them back
// to watch-only. Track and screen permissions stay in LiveKit, not the browser.
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as
    | { code?: unknown; identity?: unknown; allow?: unknown }
    | null;
  const code = String(body?.code ?? "").trim().toUpperCase();
  const identity = typeof body?.identity === "string" ? body.identity.trim() : "";
  const allow = body?.allow === true;

  if (!code || !identity.startsWith("guest_") || identity.length > 90) {
    return NextResponse.json({ error: "That request is not valid." }, { status: 400 });
  }

  const cfg = livekitEnv();
  if (!cfg) {
    return NextResponse.json({ error: "Live classes are not set up yet." }, { status: 500 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Your session expired. Sign in again." }, { status: 401 });
  }

  const { data: infoData } = await supabase.rpc("tb_lookup_session", { p_code: code });
  const info = (infoData as ClassInfo | null) ?? null;
  if (!info || info.tutor_id !== user.id) {
    return NextResponse.json({ error: "Only the tutor of this class can do that." }, { status: 403 });
  }
  if (info.status !== "live") {
    return NextResponse.json({ error: "This class is not live." }, { status: 409 });
  }

  const room = roomNameFor(info.session_id);
  const service = new RoomServiceClient(cfg.host, cfg.apiKey, cfg.apiSecret);

  try {
    if (allow) {
      // Only one student talks at a time. Send other invited students back to watch.
      const roster = await service.listParticipants(room);
      for (const person of roster) {
        if (
          person.identity.startsWith("guest_") &&
          person.identity !== identity &&
          person.permission?.canPublish
        ) {
          await service.updateParticipant(room, person.identity, {
            permission: WATCH_PERMISSION,
            attributes: { hand: "" },
          });
        }
      }
    }

    await service.updateParticipant(room, identity, {
      permission: allow ? TALK_PERMISSION : WATCH_PERMISSION,
      attributes: allow ? { hand: "" } : undefined,
    });

    // The Study board uses the same rule: only an invited student can draw.
    // Keep the class record in step with the live room.
    const { error: speakerError } = await supabase.rpc("tb_set_speaker", {
      p_code: code,
      p_guest_id: identity.slice("guest_".length),
      p_speaker: allow,
    });
    if (speakerError) {
      console.error("tb_set_speaker failed:", speakerError.message);
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { error: "That student is not in the classroom right now." },
      { status: 404 }
    );
  }
}
