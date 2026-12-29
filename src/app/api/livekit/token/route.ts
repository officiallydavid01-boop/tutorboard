import { NextResponse } from "next/server";
import { AccessToken, TrackSource } from "livekit-server-sdk";
import { livekitEnv, roomNameFor } from "@/lib/livekit-server";
import { createClient } from "@/lib/supabase/server";
import type { ClassInfo } from "@/lib/types";

// Gives one person a short-lived key for the live classroom.
// The tutor enters with their login. A student enters with the join code and
// their guest id, so the key only works for a seat that really exists.
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as
    | { code?: unknown; guestId?: unknown }
    | null;
  const code = String(body?.code ?? "").trim().toUpperCase();
  const guestId = typeof body?.guestId === "string" ? body.guestId.trim() : "";
  if (!code) {
    return NextResponse.json({ error: "Missing join code." }, { status: 400 });
  }

  const cfg = livekitEnv();
  if (!cfg) {
    return NextResponse.json(
      { error: "Live classes are not set up yet. Ask the site owner to add the LiveKit keys." },
      { status: 500 }
    );
  }

  const supabase = await createClient();
  const { data: infoData } = await supabase.rpc("tb_lookup_session", { p_code: code });
  const info = (infoData as ClassInfo | null) ?? null;
  if (!info) {
    return NextResponse.json({ error: "Class not found. Check the join link." }, { status: 404 });
  }
  if (info.status === "scheduled") {
    return NextResponse.json({ error: "This class has not started yet." }, { status: 409 });
  }
  if (info.status === "ended") {
    return NextResponse.json({ error: "This class has ended." }, { status: 409 });
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  let identity: string;
  let name: string;
  let isTutor = false;

  if (user && user.id === info.tutor_id) {
    isTutor = true;
    const { data: profile } = await supabase
      .from("tb_profiles")
      .select("display_name")
      .eq("id", user.id)
      .maybeSingle();
    name = ((profile?.display_name as string | undefined) || "").trim() || "Tutor";
    identity = `tutor_${user.id}`;
  } else {
    if (guestId.length < 6) {
      return NextResponse.json({ error: "Join the lobby first." }, { status: 403 });
    }
    const { data: seatData } = await supabase.rpc("tb_verify_participant", {
      p_code: code,
      p_guest_id: guestId,
    });
    const seat = (seatData as { session_id: string; status: string; name: string } | null) ?? null;
    if (!seat || seat.session_id !== info.session_id || seat.status === "ended") {
      return NextResponse.json({ error: "Join the lobby first." }, { status: 403 });
    }
    name = seat.name;
    identity = `guest_${guestId}`;
  }

  const token = new AccessToken(cfg.apiKey, cfg.apiSecret, {
    identity,
    name,
    ttl: "3h",
    attributes: { role: isTutor ? "tutor" : "student" },
  });

  token.addGrant({
    roomJoin: true,
    room: roomNameFor(info.session_id),
    canSubscribe: true,
    // Students enter watch-only. The tutor invites them to talk later.
    canPublish: isTutor,
    canPublishSources: isTutor
      ? [
          TrackSource.CAMERA,
          TrackSource.MICROPHONE,
          TrackSource.SCREEN_SHARE,
          TrackSource.SCREEN_SHARE_AUDIO,
        ]
      : undefined,
    canPublishData: true,
    canUpdateOwnMetadata: true, // lets a student raise their hand
  });

  const jwt = await token.toJwt();
  return NextResponse.json({ token: jwt, url: cfg.url, room: roomNameFor(info.session_id) });
}
