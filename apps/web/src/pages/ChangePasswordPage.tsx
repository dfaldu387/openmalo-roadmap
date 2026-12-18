// Choose a new password. Shown on the first sign-in after an admin sets a temporary password,
// and reused on the Settings page. Other devices are signed out when it changes.
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { api, ApiError, useMe } from "../lib/api";
import { validatePasswordChange, hasErrors, PASSWORD_MIN } from "../lib/validation";
import { Button, Field, Input } from "../components/ui";
import { useToast } from "../lib/toast";

export function PasswordForm({ onDone, forced = false }: { onDone: () => void; forced?: boolean }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [form, setForm] = useState({ currentPassword: "", newPassword: "", confirm: "" });
  const [errors, setErrors] = useState<Partial<Record<"currentPassword" | "newPassword" | "confirm", string>>>({});
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const found = validatePasswordChange(form);
    setErrors(found);
    setFormError(null);
    if (hasErrors(found)) return;
    setBusy(true);
    try {
      await api.changePassword(form.currentPassword, form.newPassword);
      await qc.invalidateQueries({ queryKey: ["me"] });
      toast({ message: "Password changed. Other devices have been signed out.", tone: "ok" });
      setForm({ currentPassword: "", newPassword: "", confirm: "" });
      onDone();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Your password was not changed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <Field label={forced ? "Temporary password" : "Current password"} error={errors.currentPassword}>
        <Input type="password" autoComplete="current-password" value={form.currentPassword} onChange={(e) => setForm({ ...form, currentPassword: e.target.value })} />
      </Field>
      <Field label="New password" error={errors.newPassword} hint={`At least ${PASSWORD_MIN} characters. Use a phrase you can remember.`}>
        <Input type="password" autoComplete="new-password" value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} />
      </Field>
      <Field label="Confirm new password" error={errors.confirm}>
        <Input type="password" autoComplete="new-password" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} />
      </Field>
      {formError && <p role="alert" className="text-sm text-risk">{formError}</p>}
      <div className="flex justify-end">
        <Button type="submit" variant="primary" disabled={busy}>{busy ? "Saving…" : "Change password"}</Button>
      </div>
    </form>
  );
}

export function ChangePasswordPage() {
  const me = useMe();
  const navigate = useNavigate();
  const name = me.data?.name ?? "";
  return (
    <div className="flex min-h-full items-start justify-center bg-canvas p-6 pt-16">
      <section aria-labelledby="cp-title" className="w-full max-w-md rounded-card border border-line bg-surface p-6">
        <h1 id="cp-title" className="page-title">Choose a new password</h1>
        <p className="mt-2 text-sm text-ink-2">
          {name ? `Hi ${name}. ` : ""}Your account was given a temporary password. Set your own before you carry on.
        </p>
        <div className="mt-6">
          <PasswordForm forced onDone={() => navigate("/roadmap", { replace: true })} />
        </div>
      </section>
    </div>
  );
}
