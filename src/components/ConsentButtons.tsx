"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { authClient } from "@/auth/client";
import { Button } from "@/components/ui/button";
import { PendingLabel } from "@/components/ui/pending-label";
import { FormError } from "@/components/ui/form-error";

/**
 * Allow or Cancel on the Allow page. Either one goes back to the app: the auth
 * client sends the page's signed request along and follows Better Auth's
 * redirect. Both hold, dimmed, until it does.
 */
export function ConsentButtons({ name }: { name: string }) {
  const [pending, setPending] = useState<"allow" | "cancel" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function answer(accept: boolean) {
    if (pending) return;
    setPending(accept ? "allow" : "cancel");
    setError(null);
    const res = await authClient
      .$fetch<{ redirect: boolean; url: string }>("/oauth2/consent", { method: "POST", body: { accept } })
      .catch(() => null);
    // On success the page is already on its way back to the app.
    if (!res || res.error) {
      setError(`Couldn't answer ${name}. Please try again.`);
      setPending(null);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        {/* aria-disabled while saving, not disabled, so focus stays put. */}
        <Button
          variant="outline"
          className="flex-1 aria-disabled:opacity-50"
          aria-disabled={!!pending || undefined}
          onClick={() => void answer(false)}
        >
          <PendingLabel pending={pending === "cancel"} pendingLabel="Cancelling">
            Cancel
          </PendingLabel>
        </Button>
        <Button
          className="flex-1 aria-disabled:opacity-50"
          aria-disabled={!!pending || undefined}
          onClick={() => void answer(true)}
        >
          <PendingLabel pending={pending === "allow"} icon={Check} pendingLabel="Allowing">
            Allow
          </PendingLabel>
        </Button>
      </div>
      {error && (
        <FormError className="text-center">
          {error}
        </FormError>
      )}
    </div>
  );
}
