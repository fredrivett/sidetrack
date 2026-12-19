import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ArrowLeft, CircleCheck, CircleX, Clock, GitBranch, type LucideIcon, Undo2 } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentSession } from "@/auth/session";
import { AuthShell, AuthTitle } from "@/components/AuthShell";
import { ProposalAnswer } from "@/components/ProposalAnswer";
import { buttonVariants } from "@/components/ui/button";
import { getDb } from "@/core/db";
import { askerParts, getProposal } from "@/core/proposals";
import { listPath } from "@/lib/links";
import { cn } from "@/lib/utils";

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
  const clears = p.change.repository === null;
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
  // Back to the board, at the list, once it's answered or for someone who can only wait on it.
  const toList = (
    <Link href={listPath(p.projectId)} className={cn(buttonVariants({ size: "lg" }), "w-full")}>
      <ArrowLeft data-icon="inline-start" aria-hidden="true" />
      Back to board
    </Link>
  );

  if (p.status !== "pending") {
    const { icon, tone, title } = {
      approved: { icon: CircleCheck, tone: "text-emerald-600 dark:text-emerald-400", title: clears ? "Repository cleared" : "Repository changed" },
      declined: { icon: CircleX, tone: "text-muted-foreground", title: "Repository change declined" },
      expired: { icon: Clock, tone: "text-muted-foreground", title: "Repository change expired" },
      withdrawn: { icon: Undo2, tone: "text-muted-foreground", title: "Repository change withdrawn" },
    }[p.status];
    return (
      <AuthShell>
        <StatusIcon icon={icon} className={tone} />
        <AuthTitle title={title}>
          {asker} asked to {clears ? "clear" : "set"} the GitHub repository of {list}.
        </AuthTitle>
        {change}
        {toList}
      </AuthShell>
    );
  }

  const days = daysLeft(p.expiresAt);
  return (
    <AuthShell>
      <StatusIcon icon={GitBranch} className="text-foreground" />
      <AuthTitle
        title={
          p.canAnswer
            ? clears
              ? "Clear the repository?"
              : "Change the repository?"
            : "Repository change waiting for approval"
        }
      >
        {asker} wants to {clears ? "clear" : "change"} the GitHub repository of {list}.
      </AuthTitle>
      {change}
      <p className="text-sm text-muted-foreground">
        Agents started on this list&apos;s items work in its repository, with that repository&apos;s secrets.
        {p.canAnswer ? " Approve only a change you asked for." : " Only the list's admin can approve it."}
      </p>
      {p.canAnswer ? <ProposalAnswer id={p.id} /> : toList}
      <p className="text-center text-xs text-muted-foreground">
        Expires in {days} day{days === 1 ? "" : "s"} if nobody answers it.
      </p>
    </AuthShell>
  );
}

/** What the page is about, or how it ended, above its title. */
function StatusIcon({ icon: Icon, className }: { icon: LucideIcon; className: string }) {
  return (
    <div className="flex justify-center">
      <span className="flex size-11 items-center justify-center rounded-full border border-border bg-muted/40">
        <Icon aria-hidden="true" className={cn("size-5", className)} />
      </span>
    </div>
  );
}
