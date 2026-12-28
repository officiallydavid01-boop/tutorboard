"use client";

import { useActionState, useMemo, useState } from "react";
import { useHydrated } from "@/lib/use-hydrated";
import { createSession, type CreateState } from "./actions";

const initialState: CreateState = { error: null };

const SUBJECT_SUGGESTIONS = [
  "Math",
  "Physics",
  "Chemistry",
  "Biology",
  "English",
  "History",
  "Computer Science",
  "Economics",
];

function defaultLocalTime(): string {
  const date = new Date(Date.now() + 60 * 60 * 1000);
  date.setMinutes(Math.ceil(date.getMinutes() / 15) * 15, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function CreateSessionForm() {
  const [state, formAction, pending] = useActionState(createSession, initialState);
  const hydrated = useHydrated();
  const [when, setWhen] = useState("");
  // Set the default time only in the browser, so it uses the tutor's time zone.
  const defaultValue = useMemo(() => (hydrated ? defaultLocalTime() : ""), [hydrated]);
  const value = when || defaultValue;
  const offset = hydrated ? new Date().getTimezoneOffset() : 0;

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1.5 text-sm font-bold text-ink">
        Subject
        <input
          name="subject"
          list="tb-subjects"
          placeholder="e.g. Math"
          maxLength={60}
          required
          className="rounded-xl border border-line bg-surface px-4 py-2.5 text-base font-semibold outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
        />
        <datalist id="tb-subjects">
          {SUBJECT_SUGGESTIONS.map((subject) => (
            <option key={subject} value={subject} />
          ))}
        </datalist>
      </label>

      <label className="flex flex-col gap-1.5 text-sm font-bold text-ink">
        What is the lesson about?
        <input
          name="title"
          placeholder="e.g. Quadratic equations"
          maxLength={90}
          className="rounded-xl border border-line bg-surface px-4 py-2.5 text-base font-semibold outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
        />
      </label>

      <label className="flex flex-col gap-1.5 text-sm font-bold text-ink">
        Date and time
        <input
          name="starts_at_local"
          type="datetime-local"
          value={value}
          onChange={(event) => setWhen(event.target.value)}
          required
          className="rounded-xl border border-line bg-surface px-4 py-2.5 text-base font-semibold outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
        />
        <span className="text-xs font-semibold text-muted">Your local time. Students see it in their own time zone.</span>
      </label>

      <input type="hidden" name="tz_offset_minutes" value={offset} />

      {state.error && (
        <p className="rounded-xl border border-danger/25 bg-danger/5 px-4 py-2.5 text-sm font-semibold text-danger">
          {state.error}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="rounded-xl bg-primary px-4 py-3 text-base font-extrabold text-white shadow-lg shadow-primary/20 transition-colors hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-60"
      >
        {pending ? "Creating your board…" : "Create class & get link"}
      </button>
    </form>
  );
}
