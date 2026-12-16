"use client";

import { type FormEvent, useState } from "react";
import Link from "next/link";
import { KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PendingLabel } from "@/components/ui/pending-label";
import { resetPassword } from "@/auth/client";
import { FormError } from "@/components/ui/form-error";

export function ResetPasswordForm({ token }: { token: string }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  // onSubmit, not a form action: React holds an action's state updates until
  // it finishes, so the button would never show it's pending.
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    const newPassword = String(formData.get("password") ?? "");
    const confirm = String(formData.get("confirm") ?? "");
    // Confirm client-side: a typo'd password here means another trip through
    // the email flow (the reset also revokes every existing session).
    if (newPassword !== confirm) {
      setError("Passwords don't match.");
      setPending(false);
      return;
    }
    try {
      const res = await resetPassword({ newPassword, token });
      if (res.error) {
        setError(res.error.message ?? "Password reset failed.");
        return;
      }
      setDone(true);
    } finally {
      setPending(false);
    }
  }

  if (done) {
    return (
      <p className="text-center text-sm text-muted-foreground">
        Password updated.{" "}
        <Link href="/login" className="text-foreground underline">
          Sign in
        </Link>{" "}
        with your new password.
      </p>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <Input
        name="password"
        type="password"
        autoComplete="new-password"
        placeholder="New password"
        required
        className="h-9"
        minLength={8}
        autoFocus
      />
      <Input
        name="confirm"
        type="password"
        autoComplete="new-password"
        placeholder="Confirm new password"
        required
        className="h-9"
        minLength={8}
      />
      {error && <FormError>{error}</FormError>}
      <Button type="submit" size="lg" disabled={pending} className="w-full">
        <PendingLabel pending={pending} icon={KeyRound} pendingLabel="Updating password">
          Update password
        </PendingLabel>
      </Button>
    </form>
  );
}
