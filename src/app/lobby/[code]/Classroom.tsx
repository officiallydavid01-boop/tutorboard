"use client";

import {
  LiveKitRoom,
  useLocalParticipant,
  useParticipants,
  useRoomContext,
  useTracks,
  type TrackReference,
} from "@livekit/components-react";
import { RoomEvent, Track, type Participant } from "livekit-client";
import type { FormEvent, ReactNode } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StudyBoard } from "@/components/StudyBoard";
import { initials } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import type { ClassInfo } from "@/lib/types";

type ChatMessage = {
  id: string;
  role: "tutor" | "student";
  sender_name: string;
  body: string;
  created_at: string;
};

type Connection = { token: string; url: string };

type ClassroomProps = {
  code: string;
  info: ClassInfo;
  isTutor: boolean;
  viewerName: string;
  guestId: string | null;
  onEnd: () => void;
  endBusy: boolean;
  endError: string | null;
};

function isChatMessage(value: unknown): value is ChatMessage {
  if (!value || typeof value !== "object") return false;
  const m = value as Record<string, unknown>;
  return (
    typeof m.id === "string" &&
    (m.role === "tutor" || m.role === "student") &&
    typeof m.sender_name === "string" &&
    typeof m.body === "string" &&
    typeof m.created_at === "string"
  );
}

function personName(person: Pick<Participant, "name" | "identity">): string {
  if (person.name?.trim()) return person.name.trim();
  return person.identity.startsWith("tutor_") ? "Tutor" : "Student";
}

export function Classroom({
  code,
  info,
  isTutor,
  viewerName,
  guestId,
  onEnd,
  endBusy,
  endError,
}: ClassroomProps) {
  const [connection, setConnection] = useState<Connection | null>(null);
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [dropped, setDropped] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setTokenError(null);
      setDropped(null);
      try {
        const res = await fetch("/api/livekit/token", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code, guestId: isTutor ? null : guestId }),
        });
        const json = (await res.json().catch(() => ({}))) as {
          token?: string;
          url?: string;
          error?: string;
        };
        if (!res.ok || !json.token || !json.url) {
          throw new Error(json.error || "Could not open the classroom. Try again.");
        }
        if (!cancelled) {
          setConnection({ token: json.token, url: json.url });
        }
      } catch (err) {
        if (!cancelled) {
          setConnection(null);
          setTokenError(err instanceof Error ? err.message : "Could not open the classroom.");
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [code, guestId, isTutor, attempt]);

  function retry() {
    setConnection(null);
    setDropped(null);
    setTokenError(null);
    setAttempt((n) => n + 1);
  }

  const endButton = isTutor ? (
    <button
      type="button"
      onClick={onEnd}
      disabled={endBusy}
      className="rounded-xl border border-danger/40 bg-surface px-4 py-2.5 text-sm font-extrabold text-danger transition-colors hover:bg-danger/5 disabled:opacity-60"
    >
      {endBusy ? "Ending…" : "End class"}
    </button>
  ) : null;

  if (dropped) {
    return (
      <RoomCard title="You were disconnected" body={dropped}>
        <button
          type="button"
          onClick={retry}
          className="rounded-xl bg-primary px-4 py-2.5 text-sm font-extrabold text-white hover:bg-primary-dark"
        >
          Rejoin the classroom
        </button>
        {endButton}
      </RoomCard>
    );
  }

  if (tokenError) {
    return (
      <RoomCard title="The classroom did not open" body={tokenError}>
        <button
          type="button"
          onClick={retry}
          className="rounded-xl bg-primary px-4 py-2.5 text-sm font-extrabold text-white hover:bg-primary-dark"
        >
          Try again
        </button>
        {endButton}
      </RoomCard>
    );
  }

  if (!connection) {
    return (
      <RoomCard
        title="Opening the classroom…"
        body="Checking your seat and connecting you to the live room."
      />
    );
  }

  return (
    <LiveKitRoom
      key={`${attempt}-${connection.token.slice(-10)}`}
      token={connection.token}
      serverUrl={connection.url}
      connect
      audio={false}
      video={false}
      className="flex w-full flex-1 flex-col"
      onDisconnected={() => {
        setDropped("The live classroom closed. Rejoin to come back in.");
        setConnection(null);
      }}
      onError={(err) => {
        setDropped(err?.message || "The connection to the classroom failed.");
        setConnection(null);
      }}
    >
      <RoomStage
        code={code}
        sessionId={info.session_id}
        guestId={guestId}
        isTutor={isTutor}
        viewerName={viewerName}
        onEnd={onEnd}
        endBusy={endBusy}
        endError={endError}
      />
    </LiveKitRoom>
  );
}

function RoomCard({
  title,
  body,
  children,
}: {
  title: string;
  body: string;
  children?: ReactNode;
}) {
  return (
    <section className="mx-auto my-8 w-full max-w-md rounded-3xl border border-line bg-surface p-7 text-center shadow-xl shadow-board/10">
      <p className="font-display text-xl font-extrabold text-ink">{title}</p>
      <p className="mt-2 text-sm leading-relaxed text-muted">{body}</p>
      {children && <div className="mt-5 flex flex-wrap justify-center gap-2">{children}</div>}
    </section>
  );
}

function VideoView({
  track,
  className,
  muted = false,
}: {
  track: Track;
  className?: string;
  muted?: boolean;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);
  return <video ref={ref} autoPlay playsInline muted={muted} className={className} />;
}

function AudioView({ track }: { track: Track }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    track.attach(el);
    return () => {
      track.detach(el);
    };
  }, [track]);
  return <audio ref={ref} autoPlay />;
}

function CameraTile({ trackRef }: { trackRef: TrackReference }) {
  const track = trackRef.publication.track;
  if (!track) return null;
  const person = trackRef.participant;
  const local = person.isLocal;
  return (
    <div className="relative overflow-hidden rounded-2xl bg-board-soft">
      <VideoView
        track={track}
        muted={local}
        className={`aspect-video w-full object-cover ${local ? "-scale-x-100" : ""}`}
      />
      <span className="absolute bottom-2 left-2 max-w-[80%] truncate rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-extrabold text-chalk">
        {personName(person)}
        {local ? " (you)" : ""}
      </span>
    </div>
  );
}

type RoomStageProps = {
  code: string;
  sessionId: string;
  guestId: string | null;
  isTutor: boolean;
  viewerName: string;
  onEnd: () => void;
  endBusy: boolean;
  endError: string | null;
};

function RoomStage({
  code,
  sessionId,
  guestId,
  isTutor,
  viewerName,
  onEnd,
  endBusy,
  endError,
}: RoomStageProps) {
  const room = useRoomContext();
  const supabase = useMemo(() => createClient(), []);
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled, isScreenShareEnabled } =
    useLocalParticipant();
  const participants = useParticipants();
  const camRefs = useTracks([Track.Source.Camera], { onlySubscribed: true });
  const screenRefs = useTracks([Track.Source.ScreenShare], { onlySubscribed: true });
  const audioRefs = useTracks([Track.Source.Microphone, Track.Source.ScreenShareAudio], {
    onlySubscribed: true,
  });

  // ---- Students: raise hand, and talk only when invited ----
  const [canTalk, setCanTalk] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const handRaisedRef = useRef(false);
  const [controlError, setControlError] = useState<string | null>(null);
  const wasAbleToTalk = useRef(false);

  useEffect(() => {
    const sync = () => {
      const allowed = Boolean(room.localParticipant.permissions?.canPublish);
      setCanTalk(allowed);
      // Once invited to talk, the hand comes down.
      if (!isTutor && allowed && handRaisedRef.current) {
        handRaisedRef.current = false;
        setHandRaised(false);
        void room.localParticipant.setAttributes({ hand: "" }).catch(() => {});
      }
    };
    sync();
    room.on(RoomEvent.ParticipantPermissionsChanged, sync);
    return () => {
      room.off(RoomEvent.ParticipantPermissionsChanged, sync);
    };
  }, [room, isTutor]);

  // When the tutor lowers a student's hand back to watch-only, drop their tracks.
  useEffect(() => {
    if (!isTutor && wasAbleToTalk.current && !canTalk) {
      void (async () => {
        try {
          await localParticipant.setMicrophoneEnabled(false);
        } catch {
          // The track may already be gone.
        }
        try {
          await localParticipant.setTrackEnabled(Track.Source.Camera, false);
        } catch {
          // The track may already be gone.
        }
      })();
    }
    wasAbleToTalk.current = canTalk;
  }, [canTalk, isTutor, localParticipant]);

  async function toggleHand() {
    setControlError(null);
    const next = !handRaised;
    try {
      await localParticipant.setAttributes({ hand: next ? "1" : "" });
      handRaisedRef.current = next;
      setHandRaised(next);
    } catch {
      setControlError("Could not raise your hand. Try again.");
    }
  }

  async function toggleMic() {
    setControlError(null);
    try {
      await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled);
    } catch {
      setControlError("Could not open your microphone. Check the browser permission.");
    }
  }

  async function toggleCamera() {
    setControlError(null);
    try {
      await localParticipant.setTrackEnabled(Track.Source.Camera, !isCameraEnabled);
    } catch {
      setControlError("Could not open your camera. Check the browser permission.");
    }
  }

  async function toggleScreen() {
    setControlError(null);
    try {
      await localParticipant.setTrackEnabled(Track.Source.ScreenShare, !isScreenShareEnabled);
    } catch (err) {
      // Closing the browser's share picker is not an error worth showing.
      if (!(err instanceof Error && err.name === "NotAllowedError")) {
        setControlError("Could not share your screen. Try again.");
      }
    }
  }

  // ---- Tutor: raised hands queue ----
  const [inviteBusy, setInviteBusy] = useState<string | null>(null);
  const [handError, setHandError] = useState<string | null>(null);

  const students = participants.filter((p) => p.identity.startsWith("guest_"));
  const invited = students.filter((p) => p.permissions?.canPublish);
  const raised = students.filter(
    (p) => p.attributes?.hand === "1" && !p.permissions?.canPublish
  );
  const tutorPerson = participants.find((p) => p.identity.startsWith("tutor_"));

  async function setTalking(identity: string, allow: boolean) {
    setHandError(null);
    setInviteBusy(identity);
    try {
      const res = await fetch("/api/livekit/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, identity, allow }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || "Could not update the student. Try again.");
      }
    } catch (err) {
      setHandError(err instanceof Error ? err.message : "Could not update the student. Try again.");
    } finally {
      setInviteBusy(null);
    }
  }

  // ---- Chat ----
  const seenIds = useRef<Set<string>>(new Set());
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const addMessages = useCallback((incoming: unknown[]) => {
    const fresh = incoming.filter(isChatMessage).filter((m) => !seenIds.current.has(m.id));
    if (fresh.length === 0) return;
    for (const m of fresh) seenIds.current.add(m.id);
    setMessages((prev) =>
      [...prev, ...fresh].sort((a, b) => a.created_at.localeCompare(b.created_at)).slice(-300)
    );
  }, []);

  // Chat history: first load, then a check now and then in case a live message was missed.
  useEffect(() => {
    let cancelled = false;
    async function loadHistory() {
      const { data } = await supabase.rpc("tb_chat_messages", { p_code: code });
      if (!cancelled && Array.isArray(data)) addMessages(data);
    }
    const start = setTimeout(() => void loadHistory(), 0);
    const poll = setInterval(() => void loadHistory(), 4000);
    return () => {
      cancelled = true;
      clearTimeout(start);
      clearInterval(poll);
    };
  }, [code, supabase, addMessages]);

  // Live chat: messages also travel inside the room, so they show at once.
  useEffect(() => {
    const onData = (
      payload: Uint8Array,
      _participant: Participant | undefined,
      _kind: unknown,
      topic?: string
    ) => {
      if (topic !== "tb-chat") return;
      try {
        const parsed = JSON.parse(new TextDecoder().decode(payload)) as {
          type?: string;
          message?: unknown;
        };
        if (parsed?.type === "chat" && isChatMessage(parsed.message)) {
          addMessages([parsed.message]);
        }
      } catch {
        // Not a chat message. Ignore it.
      }
    };
    room.on(RoomEvent.DataReceived, onData);
    return () => {
      room.off(RoomEvent.DataReceived, onData);
    };
  }, [room, addMessages]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    setChatError(null);
    try {
      let row: ChatMessage;
      if (isTutor) {
        const { data, error } = await supabase
          .from("tb_messages")
          .insert({
            session_id: sessionId,
            role: "tutor",
            sender_name: viewerName || "Tutor",
            body: body.slice(0, 1000),
          })
          .select("id, role, sender_name, body, created_at")
          .single();
        if (error || !data) throw new Error("Could not send your message. Try again.");
        row = data as ChatMessage;
      } else {
        const { data, error } = await supabase.rpc("tb_send_message", {
          p_code: code,
          p_guest_id: guestId,
          p_body: body,
        });
        if (error || !data) {
          const known =
            error?.message &&
            error.message.length < 120 &&
            !error.message.toLowerCase().includes("row-level")
              ? error.message
              : "Could not send your message. Try again.";
          throw new Error(known);
        }
        row = data as ChatMessage;
      }

      addMessages([row]);
      setDraft("");
      try {
        await room.localParticipant.publishData(
          new TextEncoder().encode(JSON.stringify({ type: "chat", message: row })),
          { reliable: true, topic: "tb-chat" }
        );
      } catch {
        // Saved to the class history. The history check brings it to everyone else.
      }
    } catch (err) {
      setChatError(err instanceof Error ? err.message : "Could not send your message. Try again.");
    } finally {
      setSending(false);
    }
  }

  // ---- Stage ----
  const cameraTiles = camRefs.filter((ref) => ref.publication.track);
  const screenTrack = screenRefs.find((ref) => ref.publication.track)?.publication.track;
  const stageRef = useRef<HTMLDivElement>(null);
  const [stageFull, setStageFull] = useState(false);
  const [canFull, setCanFull] = useState(false);

  useEffect(() => {
    // Check after the first paint, so the server and browser render the same page.
    const check = requestAnimationFrame(() => setCanFull(Boolean(document.fullscreenEnabled)));
    const onChange = () => setStageFull(document.fullscreenElement === stageRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => {
      cancelAnimationFrame(check);
      document.removeEventListener("fullscreenchange", onChange);
    };
  }, []);

  function toggleStageFull() {
    const el = stageRef.current;
    if (!el) return;
    setControlError(null);
    if (document.fullscreenElement === el) {
      void document.exitFullscreen().catch(() => {});
      return;
    }
    void el.requestFullscreen().catch(() => {
      setControlError("Could not open full screen. Try again.");
    });
  }
  const audioTracks = audioRefs
    .map((ref) => ref.publication.track)
    .filter((track): track is Track => Boolean(track));

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 pb-10 sm:px-8">
      <div className="hidden">
        {audioTracks.map((track) => (
          <AudioView key={track.sid ?? track.mediaStreamID} track={track} />
        ))}
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-5">
        <div className="flex flex-col gap-4 lg:col-span-3">
          <section className="board-surface overflow-hidden rounded-[26px] p-3 shadow-xl shadow-board/20 sm:p-4">
            <div
              ref={stageRef}
              className={
                stageFull
                  ? "relative flex h-full w-full flex-col items-center justify-center gap-3 bg-board p-4"
                  : "relative flex flex-col gap-3"
              }
            >
              {(screenTrack || cameraTiles.length > 0) && canFull && (
                <button
                  type="button"
                  onClick={toggleStageFull}
                  className={`absolute z-10 rounded-full bg-black/60 px-3 py-1.5 text-xs font-extrabold text-chalk transition-colors hover:bg-black/80 ${
                    stageFull ? "right-4 top-4" : "right-2 top-2"
                  }`}
                >
                  {stageFull ? "Exit full screen" : "Full screen"}
                </button>
              )}

              {screenTrack && (
                <div
                  className={
                    stageFull
                      ? "relative flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden rounded-2xl bg-black"
                      : "relative overflow-hidden rounded-2xl bg-black"
                  }
                >
                  <VideoView
                    track={screenTrack}
                    className={
                      stageFull ? "h-full w-full object-contain" : "max-h-[62vh] w-full object-contain"
                    }
                  />
                  <span className="absolute left-3 top-3 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wider text-chalk">
                    Shared screen
                  </span>
                </div>
              )}

              {cameraTiles.length > 0 ? (
                <div
                  className={`grid w-full gap-3 ${cameraTiles.length > 1 ? "sm:grid-cols-2" : ""} ${
                    stageFull
                      ? screenTrack
                        ? "max-h-[36dvh] overflow-y-auto"
                        : "max-h-full overflow-y-auto"
                      : ""
                  }`}
                >
                  {cameraTiles.map((trackRef) => (
                    <CameraTile
                      key={`${trackRef.participant.identity}-${trackRef.publication.trackSid}`}
                      trackRef={trackRef}
                    />
                  ))}
                </div>
              ) : (
                <div className="flex min-h-[220px] w-full flex-col items-center justify-center gap-2 rounded-2xl bg-board-soft px-6 py-10 text-center">
                  <span className="flex h-14 w-14 items-center justify-center rounded-full bg-note text-lg font-extrabold text-ink">
                    {initials(tutorPerson ? personName(tutorPerson) : "Tutor")}
                  </span>
                  <p className="font-display text-lg font-extrabold text-chalk">
                    {tutorPerson ? personName(tutorPerson) : "Your tutor"}
                  </p>
                  <p className="text-sm text-chalk/70">Camera is off</p>
                </div>
              )}
            </div>
          </section>

          <section className="rounded-3xl border border-line bg-surface p-3.5 shadow-sm sm:p-4">
            {isTutor ? (
              <div className="flex flex-wrap gap-2">
                <ControlButton active={isMicrophoneEnabled} onClick={() => void toggleMic()}>
                  {isMicrophoneEnabled ? "Mute mic" : "Start mic"}
                </ControlButton>
                <ControlButton active={isCameraEnabled} onClick={() => void toggleCamera()}>
                  {isCameraEnabled ? "Stop camera" : "Start camera"}
                </ControlButton>
                <ControlButton active={isScreenShareEnabled} onClick={() => void toggleScreen()}>
                  {isScreenShareEnabled ? "Stop sharing" : "Share screen"}
                </ControlButton>
                <button
                  type="button"
                  onClick={onEnd}
                  disabled={endBusy}
                  className="ml-auto rounded-xl border border-danger/40 bg-surface px-4 py-2.5 text-sm font-extrabold text-danger transition-colors hover:bg-danger/5 disabled:opacity-60"
                >
                  {endBusy ? "Ending…" : "End class"}
                </button>
              </div>
            ) : canTalk ? (
              <>
                <p className="mb-3 rounded-xl bg-primary/10 px-3.5 py-2.5 text-sm font-extrabold text-primary">
                  You are invited to talk. Turn on your mic or camera when you are ready.
                </p>
                <div className="flex flex-wrap gap-2">
                  <ControlButton active={isMicrophoneEnabled} onClick={() => void toggleMic()}>
                    {isMicrophoneEnabled ? "Mute mic" : "Start mic"}
                  </ControlButton>
                  <ControlButton active={isCameraEnabled} onClick={() => void toggleCamera()}>
                    {isCameraEnabled ? "Stop camera" : "Start camera"}
                  </ControlButton>
                </div>
              </>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => void toggleHand()}
                  className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-extrabold transition-colors ${
                    handRaised
                      ? "bg-accent text-ink hover:bg-accent/85"
                      : "bg-primary text-white hover:bg-primary-dark"
                  }`}
                >
                  <span aria-hidden>✋</span>
                  {handRaised ? "Lower hand" : "Raise hand"}
                </button>
                <p className="text-sm font-semibold text-muted">
                  {handRaised
                    ? "Your hand is up. Your tutor can invite you to talk."
                    : "You can watch and listen. Raise your hand when you want to talk."}
                </p>
              </div>
            )}

            {controlError && <p className="mt-2.5 text-sm font-semibold text-danger">{controlError}</p>}
            {endError && <p className="mt-2.5 text-sm font-semibold text-danger">{endError}</p>}
          </section>
        </div>

        <aside className="flex flex-col gap-4 lg:col-span-2">
          <StudyBoard
            code={code}
            sessionId={sessionId}
            isTutor={isTutor}
            guestId={guestId}
            viewerName={viewerName}
            canDraw={isTutor || canTalk}
          />

          {isTutor && (
            <section className="rounded-3xl border border-line bg-surface p-4 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-extrabold text-ink">Raised hands</h2>
                <span className="rounded-full bg-paper px-2.5 py-0.5 text-[11px] font-extrabold text-muted">
                  {raised.length} waiting
                </span>
              </div>

              {raised.length === 0 && invited.length === 0 && (
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  No hands raised. Students press “Raise hand” when they want to talk.
                </p>
              )}

              {(raised.length > 0 || invited.length > 0) && (
                <ul className="mt-3 flex flex-col gap-2">
                  {raised.map((person) => (
                    <li
                      key={person.identity}
                      className="flex items-center gap-2.5 rounded-2xl border border-line/80 bg-paper/60 px-3 py-2"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-note text-[11px] font-extrabold text-ink">
                        {initials(personName(person))}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm font-extrabold text-ink">
                        {personName(person)}
                      </span>
                      <button
                        type="button"
                        onClick={() => void setTalking(person.identity, true)}
                        disabled={inviteBusy !== null}
                        className="shrink-0 rounded-xl bg-primary px-3 py-1.5 text-xs font-extrabold text-white hover:bg-primary-dark disabled:opacity-60"
                      >
                        {inviteBusy === person.identity ? "Inviting…" : "Invite to talk"}
                      </button>
                    </li>
                  ))}

                  {invited.map((person) => (
                    <li
                      key={person.identity}
                      className="flex items-center gap-2.5 rounded-2xl border border-primary/30 bg-primary/10 px-3 py-2"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-[11px] font-extrabold text-white">
                        {initials(personName(person))}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm font-extrabold text-ink">
                        {personName(person)}{" "}
                        <span className="font-bold text-primary">· can talk</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => void setTalking(person.identity, false)}
                        disabled={inviteBusy !== null}
                        className="shrink-0 rounded-xl border border-line bg-surface px-3 py-1.5 text-xs font-extrabold text-muted hover:text-danger disabled:opacity-60"
                      >
                        {inviteBusy === person.identity ? "Updating…" : "Watch only"}
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {handError && <p className="mt-2 text-sm font-semibold text-danger">{handError}</p>}
            </section>
          )}

          <section className="flex min-h-[320px] flex-col rounded-3xl border border-line bg-surface p-4 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-extrabold text-ink">Class chat</h2>
              <span className="rounded-full bg-paper px-2.5 py-0.5 text-[11px] font-extrabold text-muted">
                {participants.length} in class
              </span>
            </div>

            <div
              ref={listRef}
              className="mt-3 flex max-h-[300px] min-h-[140px] flex-1 flex-col gap-2.5 overflow-y-auto pr-1"
            >
              {messages.length === 0 ? (
                <p className="text-sm text-muted">No messages yet. Say hello.</p>
              ) : (
                messages.map((m) => (
                  <div
                    key={m.id}
                    className={`max-w-[92%] self-start rounded-2xl px-3 py-2 text-sm ${
                      m.role === "tutor"
                        ? "bg-board text-chalk"
                        : "border border-line bg-paper text-ink"
                    }`}
                  >
                    <p className="text-[11px] font-extrabold uppercase tracking-wider opacity-70">
                      {m.role === "tutor" ? `${m.sender_name} · Tutor` : m.sender_name}
                    </p>
                    <p className="mt-0.5 whitespace-pre-wrap break-words font-semibold leading-snug">
                      {m.body}
                    </p>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={sendMessage} className="mt-3 flex gap-2">
              <input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={1000}
                placeholder="Write a message…"
                aria-label="Chat message"
                className="min-w-0 flex-1 rounded-xl border border-line bg-paper px-3.5 py-2.5 text-sm font-semibold text-ink outline-none placeholder:text-muted/70 focus:border-primary"
              />
              <button
                type="submit"
                disabled={sending || draft.trim().length === 0}
                className="rounded-xl bg-primary px-4 py-2.5 text-sm font-extrabold text-white hover:bg-primary-dark disabled:opacity-50"
              >
                {sending ? "Sending…" : "Send"}
              </button>
            </form>
            {chatError && <p className="mt-2 text-sm font-semibold text-danger">{chatError}</p>}
          </section>
        </aside>
      </div>
    </div>
  );
}

function ControlButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-xl px-4 py-2.5 text-sm font-extrabold transition-colors ${
        active
          ? "bg-primary text-white hover:bg-primary-dark"
          : "border border-line bg-paper text-ink hover:border-primary/40"
      }`}
    >
      {children}
    </button>
  );
}
