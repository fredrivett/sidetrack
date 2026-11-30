import { expect, it } from "vitest";
import { startWork } from "./agentSessions";
import { toBoardItems } from "./boardItems";
import { addComment } from "./comments";
import { setFollowing } from "./follows";
import { addItem, getItemWithSubItems } from "./items";
import { acceptInvite, inviteMember } from "./members";
import { linkItemToPr } from "./prLinks";
import { createProject } from "./projects";
import { createTestDb, createTestUser } from "./test-helpers";

const AMP = { source: "mcp" as const, agent: { keyId: "key-amp", name: "Amp" } };

it("gives each item its own PR links, comment count, agents and follow, and no other item's", () => {
  const { db } = createTestDb();
  const userId = createTestUser(db, { username: "fred" });
  const { id: projectId } = createProject(db, userId, { name: "Sidetrack" }, "web");
  // Two items, each with a PR, an agent and comments, followed with its sub-item.
  const [first, second] = ["First", "Second"].map((title, n) => {
    const item = addItem(db, userId, { projectId, title, subItems: [`${title}'s step`] }, "web");
    linkItemToPr(db, userId, item.id, `https://github.com/o/r/pull/${n + 1}`, "web");
    startWork(db, userId, item.id, {}, AMP);
    for (let c = 0; c <= n; c++) addComment(db, userId, item.id, "On it", "web");
    setFollowing(db, userId, item.id, true);
    return getItemWithSubItems(db, userId, item.id);
  });
  // A sub-item unfollowed, so the follow it gets from its parent doesn't count.
  setFollowing(db, userId, first[1].id, false);

  // Given in an order of their own, and only some of them.
  const [step, item] = toBoardItems(db, userId, [first[1], first[0]]);
  expect([step.id, item.id]).toEqual([first[1].id, first[0].id]);
  expect(item.prLinks.map((l) => l.prUrl)).toEqual(["https://github.com/o/r/pull/1"]);
  expect(item.agentSessions.map((s) => s.itemId)).toEqual([item.id]);
  expect(item.commentCount).toBe(1);
  expect(item.followed).toBe(true);
  expect(step).toMatchObject({ prLinks: [], agentSessions: [], commentCount: 0, followed: false });

  // The other item's: its own count, and its sub-item followed with it.
  const [other, otherStep] = toBoardItems(db, userId, second);
  expect(other.commentCount).toBe(2);
  expect(other.prLinks.map((l) => l.prUrl)).toEqual(["https://github.com/o/r/pull/2"]);
  expect(otherStep.followed).toBe(true);
  // One someone else adds is followed through its parent, even read without it.
  const alice = createTestUser(db, { username: "alice" });
  inviteMember(db, userId, projectId, "alice", "web");
  acceptInvite(db, alice, projectId, "web");
  const added = addItem(db, alice, { projectId, title: "Alice's step", parentId: second[0].id }, "web");
  expect(toBoardItems(db, userId, [added])[0].followed).toBe(true);
});
