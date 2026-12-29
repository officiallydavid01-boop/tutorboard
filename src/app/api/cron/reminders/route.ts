import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import webpush from "web-push";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Vercel Schedules runs this route every 15 minutes. A class is reminded when
// it starts within this many minutes, so the reminder arrives about 15 to 35
// minutes before the class. The window covers the 15-minute jitter on Hobby.
const REMIND_WINDOW_MINUTES = 35;
const VAPID_SUBJECT = "https://tutorboard-one.vercel.app";
const BREVO_ENDPOINT = process.env.BREVO_API_URL || "https://api.brevo.com/v3/smtp/email";

type DueSession = {
  id: string;
  subject: string;
  title: string;
  starts_at: string;
  join_code: string;
  tutor_id: string;
};

type PushSub = {
  endpoint: string;
  p256dh: string;
  auth: string;
  role: "tutor" | "student";
};

function siteUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL;
  if (explicit) return explicit.replace(/\/+$/, "");
  const vercelUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (vercelUrl) return `https://${vercelUrl}`;
  return "https://tutorboard-one.vercel.app";
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function sendEmail(options: {
  apiKey: string;
  fromEmail: string;
  fromName: string;
  toEmail: string;
  toName: string;
  subject: string;
  text: string;
  html: string;
}): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(BREVO_ENDPOINT, {
      method: "POST",
      headers: {
        "api-key": options.apiKey,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        sender: { name: options.fromName, email: options.fromEmail },
        to: [{ email: options.toEmail, name: options.toName }],
        subject: options.subject,
        textContent: options.text,
        htmlContent: options.html,
      }),
    });
    if (res.ok) return { ok: true };
    return { ok: false, error: `brevo ${res.status}` };
  } catch {
    return { ok: false, error: "email network error" };
  }
}

// Runs every 15 minutes from Vercel Schedules, with the CRON_SECRET header.
// You can also call it by hand with the same header to test it.
export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = request.headers.get("authorization");
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    return NextResponse.json(
      { error: "Reminders are not set up yet. Add SUPABASE_SERVICE_ROLE_KEY in Vercel." },
      { status: 500 }
    );
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const vapidPublic = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const vapidPrivate = process.env.VAPID_PRIVATE_KEY;
  const pushReady = Boolean(vapidPublic && vapidPrivate);
  if (pushReady && vapidPublic && vapidPrivate) {
    webpush.setVapidDetails(VAPID_SUBJECT, vapidPublic, vapidPrivate);
  }

  const brevoKey = process.env.BREVO_API_KEY;
  const fromEmail = process.env.REMINDER_FROM_EMAIL;
  const fromName = process.env.REMINDER_FROM_NAME || "TutorBoard";
  const emailReady = Boolean(brevoKey && fromEmail);

  if (!pushReady && !emailReady) {
    return NextResponse.json({
      message: "No reminder channel is set up yet. Add VAPID keys for web push, or Brevo keys for email.",
      due: 0,
    });
  }

  const now = new Date();
  const until = new Date(now.getTime() + REMIND_WINDOW_MINUTES * 60_000);

  const { data: sessionData, error: sessionError } = await admin
    .from("tb_sessions")
    .select("id, subject, title, starts_at, join_code, tutor_id")
    .eq("status", "scheduled")
    .is("reminded_at", null)
    .gt("starts_at", now.toISOString())
    .lte("starts_at", until.toISOString())
    .order("starts_at", { ascending: true })
    .limit(50);

  if (sessionError) {
    return NextResponse.json({ error: sessionError.message }, { status: 500 });
  }

  const sessions = (sessionData ?? []) as DueSession[];
  const base = siteUrl();
  const problems: string[] = [];
  let pushed = 0;
  let emailed = 0;
  let handled = 0;

  for (const session of sessions) {
    // Claim the class first, so two runs at the same time never send twice.
    const { data: claimed, error: claimError } = await admin
      .from("tb_sessions")
      .update({ reminded_at: new Date().toISOString() })
      .eq("id", session.id)
      .is("reminded_at", null)
      .select("id");
    if (claimError) {
      problems.push(`claim: ${claimError.message}`);
      continue;
    }
    if (!claimed || claimed.length === 0) continue;
    handled += 1;

    const className = session.title || session.subject;
    const classUrl = `${base}/lobby/${session.join_code}`;

    const [{ data: profile }, { data: tutorAuth }, { data: seatsData }] = await Promise.all([
      admin.from("tb_profiles").select("display_name").eq("id", session.tutor_id).maybeSingle(),
      admin.auth.admin.getUserById(session.tutor_id),
      admin.from("tb_participants").select("guest_id").eq("session_id", session.id),
    ]);

    const tutorName = ((profile?.display_name as string | undefined) || "").trim() || "Tutor";
    const tutorEmail = tutorAuth?.user?.email ?? null;
    const guestIds = ((seatsData ?? []) as { guest_id: string }[])
      .map((row) => row.guest_id)
      .filter((id): id is string => typeof id === "string" && id.length > 0);

    const { data: tutorSubsData } = await admin
      .from("tb_push_subs")
      .select("endpoint, p256dh, auth, role")
      .eq("role", "tutor")
      .eq("user_id", session.tutor_id);

    let studentSubs: PushSub[] = [];
    if (guestIds.length > 0) {
      const { data: studentSubsData } = await admin
        .from("tb_push_subs")
        .select("endpoint, p256dh, auth, role")
        .eq("role", "student")
        .in("guest_id", guestIds);
      studentSubs = (studentSubsData ?? []) as PushSub[];
    }

    const tutorSubs = (tutorSubsData ?? []) as PushSub[];
    const allSubs: PushSub[] = [...tutorSubs, ...studentSubs];

    // ---- Web push to every device that turned reminders on ----
    if (pushReady) {
      for (const sub of allSubs) {
        const payload = JSON.stringify({
          kind: "reminder",
          role: sub.role,
          title: className,
          subject: session.subject,
          startsAt: session.starts_at,
          tutorName,
          joinCode: session.join_code,
          url: `/lobby/${session.join_code}`,
        });
        try {
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            payload,
            { TTL: 3600, urgency: sub.role === "tutor" ? "high" : "normal" }
          );
          pushed += 1;
        } catch (err) {
          const status = (err as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) {
            // The browser dropped this subscription. Remove it.
            await admin.from("tb_push_subs").delete().eq("endpoint", sub.endpoint);
          } else {
            problems.push(`push ${status ?? "error"}`);
          }
        }
      }
    }

    // ---- Email fallback: the tutor gets an email when no device is set up ----
    if (emailReady && tutorEmail && brevoKey && fromEmail && tutorSubs.length === 0) {
      const safeClass = escapeHtml(className);
      const safeTutor = escapeHtml(tutorName);
      const safeSubject = escapeHtml(session.subject);
      const result = await sendEmail({
        apiKey: brevoKey,
        fromEmail,
        fromName,
        toEmail: tutorEmail,
        toName: tutorName,
        subject: `Starting soon: ${className}`,
        text:
          `Hi ${tutorName},\n\n` +
          `Your ${session.subject} class "${className}" starts in about 30 minutes.\n\n` +
          `Open your lobby: ${classUrl}\n\n` +
          `You get this email because reminders are not turned on for any of your devices. ` +
          `Open the lobby and press "Remind me 30 minutes before" to get a notification instead.\n\n` +
          `— TutorBoard`,
        html:
          `<div style="font-family:Arial,Helvetica,sans-serif;line-height:1.5;color:#1d2a24;max-width:520px">` +
          `<p>Hi ${safeTutor},</p>` +
          `<p>Your <strong>${safeSubject}</strong> class &ldquo;${safeClass}&rdquo; starts in about 30 minutes.</p>` +
          `<p><a href="${classUrl}" style="display:inline-block;background:#1f7a5c;color:#ffffff;text-decoration:none;font-weight:700;padding:10px 18px;border-radius:10px">Open your lobby</a></p>` +
          `<p style="color:#5f6f66;font-size:13px">You get this email because reminders are not turned on for any of your devices. ` +
          `Open the lobby and press &ldquo;Remind me 30 minutes before&rdquo; to get a notification instead.</p>` +
          `<p style="color:#5f6f66;font-size:13px">— TutorBoard</p>` +
          `</div>`,
      });
      if (result.ok) emailed += 1;
      else problems.push(result.error || "email failed");
    }
  }

  return NextResponse.json({
    due: sessions.length,
    handled,
    pushed,
    emailed,
    problems,
  });
}
