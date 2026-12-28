"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Logo } from "@/components/Logo";
import { createClient } from "@/lib/supabase/client";

type Mode = "signin" | "signup";

function friendlyAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("invalid login credentials")) {
    return "That email and password do not match. Check them and try again.";
  }
  if (lower.includes("already registered") || lower.includes("already been registered")) {
    return "That email already has an account. Sign in instead.";
  }
  if (lower.includes("password should be at least")) {
    return "Use a password with at least 6 characters.";
  }
  if (lower.includes("unable to validate email") || lower.includes("invalid email")) {
    return "Check the email address and try again.";
  }
  if (lower.includes("rate limit") || lower.includes("too many")) {
    return "Too many tries. Wait a minute and try again.";
  }
  return message;
}

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const cleanEmail = email.trim().toLowerCase();
    const cleanName = name.trim();

    if (!cleanEmail || !cleanEmail.includes("@")) {
      setError("Enter your email address.");
      return;
    }
    if (password.length < 6) {
      setError("Use a password with at least 6 characters.");
      return;
    }
    if (mode === "signup" && cleanName.length < 2) {
      setError("Enter your name, so students know who is teaching.");
      return;
    }

    setBusy(true);
    try {
      const supabase = createClient();

      if (mode === "signup") {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
        });
        if (signUpError) {
          setError(friendlyAuthError(signUpError.message));
          return;
        }
        if (!data.session || !data.user) {
          setError("We could not open your account yet. Try signing in.");
          setMode("signin");
          return;
        }
        const { error: profileError } = await supabase
          .from("tb_profiles")
          .upsert({ id: data.user.id, display_name: cleanName.slice(0, 40) });
        if (profileError) {
          setError("Account made, but the profile failed. Try signing in again.");
          return;
        }
      } else {
        const { data, error: signInError } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (signInError) {
          setError(friendlyAuthError(signInError.message));
          return;
        }
        const { data: existing } = await supabase
          .from("tb_profiles")
          .select("id")
          .eq("id", data.user.id)
          .maybeSingle();
        if (!existing) {
          const fallback = cleanName || cleanEmail.split("@")[0];
          await supabase
            .from("tb_profiles")
            .upsert({ id: data.user.id, display_name: fallback.slice(0, 40) });
        }
      }

      router.push("/dashboard");
      router.refresh();
    } catch {
      setError("Something went wrong. Check your internet and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
        <Logo />
        <Link href="/" className="text-sm font-bold text-muted transition-colors hover:text-primary">
          ← Back home
        </Link>
      </header>

      <section className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-5 pb-16 sm:px-0">
        <div className="overflow-hidden rounded-3xl border border-line bg-surface shadow-xl shadow-board/10">
          <div className="board-surface px-6 py-5 text-chalk">
            <p className="text-xs font-extrabold uppercase tracking-[0.18em] text-chalk/60">
              Tutor space
            </p>
            <h1 className="mt-1 font-display text-2xl font-extrabold">
              {mode === "signup" ? "Make your tutor account" : "Welcome back, tutor"}
            </h1>
          </div>

          <form onSubmit={onSubmit} className="flex flex-col gap-4 px-6 py-6">
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-paper p-1">
              <button
                type="button"
                onClick={() => { setMode("signin"); setError(null); }}
                className={`rounded-lg px-3 py-2 text-sm font-extrabold transition-colors ${
                  mode === "signin" ? "bg-surface text-ink shadow-sm" : "text-muted hover:text-ink"
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => { setMode("signup"); setError(null); }}
                className={`rounded-lg px-3 py-2 text-sm font-extrabold transition-colors ${
                  mode === "signup" ? "bg-surface text-ink shadow-sm" : "text-muted hover:text-ink"
                }`}
              >
                Create account
              </button>
            </div>

            {mode === "signup" && (
              <label className="flex flex-col gap-1.5 text-sm font-bold text-ink">
                Your name
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="e.g. Amina"
                  autoComplete="name"
                  maxLength={40}
                  className="rounded-xl border border-line bg-surface px-4 py-2.5 text-base font-semibold outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </label>
            )}

            <label className="flex flex-col gap-1.5 text-sm font-bold text-ink">
              Email
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                className="rounded-xl border border-line bg-surface px-4 py-2.5 text-base font-semibold outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </label>

            <label className="flex flex-col gap-1.5 text-sm font-bold text-ink">
              Password
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="At least 6 characters"
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
                className="rounded-xl border border-line bg-surface px-4 py-2.5 text-base font-semibold outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </label>

            {error && (
              <p className="rounded-xl border border-danger/25 bg-danger/5 px-4 py-2.5 text-sm font-semibold text-danger">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-primary px-4 py-3 text-base font-extrabold text-white shadow-lg shadow-primary/20 transition-colors hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy
                ? "One moment…"
                : mode === "signup"
                  ? "Create my account"
                  : "Sign in to my board"}
            </button>

            <p className="text-center text-sm text-muted">
              {mode === "signin" ? (
                <>
                  New tutor?{" "}
                  <button type="button" onClick={() => { setMode("signup"); setError(null); }} className="font-extrabold text-primary hover:underline">
                    Create an account
                  </button>
                </>
              ) : (
                <>
                  Already have an account?{" "}
                  <button type="button" onClick={() => { setMode("signin"); setError(null); }} className="font-extrabold text-primary hover:underline">
                    Sign in
                  </button>
                </>
              )}
            </p>
          </form>
        </div>
        <p className="mt-4 text-center text-sm text-muted">
          Students do not need an account. They join with a link.
        </p>
      </section>
    </main>
  );
}
