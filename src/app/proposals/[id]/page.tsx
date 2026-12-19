import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentSession } from "@/auth/session";
import { AuthShell, AuthTitle } from "@/components/AuthShell";
import { ProposalAnswer } from "@/components/ProposalAnswer";
import { getDb } from "@/core/db";
import { askerParts, getProposal } from "@/core/proposals";
import { listPath } from "@/lib/links";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Approve a change", robots: { index: false } };

const DAY = 86_400_000;

/** Whole days until it expires, at least one while it waits. */
const daysLeft = (expiresAt: number) => Math.max(1, Math.ceil((expiresAt - Date.now()) / DAY));

/** A repository, or that there's none. */
function Repo({ name, was }: { name: string | null; was?: boolean }) {
  if (name === null) return <span className="text-muted-foreground">None</span>;
  return (
    <a
      href={`https://github.com/${name}`}
      target="_blank"
      rel="noreferrer"
      className={`break-all font-mono text-xs hover:underline ${was ? "text-muted-foreground line-through" : "font-medium"}`}
    >
      {name}
    </a>
  );
}

/**
 * A change an agent proposed (core/proposals.ts), from its notification or
 * the link the agent gave: the list's admin approves or declines it here,
 * signed in, having seen exactly what it changes. Its proposer sees it wait.
 */
export default async function ProposalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getCurrentSession();
  if (!session) redirect(`/login?next=${encodeURIComponent(`/proposals/${id}`)}`);
  const viewerId = session.user.id;
  const p = getProposal(getDb().db, viewerId, id);
  if (!p) notFound();
  // Who asked, marked as notifications mark them.
  const asker = askerParts(p, viewerId).map((part, i) =>
    part.em ? (
      <strong key={i} className="font-medium text-foreground">
        {part.text}
      </strong>
    ) : (
      part.text
    ),
  );

  const list = (
    <Link href={listPath(p.projectId)} className="font-medium text-foreground hover:underline">
      {p.listName}
    </Link>
  );
  const row = (label: string, repo: ReactNode) => (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right">{repo}</dd>
    </div>
  );
  const change = (
    <dl className="space-y-2 rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm">
      {p.status === "approved" ? (
        row("Repository", <Repo name={p.change.repository} />)
      ) : (
        <>
          {row("Current", <Repo name={p.current} was={p.status === "pending"} />)}
          {row("Proposed", <Repo name={p.change.repository} />)}
        </>
      )}
    </dl>
  );

  if (p.status !== "pending") {
    const title = {
      approved: "Approved",
      declined: "Declined",
      expired: "This proposal expired",
      withdrawn: "This proposal was withdrawn",
    }[p.status];
    return (
      <AuthShell>
        <AuthTitle title={title}>
          {asker} asked to {p.change.repository === null ? "clear" : "set"} the repository of {list}.
        </AuthTitle>
        {change}
      </AuthShell>
    );
  }

  const days = daysLeft(p.expiresAt);
  return (
    <AuthShell>
      <AuthTitle title={p.canAnswer ? "Approve this change?" : "Waiting for approval"}>
        {asker} wants to {p.change.repository === null ? "clear" : "change"} the repository of {list}.
      </AuthTitle>
      {change}
      <p className="text-sm text-muted-foreground">
        Agents started on this list&apos;s items work in its repository, with that repository&apos;s secrets.
        {p.canAnswer ? " Approve only a change you asked for." : " Only the list's admin can approve it."}
      </p>
      {p.canAnswer && <ProposalAnswer id={p.id} />}
      <p className="text-center text-xs text-muted-foreground">
        Expires in {days} day{days === 1 ? "" : "s"} if nobody answers it.
      </p>
    </AuthShell>
  );
}
