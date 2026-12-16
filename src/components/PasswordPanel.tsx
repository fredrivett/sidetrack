"use client";

import { useRef, useState, type FormEvent } from "react";
import { KeyRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PendingLabel } from "@/components/ui/pending-label";
import { Input } from "@/components/ui/input";
import { changePassword } from "@/auth/client";
import { SettingsRow } from "@/components/ui/settings-section";
import { FormError } from "@/components/ui/form-error";

/**
 * Change the signed-in user's password. Better Auth checks the current one
 * and writes the new hash; the audit row comes from the accounts trigger
 * (migration 0021). Other sessions are always signed out, as after a reset:
 * a password change usually means the old one shouldn't be trusted, and this
 * device stays signed in with a fresh session.
 */
export function PasswordPanel({ email }: { email: string }) {
  // Closed to one line until asked for: most visits don't change it.
  const [open, setOpen] = useState(false);
  // Closing removes the focused form; focus goes back to Change password,
  // as it comes back.
  const refocus = useRef(false);
  const close = () => {
    refocus.current = true;
    setOpen(false);
  };
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // onSubmit, not a form action: an action resets the fields even on a
  // failed attempt, so a typo in "confirm" would wipe all three.
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const currentPassword = String(data.get("current") ?? "");
    const newPassword = String(data.get("password") ?? "");
    setError(null);
    if (newPassword !== String(data.get("confirm") ?? "")) {
      setError("New passwords don't match.");
      return;
    }
    if (newPassword === currentPassword) {
      setError("Choose a password different from your current one.");
      return;
    }
    setPending(true);
    try {
      const res = await changePassword({
        currentPassword,
        newPassword,
        revokeOtherSessions: true,
      });
      if (res.error) {
        setError(
          res.error.code === "INVALID_PASSWORD"
            ? "Current password is incorrect."
            : (res.error.message ?? "Couldn't change password."),
        );
        return;
      }
      form.reset();
      close();
      toast.success("Password changed", {
        description: "Your other devices are signed out.",
      });
    } catch {
      setError("Couldn't change password.");
    } finally {
      setPending(false);
    }
  }

  return (
    <SettingsRow
      label="Password"
      hint="Changing it signs you out on your other devices."
      control={
        !open && (
          <Button
            size="sm"
            variant="outline"
            ref={(el) => {
              if (el && refocus.current) {
                refocus.current = false;
                el.focus();
              }
            }}
            onClick={() => setOpen(true)}
          >
            Change password
          </Button>
        )
      }
    >
    {open && (
    <form onSubmit={onSubmit} className="space-y-3">
      {/* Lets password managers file the change against this account. */}
      <input
        type="text"
        name="username"
        autoComplete="username"
        value={email}
        hidden
        readOnly
      />
      <div className="space-y-1.5">
        <label htmlFor="password-current" className="block text-xs text-muted-foreground">
          Current password
        </label>
        <Input
          id="password-current"
          name="current"
          autoFocus
          type="password"
          autoComplete="current-password"
          required
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="password-password" className="block text-xs text-muted-foreground">
          New password
        </label>
        <Input
          id="password-password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="password-confirm" className="block text-xs text-muted-foreground">
          Confirm new password
        </label>
        <Input
          id="password-confirm"
          name="confirm"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
        />
      </div>
      <p className="text-xs text-muted-foreground">At least 8 characters.</p>
      {error && (
        <FormError>
          {error}
        </FormError>
      )}
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() => {
            close();
            setError(null);
          }}
        >
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={pending}>
          <PendingLabel pending={pending} icon={KeyRound} pendingLabel="Changing password">
            Change password
          </PendingLabel>
        </Button>
      </div>
    </form>
    )}
    </SettingsRow>
  );
}
