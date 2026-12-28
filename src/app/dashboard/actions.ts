"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type CreateState = { error: string | null };

export type StatusResult = { error: string | null };

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function makeJoinCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  let code = "";
  for (const byte of bytes) {
    code += CODE_ALPHABET[byte % CODE_ALPHABET.length];
  }
  return code;
}

export async function createSession(
  _prev: CreateState,
  formData: FormData
): Promise<CreateState> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Your session expired. Sign in again." };

  const subject = String(formData.get("subject") ?? "").trim();
  const title = String(formData.get("title") ?? "").trim();
  const local = String(formData.get("starts_at_local") ?? "");
  const offsetMinutes = Number(formData.get("tz_offset_minutes") ?? "0");

  if (subject.length < 2) return { error: "Add a subject, like Math." };
  if (subject.length > 60) return { error: "Keep the subject under 60 characters." };
  if (title.length > 90) return { error: "Keep the title under 90 characters." };
  if (!local) return { error: "Pick a date and time." };

  const parsed = Date.parse(`${local}:00Z`);
  if (!Number.isFinite(parsed) || !Number.isFinite(offsetMinutes)) {
    return { error: "That date and time does not look right." };
  }
  const utcMs = parsed + offsetMinutes * 60_000;
  if (utcMs < Date.now() - 5 * 60_000) {
    return { error: "Pick a time in the future." };
  }

  let lastMessage = "";
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const join_code = makeJoinCode();
    const { error } = await supabase.from("tb_sessions").insert({
      tutor_id: user.id,
      subject,
      title: title || subject,
      starts_at: new Date(utcMs).toISOString(),
      join_code,
    });
    if (!error) {
      revalidatePath("/dashboard");
      redirect(`/dashboard?created=${join_code}`);
    }
    lastMessage = error.message;
    if (error.code !== "23505") break;
  }

  return { error: `Could not create the class. ${lastMessage}` };
}

export async function setSessionStatus(
  sessionId: string,
  status: "live" | "ended"
): Promise<StatusResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Your session expired. Sign in again." };
  if (status !== "live" && status !== "ended") return { error: "Unknown status." };

  const { data, error } = await supabase
    .from("tb_sessions")
    .update({ status })
    .eq("id", sessionId)
    .eq("tutor_id", user.id)
    .select("join_code")
    .maybeSingle();

  if (error) return { error: error.message };
  if (!data) return { error: "Class not found, or it is not yours." };

  revalidatePath("/dashboard");
  revalidatePath(`/lobby/${data.join_code}`);
  return { error: null };
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/");
}
