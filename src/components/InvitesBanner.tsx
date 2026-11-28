"use client";

import Link from "next/link";
import { useTransition } from "react";
import {
  acceptInviteAction,
  acceptJoinRequestAction,
  acceptSpaceInviteAction,
  declineInviteAction,
  declineJoinRequestAction,
  declineSpaceInviteAction,
} from "@/app/actions";
import type { JoinRequestView } from "@/core/agents";
import type { PendingInviteView } from "@/core/members";
import type { PendingSpaceInviteView } from "@/core/spaces";
import { Button } from "@/components/ui/button";
import { roleWords } from "@/lib/roles";
import { runAction } from "./run-action";

/**
 * A strip of pending invites shown above the board, to lists and to Spaces,
 * and photos an agent read that are waiting to be added (each links to its
 * review).
 * Each can be accepted (the list, or the Space's lists, join your board) or
 * declined (the invite is dropped). So can agents asking to join a list you
 * admin. Renders nothing when there are none.
 */
export function InvitesBanner({
  invites,
  spaceInvites,
  photos = [],
  joinRequests = [],
}: {
  invites: PendingInviteView[];
  spaceInvites: PendingSpaceInviteView[];
  photos?: Array<{ id: string; agentName: string | null }>;
  joinRequests?: JoinRequestView[];
}) {
  // While one answer saves, the buttons dim and ignore presses but keep
  // focus (aria-disabled, not disabled), as the board's other holds do.
  const [pending, start] = useTransition();
  if (invites.length === 0 && spaceInvites.length === 0 && photos.length === 0 && joinRequests.length === 0) return null;

  return (
    <div className="shrink-0 space-y-2 border-b border-amber-200 bg-amber-50 px-4 py-2 dark:border-amber-900 dark:bg-amber-950/40">
      {photos.map((photo) => (
        <div key={photo.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 text-sm">
          <span className="min-w-0 flex-1 basis-48 text-amber-900 dark:text-amber-200">
            {photo.agentName ? (
              <span className="font-medium">{photo.agentName}</span>
            ) : (
              "An agent"
            )}{" "}
            read a photo for you to add
          </span>
          <Button size="sm" className="ml-auto" render={<Link href={`/sources/${photo.id}`} />} nativeButton={false}>
            Review
          </Button>
        </div>
      ))}
      {spaceInvites.map((invite) => (
        <div key={invite.spaceId} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 text-sm">
          <span className="min-w-0 flex-1 basis-48 text-amber-900 dark:text-amber-200">
            You&rsquo;re invited to join the space{" "}
            <span className="font-medium">“{invite.spaceName}”</span> and share its lists
          </span>
          <div className="ml-auto flex shrink-0 gap-2">
            <Button
              size="sm"
              aria-disabled={pending || undefined}
              className="aria-disabled:opacity-50"
              onClick={() =>
                !pending &&
                start(async () => {
                  await runAction(
                    acceptSpaceInviteAction(invite.spaceId),
                    `join “${invite.spaceName}”`,
                  );
                })
              }
            >
              Join
            </Button>
            <Button
              size="sm"
              variant="outline"
              aria-disabled={pending || undefined}
              className="aria-disabled:opacity-50"
              onClick={() =>
                !pending &&
                start(async () => {
                  await runAction(
                    declineSpaceInviteAction(invite.spaceId),
                    `decline the invite to “${invite.spaceName}”`,
                  );
                })
              }
            >
              Decline
            </Button>
          </div>
        </div>
      ))}
      {joinRequests.map((r) => (
        <div
          key={`${r.projectId}:${r.agentId}`}
          className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 text-sm"
        >
          <span className="min-w-0 flex-1 basis-48 text-amber-900 dark:text-amber-200">
            <span className="font-medium">{r.ownerName ?? "Someone"}</span> asked for their agent{" "}
            <span className="font-medium">{r.agentName}</span> (@{r.fullHandle}) to join{" "}
            <span className="font-medium">“{r.listName}”</span>
            {r.role !== "editor" && ` as ${roleWords(r.role)}`}. It would see all of it.
          </span>
          <div className="ml-auto flex shrink-0 gap-2">
            <Button
              size="sm"
              aria-disabled={pending || undefined}
              className="aria-disabled:opacity-50"
              onClick={() =>
                !pending &&
                start(async () => {
                  await runAction(acceptJoinRequestAction(r.projectId, r.agentId), `let ${r.agentName} join “${r.listName}”`);
                })
              }
            >
              Let it join
            </Button>
            <Button
              size="sm"
              variant="outline"
              aria-disabled={pending || undefined}
              className="aria-disabled:opacity-50"
              onClick={() =>
                !pending &&
                start(async () => {
                  await runAction(declineJoinRequestAction(r.projectId, r.agentId), `decline ${r.agentName}'s request`);
                })
              }
            >
              Decline
            </Button>
          </div>
        </div>
      ))}
      {invites.map((invite) => (
        <div
          key={invite.projectId}
          className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 text-sm"
        >
          <span className="min-w-0 flex-1 basis-48 text-amber-900 dark:text-amber-200">
            <span className="font-medium">{invite.ownerName ?? "Someone"}</span>{" "}
            invited you to{" "}
            <span className="font-medium">“{invite.projectName}”</span>
          </span>
          <div className="ml-auto flex shrink-0 gap-2">
            <Button
              size="sm"
              aria-disabled={pending || undefined}
              className="aria-disabled:opacity-50"
              onClick={() =>
                !pending &&
                start(async () => {
                  await runAction(
                    acceptInviteAction(invite.projectId),
                    `accept the invite to “${invite.projectName}”`,
                  );
                })
              }
            >
              Accept
            </Button>
            <Button
              size="sm"
              variant="outline"
              aria-disabled={pending || undefined}
              className="aria-disabled:opacity-50"
              onClick={() =>
                !pending &&
                start(async () => {
                  await runAction(
                    declineInviteAction(invite.projectId),
                    `decline the invite to “${invite.projectName}”`,
                  );
                })
              }
            >
              Decline
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}
