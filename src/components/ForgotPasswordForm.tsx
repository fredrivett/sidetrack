"use client";

import { type FormEvent, useState } from "react";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PendingLabel } from "@/components/ui/pending-label";
import { requestPasswordReset } from "@/auth/client";
import { FormError } from "@/components/ui/form-error";

export function ForgotPasswordForm({
  emailEnabled,
}: {
  // Whether the server can actually send email (SMTP or Resend). Without
  // it the reset link is logged to the server console, so point self-hosted
  // operators there instead of at an inbox that will stay empty.
  emailEnabled: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  // onSubmit, not a form action: React holds an action's state updates until
  // it finishes, so the button would never show it's pending.
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    const email = String(formData.get("email") ?? "").trim();
    try {
      // The server answers identically whether or not the account exists
      // (anti-enumeration), so success here just means "request accepted".
      const res = await requestPasswordReset({
        email,
        redirectTo: "/reset-password",
      });
      if (res.error) {
        setError(res.error.message ?? "Something went wrong. Try again.");
        return;
      }
      setSent(true);
    } finally {
      setPending(false);
    }
  }

  if (sent) {
    return (
      <p className="text-center text-sm text-muted-foreground">
        {emailEnabled
          ? "If an account exists for that email, a reset link is on its way. The link expires in 1 hour."
          : "If an account exists for that email, a reset link has been logged to the server console. The link expires in 1 hour."}
      </p>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <Input
        name="email"
        type="email"
        autoComplete="email"
        placeholder="Email"
        required
        className="h-9"
        autoFocus
      />
      {error && <FormError>{error}</FormError>}
      <Button type="submit" size="lg" disabled={pending} className="w-full">
        <PendingLabel pending={pending} icon={Send} pendingLabel="Sending">
          Send reset link
        </PendingLabel>
      </Button>
    </form>
  );
}
