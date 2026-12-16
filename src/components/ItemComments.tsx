"use client";

import { MoreHorizontal, Trash2 } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import {
  startTransition,
  useEffect,
  useOptimistic,
  useRef,
  useState,
  useTransition,
} from "react";
import {
  addCommentAction,
  deleteCommentAction,
  listCommentsAction,
  updateCommentAction,
} from "@/app/actions";
import type { CommentView } from "@/core/comments";
import type { AssigneeView } from "@/core/members";
import { COMMENT_MAX } from "@/core/schema";
import type { BoardItem } from "@/core/boardItems";
import { modifierSymbol } from "@/lib/keyboard";
import { formatRelative } from "@/lib/time";
import { Button } from "@/components/ui/button";
import { PendingLabel } from "@/components/ui/pending-label";
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import { EditableText } from "./EditableText";
import { Markdown } from "./Markdown";
import { Reactions } from "./Reactions";
import { runAction } from "./run-action";
import { useListAccess } from "./list-access";
import { MentionTextarea } from "./MentionTextarea";
import { useDraft } from "./use-draft";
import { AvatarStack, assigneeName, assigneeNames } from "./UserAvatar";
import { mentionedPeople } from "@/lib/mentions";

/**
 * The item's comments, oldest first, with a box to add one. Loaded when the
 * dialog shows the item and again whenever the item reloads, which a comment
 * made anywhere causes (it's audited, so open boards refresh). Keyed by the
 * item where it's used, so switching items starts afresh and a save still in
 * flight can't land in another item's list.
 */
export function ItemComments({
  item,
  viewerId,
  people,
}: {
  item: BoardItem;
  viewerId: string;
  /** Everyone on the item's list; a comment can mention those of them who can see the item. */
  people: AssigneeView[];
}) {
  const [comments, setComments] = useState<CommentView[] | null>(null);
  // Who of `people` can see this item, loaded with its comments: someone
  // shown only part of the list isn't offered for an item outside it.
  const [canSee, setCanSee] = useState<string[]>([]);
  // A viewer reads the comments but doesn't write them.
  const canComment = useListAccess(item.projectId) !== "view";
  // Suggested with you last: you rarely mention yourself.
  const mentionable = [
    ...people.filter((p) => p.userId !== viewerId && canSee.includes(p.userId)),
    ...people.filter((p) => p.userId === viewerId),
  ];
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Deleting is optimistic: the comment goes at once and comes back if the
  // delete fails.
  const [shown, hide] = useOptimistic(comments, (cur, id: string) =>
    cur ? cur.filter((c) => c.id !== id) : cur,
  );
  // Who took part here, by commenting or being mentioned, but can no longer
  // see the item: its assignment, or the day it's shown for, moved on.
  const gone = shown
    ? people.filter(
        (p) =>
          p.userId !== viewerId &&
          !canSee.includes(p.userId) &&
          shown.some((c) => c.userId === p.userId || mentionedPeople(c.body, [p]).length > 0),
      )
    : [];
  const [, startLoad] = useTransition();
  // Counts the changes made here. A read that started before one is dropped,
  // so it can't put back what the change undid; the change's own refresh
  // reads again.
  const changes = useRef(0);

  useEffect(() => {
    let stale = false;
    const seen = changes.current;
    startLoad(async () => {
      const loaded = await runAction(
        listCommentsAction(item.id).then(
          ({ comments: rows, mentionable }) => {
            if (stale) return;
            setCanSee(mentionable);
            if (seen === changes.current) setComments(rows);
          },
          // Once the dialog has moved on, a failed load is moot, but a
          // signed-out session's redirect to /login still goes through.
          (error) => {
            unstable_rethrow(error);
            if (!stale) throw error;
          },
        ),
        "load the comments",
      );
      if (!loaded && !stale) setFailed(true);
    });
    return () => {
      stale = true;
    };
  }, [item, attempt]);

  // Before the comments have loaded there's nothing to change: the change's
  // refresh loads them with it.
  function change(update: (cur: CommentView[]) => CommentView[]) {
    changes.current++;
    setComments((cur) => cur && update(cur));
  }

  function remove(id: string) {
    startTransition(async () => {
      hide(id);
      if (await runAction(deleteCommentAction(id), "delete the comment")) {
        change((cur) => cur.filter((c) => c.id !== id));
      }
    });
  }

  return (
    <div className="space-y-3">
      {shown === null ? (
        failed ? (
          <p className="text-sm text-neutral-400">
            Couldn’t load the comments.{" "}
            <button
              type="button"
              onClick={() => {
                setFailed(false);
                setAttempt((a) => a + 1);
              }}
              className="font-medium text-neutral-600 hover:underline dark:text-neutral-300"
            >
              Try again
            </button>
          </p>
        ) : (
          <p className="text-sm text-neutral-400">Loading…</p>
        )
      ) : (
        shown.length > 0 && (
          <ul className="space-y-2">
            {shown.map((c) => (
              <CommentCard
                key={c.id}
                comment={c}
                people={mentionable}
                react={{ viewerId, canReact: canComment }}
                own={
                  c.userId === viewerId
                    ? {
                        // Someone who can no longer comment can still take
                        // back what they wrote, but not change it.
                        onEdited: canComment
                          ? (comment) =>
                              // An edit keeps its reactions.
                              change((cur) =>
                                cur.map((x) => (x.id === comment.id ? { ...comment, reactions: x.reactions } : x)),
                              )
                          : undefined,
                        onDelete: () => remove(c.id),
                      }
                    : undefined
                }
              />
            ))}
          </ul>
        )
      )}
      {gone.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {assigneeNames(gone)} can’t see this item any more, so won’t see new comments.
        </p>
      )}
      {canComment ? (
        <Composer
          itemId={item.id}
          title={item.title}
          people={mentionable}
          onAdded={(comment) => change((cur) => [...cur, comment])}
        />
      ) : (
        <p className="text-xs text-neutral-400">You can view this list, but not comment on it.</p>
      )}
    </div>
  );
}

/**
 * One comment as a card: who wrote it and when, then what it says. `own`
 * gives it a ⋯ menu to delete it, which right-click opens too, and with
 * `onEdited` makes it editable in place, for the viewer's own comments on
 * the item they're looking at. `context` goes between the header and the
 * text, such as the item a comment is on in a feed across items.
 */
export function CommentCard({
  comment: c,
  people,
  own,
  context,
  clamp = false,
  react,
}: {
  comment: CommentView;
  /** Shows its reactions, and with canReact, a button to add one. */
  react?: { viewerId: string; canReact: boolean };
  /** Who can open its item, whose `@username` shows as a mention, and
   * who editing it suggests. */
  people?: AssigneeView[];
  own?: { onEdited?: (comment: CommentView) => void; onDelete: () => void };
  context?: React.ReactNode;
  /** Cut it off after a few lines, so a long comment can't fill a feed. */
  clamp?: boolean;
}) {
  const users = c.author ? [c.author] : [];
  const onEdited = own?.onEdited;
  const agents = c.agentName ? [{ id: c.id, name: c.agentName, app: c.agentApp }] : [];
  // Your own comment's actions, from its ⋯ and from right-click on it.
  const actions = own && (
    <DropdownMenuItem variant="destructive" onClick={own.onDelete}>
      <Trash2 />
      Delete comment
    </DropdownMenuItem>
  );
  const card = (
    <li className="group/comment group/reactable relative rounded-lg bg-neutral-50 px-3 pt-2 pb-2.5 ring-1 ring-neutral-950/5 dark:bg-white/[0.03] dark:ring-white/5">
      <div className="flex h-6 items-center gap-2 text-[13px]">
        {/* The agent ahead of the person it wrote for, as in Activity. */}
        {(users.length > 0 || agents.length > 0) && (
          <AvatarStack users={users} agents={agents} size={20} ringClassName="ring-neutral-50 dark:ring-neutral-900" />
        )}
        <span className="min-w-0 truncate">
          <span className="font-medium text-neutral-900 dark:text-neutral-100">
            {c.author ? assigneeName(c.author) : "Unknown"}
          </span>
          {c.agentName && <span className="text-muted-foreground"> via {c.agentName}</span>}
        </span>
        <span
          className="shrink-0 text-neutral-400"
          title={new Date(c.editedAt ?? c.createdAt).toLocaleString()}
        >
          {formatRelative(c.createdAt)}
          {c.editedAt !== null ? " (edited)" : ""}
        </span>
        {own && (
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="Comment actions"
              // Out of the way until you point at the comment; always there
              // on touch, which can't hover.
              className="ml-auto -mr-1 flex size-6 shrink-0 items-center justify-center rounded-md text-neutral-400 opacity-0 transition group-hover/comment:opacity-100 hover:bg-neutral-200/70 hover:text-neutral-700 focus-visible:opacity-100 data-popup-open:opacity-100 [@media(hover:none)]:opacity-100 dark:hover:bg-neutral-700/60 dark:hover:text-neutral-200"
            >
              <MoreHorizontal className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">{actions}</DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {context}
      <div
        className={`mt-1 break-words text-sm text-neutral-700 dark:text-neutral-200 ${clamp ? "line-clamp-6" : ""}`}
      >
        {onEdited ? (
          // Your own comments edit in place, like the description: click,
          // then ⌘Enter or click away to save.
          <EditableText
            value={c.body}
            onSave={(next) =>
              runAction(updateCommentAction(c.id, next).then(onEdited), "save the comment")
            }
            multiline
            draftKey={`comment:${c.id}`}
            mentions={people}
            required
            maxLength={COMMENT_MAX}
            className="block w-full"
            // Capped, so its @-mention list, which opens above the box, stays
            // in view; a longer comment scrolls inside it.
            inputClassName="max-h-[50dvh] w-full bg-white text-sm dark:bg-neutral-900"
            renderValue={(body) => <Markdown mentions={people}>{body}</Markdown>}
          />
        ) : (
          <Markdown mentions={people}>{c.body}</Markdown>
        )}
      </div>
      {react && c.reactions && (
        <Reactions
          target={{ type: "comment", id: c.id }}
          reactions={c.reactions}
          viewerId={react.viewerId}
          canReact={react.canReact && c.userId !== react.viewerId}
          quiet
          className="mt-1.5"
        />
      )}
    </li>
  );
  if (!own) return card;
  return (
    <ContextMenu>
      <ContextMenuTrigger render={card} />
      <ContextMenuContent>{actions}</ContextMenuContent>
    </ContextMenu>
  );
}

/**
 * The box a new comment is written in, with its send button inside. It holds
 * while the comment saves: the dialog stays open, so the box is where you're
 * looking. Typing `@` suggests people to mention (MentionTextarea).
 */
function Composer({
  itemId,
  title,
  people,
  onAdded,
}: {
  itemId: string;
  title: string;
  people: AssigneeView[];
  onAdded: (comment: CommentView) => void;
}) {
  const draft = useDraft(`item:${itemId}:comment`);
  const [saving, start] = useTransition();
  const empty = !draft.value.trim();

  function submit() {
    if (saving || empty) return;
    start(async () => {
      await runAction(
        addCommentAction(itemId, draft.value).then((comment) => {
          draft.clear();
          onAdded(comment);
        }),
        `comment on “${title}”`,
      );
    });
  }

  return (
    <div
      aria-busy={saving || undefined}
      // One line until it's focused or holds a draft, then room to write
      // and the button to send it.
      className={`group/composer rounded-lg border border-input bg-background transition-[color,box-shadow,opacity] focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 dark:bg-input/30 ${saving ? "opacity-60" : ""}`}
    >
      <MentionTextarea
        people={people}
        draft={draft}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
        aria-disabled={saving || undefined}
        placeholder="Leave a comment…"
        maxLength={COMMENT_MAX}
        aria-label="Add a comment"
        // Collapsed, it's as tall as an Input (--h, inside the box's border)
        // with its one line centred. Expanding grows it downwards only: the
        // top padding stays, so the text doesn't move.
        className={`flex field-sizing-content max-h-60 w-full resize-none bg-transparent px-2.5 pt-[calc((var(--h)-2px-1lh)/2)] pb-0 text-base outline-none transition-colors [--h:--spacing(8)] placeholder:text-muted-foreground focus:min-h-16 touch:[--h:--spacing(10)] md:text-sm ${empty ? "min-h-[calc(var(--h)-2px)]" : "min-h-16"}`}
      />
      <div
        className={`justify-end px-2 pb-2 ${empty && !saving ? "hidden group-focus-within/composer:flex" : "flex"}`}
      >
        <Button
          type="button"
          size="sm"
          onClick={submit}
          // Not `disabled` while saving, which would drop keyboard focus.
          disabled={empty && !saving}
          aria-disabled={saving || undefined}
        >
          <PendingLabel pending={saving} pendingLabel="Commenting">
            Comment
          </PendingLabel>
          <Kbd variant="primary" className="-mr-1">
            {modifierSymbol()}↵
          </Kbd>
        </Button>
      </div>
    </div>
  );
}
