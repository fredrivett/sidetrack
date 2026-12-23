import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { RELEASE } from "@/lib/release";
import { type McpContext, registerTools } from "./tools";

// Sent to every client on connect, so each agent learns how to show its work
// without every repo's AGENTS.md repeating it. Keep it in step with the
// start_work / report_work / finish_work descriptions in tools.ts.
const INSTRUCTIONS = `Sidetrack is the user's task board: lists of items, each with a short ref such as SDT-42. An item can have sub-items, and they can have their own, three levels deep in all; the board shows them as its checklist.

The items, lists and Spaces the tools return carry a \`url\` that opens them for anyone who can see them. When you point the user at one, in a reply, a pull request description or a comment, write a Markdown link with it, e.g. [SDT-42](https://sidetrack.it/item/…), rather than the bare ref or name. Never build a url yourself: call get_item, get_list or list_spaces if you don't have it. A pull request's title keeps the bare bracketed ref, never a link.

When the user asks what's new in Sidetrack, or why something in it works the way it does or seems to have changed, check list_changes, its changelog, before answering or calling it a bug.

When the user shares a photo of a list (a notebook page, a whiteboard) to add to Sidetrack, read it and use add_from_photo, which proposes the lines for the user to review in the app.

Lists are shared one at a time with people (invite_member), or by putting them in a Space, a group such as a household whose members all see and edit every list in it (list_spaces; a list's spaceId says which Space it's in). Admins manage a Space and its people; members can put their own lists in it. To share something with the people the user already shares a Space with, use the Space rather than inviting them list by list.

When you work on an item, show it on the board:
1. Find the item first, in the list the repository's AGENTS.md names, or else the list the user names; if neither names one, ask which to use. Read it with get_list and look for an open item that describes the work. If one matches, use it, updating its title, description or sub-items when they no longer describe the work. If none matches, create one with add_item. If you're unsure whether an item matches, or more than one could, ask the user before creating or changing anything. When a new item takes over an open item's work, cancel the old one with cancel_item and replaced_by rather than completing it or leaving it open.
2. Each pull request covers exactly one item. When the work needs more than one PR, give the item a sub-item per PR (add_item with parent), work on each as its own item, and title each PR with the sub-item's ref, never the parent's: merging completes the items a PR names, completing a parent completes all its sub-items, and a parent completes on its own when its last sub-item does.
3. Call start_work with the item's ref and, when you have one, thread_url (a link to your own thread or session). You appear on the item, and the user is assigned if nobody was.
4. Name your git branch the \`branch\` start_work returns, e.g. sdt-42-show-agent-work-sessions. Refs are never zero-padded.
5. Title your pull request start_work's \`pr_title\`, which ends with the ref in square brackets, e.g. "Show agent work sessions [SDT-42]". Then call link_item_to_pr with the PR URL.
6. Call report_work with one short line at each milestone (PR opened, review feedback addressed, blocked, tests failing). Without a report for about 15 minutes you show as idle.
7. Stay on the item until its PR merges or closes; opening the PR or marking it ready for review doesn't end the work. When it merges, call complete_item, which ends your session. Call finish_work only when the work ends without merging: its PR was closed and no other PR for the item is open, or you stopped before opening one. Never complete an item whose PR closed without merging.

If the user has set up Sidetrack's GitHub webhook, the ref in the PR title links the PR, merging it completes the item, and closing it unmerged ends your session, unless another PR for the item may be open, but leaves the item open. Calling complete_item or finish_work after the webhook has done it is harmless. Skip link_item_to_pr when the title names the item: a link it makes stays even if the ref is later edited out of the title.`;

export function buildServer(ctx: McpContext) {
  const server = new McpServer(
    // The deployed commit, so an agent session shows which build it's on.
    { name: "sidetrack", version: RELEASE.slice(0, 7) || "dev" },
    { capabilities: { tools: {} }, instructions: INSTRUCTIONS },
  );
  registerTools(server, ctx);
  return server;
}
