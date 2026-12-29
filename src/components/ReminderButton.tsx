"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";

const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";

type ReminderState =
  | "loading"
  | "off"
  | "on"
  | "busy"
  | "unsupported"
  | "needs-install"
  | "not-set-up";

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

function isIos(): boolean {
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

function isStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia("(display-mode: standalone)").matches === true || nav.standalone === true
  );
}

function friendlyError(err: unknown): string {
  const message = err instanceof Error ? err.message : "";
  if (!message || /fetch|network|load failed/i.test(message)) {
    return "Could not turn on the reminder. Check your internet and try again.";
  }
  if (/registration failed|push service|permission denied/i.test(message)) {
    return "This browser could not turn on reminders. Try again, or use another browser or device.";
  }
  if (message.length > 140) return "Could not turn on the reminder. Try again.";
  return message;
}

// Lets a tutor or a student turn on a notification 30 minutes before the class.
// The browser keeps the subscription. Our server stores only the keys it needs
// to send the reminder, tied to this class and this tutor or guest.
export function ReminderButton({
  code,
  guestId,
  isTutor,
}: {
  code: string;
  guestId: string | null;
  isTutor: boolean;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [state, setState] = useState<ReminderState>("loading");
  const [message, setMessage] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (typeof window === "undefined") return;
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      setState(isIos() && !isStandalone() ? "needs-install" : "unsupported");
      return;
    }
    if (!VAPID_PUBLIC_KEY) {
      setState("not-set-up");
      return;
    }
    if (isIos() && !isStandalone()) {
      setState("needs-install");
      return;
    }
    try {
      const registration = await navigator.serviceWorker.register("/sw.js");
      const ready = await navigator.serviceWorker.ready;
      const subscription = await (ready.pushManager ?? registration.pushManager).getSubscription();
      setState(subscription && Notification.permission === "granted" ? "on" : "off");
    } catch {
      setState("off");
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void refresh(), 0);
    return () => clearTimeout(timer);
  }, [refresh]);

  async function enable() {
    setMessage(null);
    if (!VAPID_PUBLIC_KEY) {
      setState("not-set-up");
      return;
    }
    setState("busy");
    try {
      const permission =
        Notification.permission === "granted"
          ? "granted"
          : await Notification.requestPermission();
      if (permission !== "granted") {
        setState("off");
        setMessage(
          "Notifications are not allowed for this site. Allow them in your browser settings and try again."
        );
        return;
      }

      const registration = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
        });
      }

      const json = subscription.toJSON();
      const p256dh = json.keys?.p256dh ?? "";
      const auth = json.keys?.auth ?? "";
      if (!p256dh || !auth) throw new Error("Could not turn on the reminder. Try again.");

      const { error } = await supabase.rpc("tb_save_push", {
        p_code: code,
        p_guest_id: isTutor ? null : guestId,
        p_endpoint: subscription.endpoint,
        p_p256dh: p256dh,
        p_auth: auth,
      });
      if (error) throw new Error(error.message);

      setState("on");
    } catch (err) {
      setState("off");
      setMessage(friendlyError(err));
    }
  }

  async function disable() {
    setMessage(null);
    setState("busy");
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        const { error } = await supabase.rpc("tb_remove_push", {
          p_code: code,
          p_guest_id: isTutor ? null : guestId,
          p_endpoint: subscription.endpoint,
        });
        if (error) throw new Error(error.message);
        await subscription.unsubscribe().catch(() => {});
      }
      setState("off");
    } catch (err) {
      setState("on");
      setMessage(friendlyError(err));
    }
  }

  if (state === "loading") {
    return <p className="text-xs font-semibold text-muted">Checking reminders…</p>;
  }

  if (state === "not-set-up") {
    return (
      <p className="text-xs font-semibold text-muted">
        Reminders are not set up yet. Ask the site owner to add the reminder keys.
      </p>
    );
  }

  if (state === "needs-install") {
    return (
      <p className="rounded-xl bg-note/60 px-3.5 py-2.5 text-xs font-semibold leading-relaxed text-ink/80">
        On iPhone, first add TutorBoard to your Home Screen (Share → Add to Home Screen), then
        open it from there and turn on reminders.
      </p>
    );
  }

  if (state === "unsupported") {
    return (
      <p className="text-xs font-semibold text-muted">
        This browser cannot show notifications. Try Chrome, Edge, or Safari on a phone.
      </p>
    );
  }

  if (state === "on") {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1.5 text-xs font-extrabold text-primary">
          <span aria-hidden>🔔</span>
          Reminder is on for this device
        </span>
        <button
          type="button"
          onClick={() => void disable()}
          className="text-xs font-extrabold text-muted underline-offset-2 transition-colors hover:text-danger hover:underline"
        >
          Turn off
        </button>
        {message && <p className="w-full text-xs font-semibold text-danger">{message}</p>}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        onClick={() => void enable()}
        disabled={state === "busy"}
        className="w-fit rounded-xl border border-line bg-paper px-3.5 py-2 text-sm font-extrabold text-ink transition-colors hover:border-primary/40 hover:text-primary disabled:opacity-60"
      >
        {state === "busy" ? "One moment…" : "🔔 Remind me 30 minutes before"}
      </button>
      {message ? (
        <p className="text-xs font-semibold text-danger">{message}</p>
      ) : (
        <p className="text-xs font-semibold text-muted">
          We send one notification to this device before the class starts.
        </p>
      )}
    </div>
  );
}
