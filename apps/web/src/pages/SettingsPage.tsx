// Settings: your name, password, sessions, display preferences and the business time zone.
import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, ApiError, useMe, useRoadmap, useSessions } from "../lib/api";
import { useScope } from "../lib/scope";
import { usePrefs, type Density, type ThemeChoice } from "../lib/theme";
import { useToast } from "../lib/toast";
import { fmtDate } from "../lib/format";
import { PageTitle, Section, EmptyState, ErrorState } from "../components/kit";
import { Button, Field, Input, Segmented } from "../components/ui";
import { PasswordForm } from "./ChangePasswordPage";

export function SettingsPage() {
  const scope = useScope();
  const me = useMe();
  const roadmap = useRoadmap({ view: scope.view, clientId: scope.activeClientId });
  const timeZone = roadmap.data?.timeZone ?? "Europe/London";
  const { theme, setTheme, density, setDensity } = usePrefs();

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageTitle title="Settings" subtitle={`Signed in as ${scope.me.email}`} />
      <div className="flex-1 overflow-y-auto px-4 pb-10 pt-4 sm:px-6">
        <div className="grid max-w-5xl gap-5 lg:grid-cols-2">
          <ProfileSection initialName={me.data?.name ?? ""} />

          <Section title="Password">
            <PasswordForm onDone={() => undefined} />
          </Section>

          <Section title="Display">
            <div className="flex flex-col gap-5">
              <div className="flex flex-col gap-2">
                <span className="text-sm font-semibold">Theme</span>
                <Segmented
                  label="Theme"
                  value={theme}
                  onChange={(v) => setTheme(v as ThemeChoice)}
                  options={[
                    { value: "dark", label: "Dark" },
                    { value: "light", label: "Light" },
                    { value: "system", label: "Match system" },
                  ]}
                />
              </div>
              <div className="flex flex-col gap-2">
                <span className="text-sm font-semibold">Density</span>
                <Segmented
                  label="Density"
                  value={density}
                  onChange={(v) => setDensity(v as Density)}
                  options={[
                    { value: "comfortable", label: "Comfortable" },
                    { value: "compact", label: "Compact" },
                  ]}
                />
                <p className="text-xs text-ink-2">Saved on this device only.</p>
              </div>
            </div>
          </Section>

          <Section title="Business time zone">
            <p className="text-sm">
              Dates and “overdue” are worked out in <span className="font-semibold">{timeZone}</span> for everyone, so the whole team and every client see the same day.
            </p>
            <p className="mt-2 text-xs text-ink-2">
              The time zone is set by the server and is read-only here. Changing it moves every due date and is an admin task.
            </p>
          </Section>

          <SessionsSection />
        </div>
      </div>
    </div>
  );
}

function ProfileSection({ initialName }: { initialName: string }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [name, setName] = useState(initialName);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setName(initialName), [initialName]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError("Enter your name.");
    if (name.trim() === initialName) return;
    setError(null);
    setBusy(true);
    try {
      await api.updateProfile(name.trim());
      await qc.invalidateQueries({ queryKey: ["me"] });
      toast({ message: "Name updated", tone: "ok" });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Your name was not saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="Your profile">
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Field label="Name" error={error}>
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
        </Field>
        <div className="flex justify-end">
          <Button type="submit" variant="primary" disabled={busy}>{busy ? "Saving…" : "Save name"}</Button>
        </div>
      </form>
    </Section>
  );
}

function SessionsSection() {
  const sessions = useSessions();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const others = (sessions.data?.sessions ?? []).filter((s) => !s.current).length;

  async function revoke() {
    setBusy(true);
    try {
      await api.revokeOtherSessions();
      await qc.invalidateQueries({ queryKey: ["sessions"] });
      toast({ message: "Other devices have been signed out", tone: "ok" });
    } catch (err) {
      toast({ message: err instanceof ApiError ? err.message : "Could not sign out other devices.", tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section
      title="Where you're signed in"
      action={
        <Button size="sm" onClick={() => void revoke()} disabled={busy || others === 0}>
          Sign out other devices
        </Button>
      }
    >
      {sessions.isError && <ErrorState message={(sessions.error as Error).message} onRetry={() => void sessions.refetch()} />}
      {sessions.data && sessions.data.sessions.length === 0 && <EmptyState title="No sessions found" />}
      {sessions.data && sessions.data.sessions.length > 0 && (
        <ul className="flex flex-col divide-y divide-line">
          {sessions.data.sessions.map((s, i) => (
            <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
              <span>
                {s.current ? <span className="font-semibold">This device</span> : "Another device"}
                <span className="block text-xs text-ink-2">Signed in {fmtDate(s.createdAt.slice(0, 10))} · last active {fmtDate(s.lastSeenAt.slice(0, 10))}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
