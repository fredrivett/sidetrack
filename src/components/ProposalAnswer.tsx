"use client";

import { useState, useTransition } from "react";
import { Check, X } from "lucide-react";
import { unstable_rethrow, useRouter } from "next/navigation";
import { answerProposalAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/form-error";
import { PendingLabel } from "@/components/ui/pending-label";

/**
 * Approve or decline a proposal, as its list's admin. It holds while it
 * saves (the server can refuse one that's expired or answered meanwhile),
 * then the page shows the answer. A failure shows here, where the person
 * is looking, as the settings panels' do (AGENTS.md, Saving changes).
 */
export function ProposalAnswer({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [answering, setAnswering] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const answer = (approve: boolean) =>
    !pending &&
    start(async () => {
      setAnswering(approve);
      setError(null);
      try {
        await answerProposalAction(id, approve);
        router.refresh();
      } catch (err) {
        // A signed-out session rejects with Next's redirect to /login.
        unstable_rethrow(err);
        setError(`Couldn't ${approve ? "approve" : "decline"} it. Please try again.`);
        // It may have been answered, expired or withdrawn meanwhile: show that.
        router.refresh();
      }
    });
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" size="lg" className="aria-disabled:opacity-50" aria-disabled={pending || undefined} onClick={() => answer(false)}>
          <PendingLabel pending={pending && answering === false} icon={X} pendingLabel="Declining">
            Decline
          </PendingLabel>
        </Button>
        <Button size="lg" className="aria-disabled:opacity-50" aria-disabled={pending || undefined} onClick={() => answer(true)}>
          <PendingLabel pending={pending && answering === true} icon={Check} pendingLabel="Approving">
            Approve
          </PendingLabel>
        </Button>
      </div>
      {error && <FormError className="text-center">{error}</FormError>}
    </div>
  );
}
