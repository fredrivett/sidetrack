import type { Metadata } from "next";
import { SettingsHeader } from "@/components/SettingsHeader";
import { AgentsPanel } from "@/components/AgentsPanel";
import { isListAdmin, listAccessById } from "@/core/access";
import { listAgents, ownerReach } from "@/core/agents";
import { getDb } from "@/core/db";
import { listProjects } from "@/core/projects";
import { getProfile } from "@/core/users";
import { requireUserId } from "@/auth/session";

export const metadata: Metadata = { title: "Agents" };

export const dynamic = "force-dynamic";

export default async function AgentsPage() {
  const userId = await requireUserId();
  const { db } = getDb();
  const access = listAccessById(db, userId);
  // The lists an agent of theirs can join: those they see whole, saying
  // whether it joins at once (they're the admin) or the admin is asked.
  const lists = listProjects(db, userId)
    .filter((p) => p.status === "active" && ownerReach(db, userId, p.id))
    .map((p) => ({
      id: p.id,
      name: p.name,
      icon: p.icon,
      homepageUrl: p.homepageUrl,
      access: access.get(p.id) ?? "view",
      admin: isListAdmin(db, userId, p),
    }));

  return (
    <>
      <SettingsHeader title="Agents">
        An agent is something Sidetrack can call on, such as an Amp plugin or a
        Claude Agent SDK server. Each has its own API key and sees only the
        lists it joins, never your whole board. It joins your own lists at
        once; on someone else&apos;s, their admin is asked first.
      </SettingsHeader>
      <AgentsPanel
        agents={listAgents(db, userId)}
        lists={lists}
        ownerHandle={getProfile(db, userId)?.displayUsername ?? ""}
      />
    </>
  );
}
