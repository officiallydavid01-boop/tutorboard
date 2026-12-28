import Link from "next/link";
import { Logo } from "@/components/Logo";
import { JoinCodeForm } from "@/components/JoinCodeForm";

const features = [
  {
    title: "One shared board",
    text: "The lesson lives on a chalkboard-style canvas. Faces stay small, so the work stays big.",
    icon: "M4 5h16v11H4z M8 20h8 M12 16v4",
  },
  {
    title: "Join from any phone",
    text: "Students open a link, type a name, and wait in the lobby. No account, no download.",
    icon: "M8 3h8v18H8z M11 18h2",
  },
  {
    title: "Built for peer tutors",
    text: "Make a class, share the link, start when students arrive. Free while we test.",
    icon: "M12 4v16 M4 12h16",
  },
];

export default function HomePage() {
  return (
    <main className="flex flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
        <Logo />
        <Link
          href="/login"
          className="rounded-full border border-line bg-surface px-4 py-2 text-sm font-extrabold text-ink transition-colors hover:border-primary/50 hover:text-primary"
        >
          Tutor sign in
        </Link>
      </header>

      <section className="mx-auto grid w-full max-w-6xl items-center gap-10 px-5 pb-14 pt-4 sm:px-8 lg:grid-cols-[1.02fr_0.98fr] lg:gap-14 lg:pt-10">
        <div className="flex flex-col gap-6">
          <span className="inline-flex w-fit items-center gap-2 rounded-full border border-line bg-surface px-3.5 py-1.5 text-xs font-extrabold uppercase tracking-[0.14em] text-primary">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" />
            Built for students who tutor each other
          </span>
          <h1 className="font-display text-4xl font-extrabold leading-[1.08] tracking-tight text-ink sm:text-5xl">
            One shared board.
            <br />
            <span className="text-primary">Zero meeting-room chaos.</span>
          </h1>
          <p className="max-w-xl text-lg leading-relaxed text-muted">
            TutorBoard is a study board for small peer classes. Set a time, share a
            link on WhatsApp, and let your classmates join the lobby from any phone
            or laptop.
          </p>

          <div className="grid gap-3 sm:grid-cols-2">
            <Link
              href="/login"
              className="group flex flex-col gap-1 rounded-2xl bg-primary px-5 py-4 text-white shadow-lg shadow-primary/20 transition-colors hover:bg-primary-dark"
            >
              <span className="text-base font-extrabold">I&apos;m a tutor</span>
              <span className="text-sm text-white/85">Create a class and share the link →</span>
            </Link>
            <div className="rounded-2xl border border-line bg-surface px-5 py-4">
              <JoinCodeForm />
            </div>
          </div>
        </div>

        <div className="relative">
          <div className="board-surface relative overflow-hidden rounded-[28px] p-6 text-chalk shadow-2xl shadow-board/25 sm:p-8">
            <div className="flex items-center justify-between gap-3 text-xs font-bold uppercase tracking-[0.18em] text-chalk/60">
              <span>Today&apos;s board</span>
              <span className="rounded-full border border-chalk/20 px-2.5 py-1 normal-case tracking-normal text-chalk/80">
                Math · 5:00 PM
              </span>
            </div>
            <p className="mt-5 font-display text-2xl font-extrabold text-chalk sm:text-3xl">
              Quadratic equations
            </p>
            <div className="mt-5 space-y-3 font-display text-xl text-chalk/90 sm:text-2xl">
              <p>
                ax² + bx + c = 0
              </p>
              <p className="text-note">
                x = (−b ± √(b² − 4ac)) / 2a
              </p>
              <p className="text-chalk/70">When b² − 4ac &lt; 0 → no real roots</p>
            </div>

            <div className="mt-7 flex flex-wrap items-end justify-between gap-4">
              <div className="flex items-center gap-2">
                {["MA", "JO", "LN"].map((tag) => (
                  <span
                    key={tag}
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-chalk/10 text-xs font-extrabold text-chalk ring-1 ring-chalk/25"
                  >
                    {tag}
                  </span>
                ))}
                <span className="ml-1 text-sm text-chalk/70">7 students waiting</span>
              </div>
              <div className="note-surface rounded-xl px-4 py-2 text-sm font-extrabold text-ink">
                Class starts at 5:00 PM
              </div>
            </div>
          </div>
          <div className="absolute -right-3 -top-4 hidden rotate-6 rounded-full bg-accent px-4 py-1.5 text-xs font-extrabold uppercase tracking-widest text-ink shadow-md sm:block">
            Share a link
          </div>
        </div>
      </section>

      <section className="mx-auto w-full max-w-6xl px-5 pb-16 sm:px-8">
        <div className="grid gap-4 sm:grid-cols-3">
          {features.map((feature) => (
            <div
              key={feature.title}
              className="rounded-2xl border border-line bg-surface p-5 shadow-sm"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-note text-ink">
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d={feature.icon} />
                </svg>
              </span>
              <h2 className="mt-4 font-display text-lg font-extrabold text-ink">{feature.title}</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-muted">{feature.text}</p>
            </div>
          ))}
        </div>
      </section>

      <footer className="mt-auto border-t border-line/80">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-2 px-5 py-6 text-sm text-muted sm:flex-row sm:px-8">
          <span>TutorBoard · free while we test</span>
          <span className="font-semibold">Learn together, on one board.</span>
        </div>
      </footer>
    </main>
  );
}
