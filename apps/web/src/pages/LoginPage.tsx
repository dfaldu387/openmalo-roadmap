import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { GanttChartSquare, ShieldCheck, Users } from "lucide-react";
import { api, ApiError } from "../lib/api";
import { Button, Field, Input } from "../components/ui";

const HIGHLIGHTS = [
  { Icon: GanttChartSquare, text: "See every project, milestone and task in one timeline." },
  { Icon: Users, text: "Clients see their own roadmap, and nothing else." },
  { Icon: ShieldCheck, text: "Every change is recorded, with who made it and why." },
];

export function LoginPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!email.trim()) return setError("Enter your email.");
    if (!password) return setError("Enter your password.");
    setBusy(true);
    try {
      await api.login(email, password);
      await qc.invalidateQueries({ queryKey: ["me"] });
      const from = params.get("from");
      navigate(from && from.startsWith("/") ? from : "/roadmap", { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-full lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      {/* Brand panel: shown on large screens; the gradient is the one brand accent on this screen. */}
      <aside className="relative hidden overflow-hidden bg-brand-gradient p-12 text-brand-ink lg:flex lg:flex-col lg:justify-between" aria-label="About OpenMalo">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-input bg-brand-ink/20 text-sm font-bold">OM</span>
          <span className="text-md font-semibold">OpenMalo Roadmap</span>
        </div>
        <div className="max-w-md">
          <h2 className="text-xl font-bold leading-tight">Delivery, in plain sight.</h2>
          <p className="mt-3 text-sm opacity-90">Projects, milestones and tasks for every client, with the dates and the reasons behind them.</p>
          <ul className="mt-8 flex flex-col gap-4">
            {HIGHLIGHTS.map(({ Icon, text }) => (
              <li key={text} className="flex items-start gap-3 text-sm">
                <span className="grid size-8 shrink-0 place-items-center rounded-input bg-brand-ink/15">
                  <Icon size={16} aria-hidden="true" />
                </span>
                <span className="pt-1.5">{text}</span>
              </li>
            ))}
          </ul>
        </div>
      </aside>

      {/* Form panel */}
      <section className="flex items-center justify-center bg-canvas p-6 sm:p-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <span className="grid size-9 place-items-center rounded-input bg-brand-gradient text-xs font-bold text-brand-ink">OM</span>
            <span className="text-md font-semibold">OpenMalo Roadmap</span>
          </div>
          <h1 className="page-title">Sign in</h1>
          <p className="mt-1.5 text-sm text-ink-2">Sign in to see your projects and progress.</p>
          <form onSubmit={submit} className="mt-8 flex flex-col gap-5 rounded-card border border-line bg-surface p-6 shadow-elevated" noValidate>
            <Field label="Email" error={error?.startsWith("Enter your email") ? error : null}>
              <Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
            </Field>
            <Field label="Password" error={error?.startsWith("Enter your password") ? error : null}>
              <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            {error && !error.startsWith("Enter your") && (
              <p className="rounded-input bg-risk/10 px-3 py-2 text-sm text-risk" role="alert">
                {error}
              </p>
            )}
            <Button type="submit" variant="primary" disabled={busy} loading={busy} className="h-10 w-full">
              {busy ? "Signing in…" : "Sign in"}
            </Button>
          </form>
        </div>
      </section>
    </main>
  );
}
