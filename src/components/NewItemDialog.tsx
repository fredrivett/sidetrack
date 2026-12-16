"use client";

import { Check, CheckCircle2, Circle, Copy, IndentIncrease, List, ListPlus, Pencil, Plus, X } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { toast } from "sonner";
import {
  addItemAction,
  createProjectAction,
  discardAttachmentDraftAction,
  discardScreenshotAction,
  uploadAttachmentDraftAction,
  uploadScreenshotAction,
} from "@/app/actions";
import type { AiReadResult } from "@/app/api/ai/reads";
import type { LabelEmoji } from "@/core/labels";
import type { AssigneeView } from "@/core/members";
import type { BoardItem } from "@/core/boardItems";
import { toggleAssignee } from "@/lib/assignees";
import { cn } from "@/lib/utils";
import { formatItemRef } from "@/lib/itemRef";
import type { Repeat } from "@/lib/repeat";
import { type Due, dueLabel, parseDue, sameDue } from "@/lib/time";
import { cutTitle, placeParts, ruleParts, type TitlePart } from "@/lib/titleParts";
import { Button } from "@/components/ui/button";
import { PendingLabel } from "@/components/ui/pending-label";
import { Checkbox } from "@/components/ui/checkbox";
import { ChecklistLine } from "@/components/ChecklistLine";
import { ContextMenuItem, openPickerOnContextMenu } from "@/components/ui/context-menu";
import { MentionTextarea } from "@/components/MentionTextarea";
import { clearDrafts, readDraft, useDraft } from "@/components/use-draft";
import { useStoredState } from "@/components/use-stored-state";
import {
  ResponsiveDialog,
  ResponsiveDialogBackButton,
  ResponsiveDialogBody,
  ResponsiveDialogCloseButton,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogViews,
  pinnedHeader,
} from "@/components/ui/responsive-dialog";
import { useCopy } from "@/components/ui/use-copy";
import { AssigneeOptions } from "./AssigneeOptions";
import { CloseOnOpenItemRef } from "./item-refs";
import { CreatableCombobox } from "./CreatableCombobox";
import { useToday } from "./use-day-start";
import type { RenderItem } from "./GreetingDialog";
import { useItemTrail } from "./use-item-detail-dialog";
import {
  AssigneeChip,
  CHIP,
  DueChip,
  EMPTY_CHIP,
  Field,
  RepeatChip,
  SUGGESTED_CHIP,
} from "./DialogFields";
import { LabelChips, useListLabels } from "./Labels";
import type { ProjectView } from "./Kanban";
import { ProjectIcon } from "./ProjectIcon";
import { runAction } from "./run-action";
import { useItemShortcuts } from "./useItemShortcuts";
import { inMacApp, onShown } from "./native-bridge";
import { aiRead } from "./ai-read";
import { shrinkScreenshot } from "./screenshot-image";
import { DropOverlay, ImageChip, ImageThumbs, imageFiles, imageForm, useImageDrop, useUploading } from "./ItemImages";
import type { AttachmentView } from "@/core/attachments";
import { ATTACHMENT_DRAFT_TTL_MS, MAX_ATTACHMENTS } from "@/lib/attachment";
import { isVagueTitle, type ScreenshotRead } from "@/lib/screenshotRead";
import { shortLabel } from "./RepeatBadge";
import { flushSync } from "react-dom";
import { DraftBox, PastedLines, usePasted } from "./PastedLines";
import type { PastedLine } from "@/lib/pasteLines";
import { PART_TONE, PartButton, readLine, type ShownPart, TitleField, useLineParts } from "./TitleField";
import { LINE_DRAFTS, lineDescriptionKey, type NewLine, NewItemLine } from "./NewItemLine";
import { AvatarStack } from "./UserAvatar";
import { DueBadge } from "./DueBadge";
import { RepeatBadge } from "./RepeatBadge";
import { assigneeName } from "./UserAvatar";

// Wait for a pause in typing before asking Jev about the draft.
const SUGGEST_DELAY_MS = 400;

type Suggestion = AiReadResult<"newItem">;
type ItemHint = NonNullable<Suggestion["parent"]>;

/**
 * The toast confirming an add. The whole toast opens the item: the title's
 * button stretches over it with ::after (Sonner's toast is the positioned
 * box). The ref tag sits above that, so clicking it copies the ref instead.
 */
function AddedToast({
  title,
  itemRef,
  onOpen,
}: {
  title: string;
  itemRef: string;
  onOpen: () => void;
}) {
  const { copied, copy } = useCopy(itemRef);
  const full = `Added “${title}”`;
  const titleRef = useRef<HTMLButtonElement>(null);
  const [text, setText] = useState(full);
  useLayoutEffect(() => {
    const row = titleRef.current?.parentElement;
    if (!row) return;
    const fit = () => setText(fitTwoLines(row, full));
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(row);
    return () => observer.disconnect();
  }, [full]);
  return (
    <span className="flex items-start gap-2">
      <button
        ref={titleRef}
        type="button"
        onClick={onOpen}
        title={text === full ? undefined : title}
        className="min-w-0 line-clamp-2 text-left break-words after:absolute after:inset-0 after:cursor-pointer"
      >
        {text}
      </button>
      <button
        type="button"
        onClick={() => void copy()}
        title="Copy ID"
        className="relative inline-flex shrink-0 items-center gap-1 rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] tracking-wide text-soft-foreground transition hover:bg-neutral-200 dark:hover:bg-neutral-700"
      >
        {copied ? (
          <Check className="size-3 opacity-70" />
        ) : (
          <Copy className="size-3 opacity-70" />
        )}
        {copied ? "Copied" : itemRef}
      </button>
    </span>
  );
}

/**
 * The toast's text as it fits two lines of the row beside the ref tag: whole
 * when it fits, else shortened in the middle, keeping the title's last words
 * (up to about 18 characters), since titles often differ at either end.
 * Measures a hidden copy of the title's button, so the font and wrapping
 * match. Its line clamp stays as a fallback.
 */
function fitTwoLines(row: HTMLElement, full: string): string {
  const [title, tag] = row.children as unknown as [HTMLElement, HTMLElement];
  const probe = title.cloneNode() as HTMLElement;
  probe.classList.remove("line-clamp-2");
  const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
  probe.style.cssText = `position:absolute;visibility:hidden;width:${row.clientWidth - tag.offsetWidth - gap}px`;
  title.after(probe);
  const max = 2 * parseFloat(getComputedStyle(probe).lineHeight) + 1;
  const fits = (s: string) => {
    probe.textContent = s;
    return probe.scrollHeight <= max;
  };
  try {
    if (fits(full)) return full;
    const words = full.split(" ");
    let start = words.length - 1;
    while (start > 2 && words.slice(start - 1).join(" ").length <= 18) start--;
    let head = words.slice(0, start).join(" ");
    let tail = words.slice(start).join(" ");
    // Cut only between characters, so an emoji is never split in two.
    const ends = [...new Intl.Segmenter().segment(full)].map(
      (s) => s.index + s.segment.length,
    );
    // One long word, like a pasted URL, keeps just its end.
    if (tail.length > 18) {
      const at = ends.findLast((e) => e <= full.length - 14) ?? 0;
      head = full.slice(0, at);
      tail = full.slice(at);
    }
    const space = full.length === head.length + tail.length ? "" : " ";
    const cut = (n: number) => `${head.slice(0, n).trimEnd()}…${space}${tail}`;
    const cuts = [0, ...ends.filter((e) => e <= head.length)];
    let lo = 0;
    let hi = cuts.length - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (fits(cut(cuts[mid]))) lo = mid;
      else hi = mid - 1;
    }
    let end = cuts[lo];
    // End on a whole word, unless that loses more than a short one.
    const wordEnd = head.lastIndexOf(" ", end);
    if (head[end] !== " " && wordEnd > 0 && end - wordEnd <= 10) end = wordEnd;
    return cut(end);
  } finally {
    probe.remove();
  }
}

const NO_SUB_ITEMS: NewLine[] = [];
const NO_IMAGES: AttachmentView[] = [];
const newLineId = () => Math.random().toString(36).slice(2, 10);
/** A checklist line as read (readLine), ready to add with the item; `done`
 * when it was ticked off in a pasted list's box. */
function newLine(read: { saved: string; assigneeIds: string[]; labels: string[] }, done = false): NewLine {
  const next: NewLine = { id: newLineId(), title: read.saved, done };
  if (read.assigneeIds.length) next.assigneeIds = read.assigneeIds;
  if (read.labels.length) next.labels = read.labels;
  return next;
}
// Drafts saved before lines had fields hold just their titles, or no id.
const asLine = (s: NewLine | string | Omit<NewLine, "id">, i: number): NewLine =>
  typeof s === "string"
    ? { id: `old${i}`, title: s, done: false }
    : { ...s, id: "id" in s && s.id ? s.id : `old${i}` };

/**
 * What's been picked in New item. The fields Jev can fill in are undefined
 * until someone picks one, clearing it included: until then a suggestion or
 * the default stands in, and once picked, nothing replaces it.
 */
type Picked = {
  projectId: string;
  parent: { projectId: string; item: ItemHint } | null;
  labels?: string[];
  labelEmoji: Record<string, LabelEmoji>;
  assigneeIds?: string[];
  due?: Due | null;
  repeat?: Repeat | null;
  /** Ticked off as it's made, to add it done. */
  done?: boolean;
  /** Jev's suggestions cleared, for this item. */
  noSuggestions?: boolean;
  /** Title parts (by partKey) kept in the title, and ones that set nothing. */
  titleKept?: string[];
  titleDropped?: string[];
  /** The open item Jev said it repeats, ignored for this item. */
  duplicateIgnored?: string;
};
/** A setter for each field of Picked, taking a value or an update. */
function pickers(setPicked: (update: (cur: Picked) => Picked) => void) {
  const field =
    <K extends keyof Picked>(name: K) =>
    (next: Picked[K] | ((current: Picked[K]) => Picked[K])) =>
      setPicked((cur) => ({
        ...cur,
        [name]: typeof next === "function" ? (next as (c: Picked[K]) => Picked[K])(cur[name]) : next,
      }));
  return {
    projectId: field("projectId"),
    parent: field("parent"),
    labels: field("labels"),
    labelEmoji: field("labelEmoji"),
    assigneeIds: field("assigneeIds"),
    repeat: field("repeat"),
  };
}

const NOTHING_PICKED: Picked = {
  projectId: "",
  parent: null,
  labelEmoji: {},
};
const NO_IDS: string[] = [];
const NO_PARTS: TitlePart[] = [];
/** Which part a choice about it is for, through later readings of the title. */
const partKey = (p: TitlePart) => `${p.field}:${p.text.toLowerCase()}`;
const sameRepeat = (a: Repeat | null, b: Repeat) =>
  a !== null &&
  a.every === b.every &&
  a.unit === b.unit &&
  (a.on ?? null) === (b.on ?? null) &&
  (a.day ?? null) === (b.day ?? null);
const NO_PEOPLE: AssigneeView[] = [];

/** On the board, the items it opens show there, the one it repeats in this dialog. */
type OnBoard = {
  /** Opens an added item, from its toast. */
  onOpenItem: (item: BoardItem) => void;
  /** An item on the board, by id: the one Jev says it repeats, to show. */
  findItem: (id: string) => BoardItem | undefined;
  /** An item's details, as a view of this dialog. */
  renderItem: RenderItem;
  /**
   * Whether an added item, with this many new sub-items, shows on the board
   * under the viewer's filters, for its toast.
   */
  shownOnBoard: (item: BoardItem, subItems: number) => boolean;
  openItem?: never;
};

/**
 * On its own, with no board behind it (/quick-add): the items it opens, the
 * added one from its toast and the one Jev says it repeats, open elsewhere.
 */
type OnItsOwn = {
  openItem: (id: string) => void;
  onOpenItem?: never;
  findItem?: never;
  renderItem?: never;
  shownOnBoard?: never;
};

export function NewItemDialog({
  open,
  onOpenChange,
  onOpenItem,
  findItem,
  renderItem,
  openItem,
  projects,
  assigneesByProject,
  viewerId,
  initialProjectId,
  dueToday = false,
  shownOnBoard,
  screenshots = false,
  focusWhenShown = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projects: ProjectView[];
  assigneesByProject: Record<string, AssigneeView[]>;
  viewerId: string;
  initialProjectId: string | null;
  /** Opens due today, as from the Brief's "+", and keeps today for each next item. */
  dueToday?: boolean;
  /**
   * A screenshot can be pasted or dropped in, kept with the item and read by
   * Jev's suggestions. Only Quick add, for now.
   */
  screenshots?: boolean;
  /**
   * Puts the caret back in the title each time the Mac app shows the page
   * (`onShown`): Quick add's panel, loaded while hidden, where WebKit
   * doesn't keep the focus it was given then.
   */
  focusWhenShown?: boolean;
} & (OnBoard | OnItsOwn)) {
  // What's picked is part of the draft too, kept until it's added or the
  // dialog's cancelled. A field left unset uses the dialog's own default.
  const [picked, setPicked] = useStoredState("draft:new-item:picked", NOTHING_PICKED);
  const pick = useMemo(() => pickers(setPicked), [setPicked]);
  // The list the dialog was opened from, for when none is picked.
  const [openedFrom, setOpenedFrom] = useState(initialProjectId ?? "");
  // The list the user chose, or the one the dialog was opened from; "" until
  // then, while Jev's suggestion (if any) stands in.
  // With only one list to add to, it's that one, as if opened from it; the
  // List chip still makes another.
  const startList = openedFrom || (projects.length === 1 ? projects[0].id : "");
  const pickedProjectId = picked.projectId || startList;
  const setPickedProjectId = pick.projectId;
  // A parent the user accepted from a suggestion, with the list it's in.
  const parent = picked.parent;
  const setParent = pick.parent;
  // Jev's latest suggestion, with the list and adds it was asked for and
  // the draft it was asked about. It's shown while more is typed, until the
  // next answer replaces it, so the fields it fills don't blink empty at
  // each key; another list or another item starts afresh. Only an answer
  // for the draft as it is now is added with it (`fresh`).
  const [suggested, setSuggested] = useState<{
    for: string;
    draft: string;
    value: Suggestion;
  } | null>(null);
  // What's typed is kept until it's added or the dialog's cancelled, so a
  // reload (a deploy's, say) or the app closing in the background loses none.
  const { value: title, set: setTitle } = useDraft("new-item:title");
  const descriptionDraft = useDraft("new-item:description");
  const { value: description, set: setDescription } = descriptionDraft;
  const setLabels = pick.labels;
  // The emoji for labels new to the list, held until the item creates them.
  const labelEmoji = picked.labelEmoji;
  const setLabelEmoji = pick.labelEmoji;
  const setAssigneeIds = pick.assigneeIds;
  const setRepeat = pick.repeat;
  const [assignOpen, setAssignOpen] = useState(false);
  const [dueOpen, setDueOpen] = useState(false);
  // Worked out as it's used, so a dialog left open past the day's turnover
  // gives the next item the new day, not the one it opened on.
  const today = useToday();
  const initialDue: Due | null = dueToday && today ? { dueFrom: null, dueDate: today } : null;
  const setDue = (next: Due | null) => setPicked((cur) => ({ ...cur, due: next }));
  // The steps added so far, kept as drafts are (signing out drops them).
  const [storedSubItems, setStoredSubItems] = useStoredState<(NewLine | string)[]>(
    "draft:new-item:sub-items",
    NO_SUB_ITEMS,
  );
  const subItems = storedSubItems.map(asLine);
  const setSubItems = (update: (cur: NewLine[]) => NewLine[]) =>
    setStoredSubItems((cur) => update(cur.map(asLine)));
  // A pasted list, waiting in its box for Add or Cancel (PastedLines).
  const pasted = usePasted("draft:new-item:pasted");
  // The line being typed, ticked off first to add it done.
  const [subDone, setSubDone] = useStoredState("draft:new-item:step-done", false);
  const clearSubItems = () => {
    setStoredSubItems(NO_SUB_ITEMS);
    pasted.clear();
    setSubDone(false);
    clearDrafts(LINE_DRAFTS);
  };
  // The line opened to set its fields, if any, sliding in over the form.
  const [lineView, setLineView] = useState<{ id: string | null; direction: "forward" | "back" }>({
    id: null,
    direction: "forward",
  });
  const openLine = subItems.find((l) => l.id === lineView.id);
  const updateLine = (id: string, patch: Partial<NewLine>) =>
    setSubItems((cur) => cur.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  const { value: subDraft, set: setSubDraft } = useDraft("new-item:sub-draft");
  // How many were added, so the same draft is asked about again.
  const [added, setAdded] = useState(0);
  // Whether anything was added in this session: Add & create more keeps the dialog
  // open so you can enter a run of items, so Cancel becomes Done.
  const [addedAny, setAddedAny] = useState(false);
  // What's picked when nothing has been entered: none when it opens, then,
  // after Add & create more, the list and labels it keeps for the next item.
  // Kept with the draft, so a reload mid-run doesn't count them as entered.
  const [unpicked, setUnpicked] = useStoredState("draft:new-item:unpicked", NOTHING_PICKED);
  // Asking before closing would lose what's entered: open, or just answered
  // with Keep editing, for the slide back to the view it was asked from.
  const [discard, setDiscard] = useState<"asking" | { backTo: string } | null>(null);
  const [pending, start] = useTransition();
  // Which button the add in flight came from, for its "Adding…".
  const [addingAnother, setAddingAnother] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!focusWhenShown || !inMacApp()) return;
    return onShown(() => titleRef.current?.focus());
  }, [focusWhenShown]);
  // A screenshot pasted or dropped in: uploaded at once, as a draft only they
  // can see, so what's kept with the draft through a reload is just its id.
  // `preview` stands in for it, dimmed, while it uploads. With `screenshots`
  // off, the draft's (from Quick add, in the same browser) is left alone.
  const [storedShot, setScreenshot] = useStoredState<string | null>("draft:new-item:screenshot", null);
  const screenshot = screenshots ? storedShot : null;
  const [preview, setPreview] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [attaching, startAttach] = useTransition();
  // The screenshot now, for an upload that finishes later; and the one the
  // last add took, which is the item's, not the draft's to throw away.
  const shotNow = useRef(screenshot);
  useEffect(() => {
    shotNow.current = screenshot;
  });
  const addedShot = useRef<string | null>(null);
  // Bumped by each paste or drop, so only the latest one's upload is kept.
  const attachGen = useRef(0);
  // The one an add in flight carries: not the draft's to throw away either.
  const addingShot = useRef<string | null>(null);
  // Images dropped, pasted or picked: each uploaded at once as a draft only
  // they can see, kept with the draft through a reload, and given to the
  // item when it's added. Ones on their way up show dimmed (provisional).
  // In Quick add, a dropped or pasted image is its screenshot instead; the
  // Image chip still attaches more.
  const [storedImages, setImageDrafts] = useStoredState("draft:new-item:images", NO_IMAGES);
  // One past its week is gone from the server (addAttachmentDraft): left off,
  // so the item can still be added.
  // Checked as of when the dialog mounted, which is good enough: an image
  // older than that still fails the add with its toast, and can be removed.
  const [mountedAt] = useState(() => Date.now());
  const imageDrafts = storedImages.filter((i) => i.createdAt >= mountedAt - ATTACHMENT_DRAFT_TTL_MS);
  const { uploading, begin: beginUpload, done: doneUpload, clear: clearUploading } = useUploading();
  // The images an add in flight, or done, carries: the item's, not the draft's to throw away.
  const keptImages = useRef(new Set<string>());
  // What Claude read off the screenshot, once per screenshot.
  const [read, setRead] = useState<{ id: string; value: ScreenshotRead | null } | null>(null);
  useEffect(() => {
    if (!open || !screenshot) return;
    const stale = new AbortController();
    // Advisory, like the other suggestions: one that fails is left out.
    aiRead("screenshot", { screenshotId: screenshot }, stale.signal).then(
      (value) => !stale.signal.aborted && setRead({ id: screenshot, value }),
      () => {},
    );
    return () => stale.abort();
  }, [open, screenshot]);
  // An item opened from here, such as the one it looks like it repeats,
  // slides in with a way back to the form, as the Brief's lists do; none
  // for the form.
  const trail = useItemTrail((id) => findItem?.(id) !== undefined);
  const shownItem = trail.id ? findItem?.(trail.id) : undefined;
  const subRef = useRef<HTMLInputElement>(null);
  // Each new step lands above the step input and pushes it down, out of view
  // once the dialog hits its max height, so scroll it back while typing.
  useLayoutEffect(() => {
    if (subRef.current === document.activeElement) {
      subRef.current?.scrollIntoView({ block: "nearest" });
    }
  }, [subItems.length]);
  // From the line's ✕ or its right-click menu.
  function removeLine(id: string) {
    setSubItems((cur) => cur.filter((l) => l.id !== id));
    clearDrafts(lineDescriptionKey(id));
    // The line unmounts, so keep focus in the checklist.
    subRef.current?.focus();
  }
  // Bumped each time the dialog opens or closes, so an add that finishes after the dialog
  // was closed (and maybe reopened) can't write into the new session's form.
  const session = useRef(0);
  useEffect(() => {
    if (open) session.current += 1;
  }, [open]);

  // Reset and seed the form every time the dialog opens — the project comes
  // from the caller (the centred column for ⌘N, or the chosen column's menu).
  // Adjusting state during render off a previous-value tracker is React's
  // recommended alternative to a reset-in-effect.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    // What's typed and picked was cleared when it last closed (close()),
    // so anything still there is a draft to carry on with.
    if (open) {
      setOpenedFrom(initialProjectId ?? "");
      setSuggested(null);
      setAssignOpen(false);
      setDueOpen(false);
      setAddedAny(false);
      setDiscard(null);
      setLineView({ id: null, direction: "forward" });
      trail.reset(null);
    }
  }

  const draft = { title: title.trim(), description: description.trim() };
  // An accepted parent holds its list for this item only, so the next item
  // in a run gets a fresh suggestion.
  const fixedProjectId = pickedProjectId || parent?.projectId || "";
  // `added` too: an add changes the list, so the same draft is asked again
  // (it may now be a duplicate of the item just added).
  const scope = JSON.stringify([fixedProjectId, added]);
  const context = JSON.stringify([draft, scope]);
  const suggestion =
    draft.title && suggested?.for === scope ? suggested.value : null;
  const fresh = Boolean(suggestion) && suggested?.draft === context;
  // What Jev fills in, until they clear its suggestions for this item.
  const prefill = picked.noSuggestions ? null : suggestion;
  // A suggested list counts only if it's one they can add to here.
  const suggestedList = projects.some((p) => p.id === prefill?.projectId)
    ? prefill?.projectId
    : null;
  // The parts of the title that set a field: Claude's, from its latest
  // answer, then the rules' (below, once the list's people are known). A
  // list named in the title beats the one it opened from, not one picked.
  const kept = picked.titleKept ?? NO_IDS;
  const dropped = picked.titleDropped ?? NO_IDS;
  const aiParts = (suggestion?.titleParts ?? NO_PARTS).filter((p) => !dropped.includes(partKey(p)));
  const listPart = placeParts(title, aiParts).find((p) => p.field === "list");
  const listPartId =
    listPart?.field === "list" && projects.some((pr) => pr.id === listPart.projectId)
      ? listPart.projectId
      : "";
  const projectId = picked.projectId || listPartId || fixedProjectId || suggestedList || "";
  const listFromTitle = !picked.projectId && Boolean(listPartId);
  const listSuggested = !fixedProjectId && !listPartId && Boolean(projectId);
  const project = projects.find((p) => p.id === projectId);
  // An item with its own checklist stays at the top level here, so it never
  // goes past three levels: neither offer a parent nor keep one while it has steps.
  const hasChecklist = subItems.length > 0 || pasted.lines.length > 0 || Boolean(subDraft.trim());
  const chosenParent =
    !hasChecklist && parent?.projectId === projectId ? parent.item : null;
  // Hints about items on a list they can't add to are no use here.
  // Warnings about the draft are only for the draft they were made for.
  const hints = projectId && fresh ? suggestion : null;
  const duplicate =
    hints?.duplicate && hints.duplicate.id !== picked.duplicateIgnored ? hints.duplicate : null;
  const parentHint =
    !hasChecklist && !chosenParent && hints?.parent?.id !== hints?.duplicate?.id
      ? (hints?.parent ?? null)
      : null;
  // Each field is what was picked, else what the title says, else the
  // dialog's default, else Jev's suggestion, shown as one (`…Suggested`)
  // until it's picked. A suggestion about the list's labels or people is
  // only for the list it was asked about.
  const forThisList = prefill?.projectId === projectId ? prefill : null;
  const listLabels = useListLabels(projectId);
  // Only those who can edit the list can be assigned, so switching lists
  // drops anyone who can't edit the new one (and brings them back on return).
  const listAssignees = assigneesByProject[projectId] ?? NO_PEOPLE;
  const editors = listAssignees.filter((a) => a.canEdit);

  // The title's parts as the dialog shows them. One that disagrees with a
  // field already picked loses, and stays in the title so it's noticed. The
  // date a dialog opens with (a Brief's "+" opens on today) isn't a pick: a
  // date in the title beats it, as a list named there beats the one it
  // opened from.
  const placed = placeParts(title, [
    ...ruleParts(title, {
      people: editors.map((a) => ({ userId: a.userId, handle: a.displayUsername ?? a.username })),
      labels: listLabels.map((l) => l.name),
    }).filter((p) => !dropped.includes(partKey(p))),
    ...aiParts,
  ]);
  const shownParts: ShownPart[] = placed.flatMap((p): ShownPart[] => {
    let value = "";
    let clash = false;
    if (p.field === "due") {
      value = today ? dueLabel(p.due.dueDate, today, p.due.dueFrom) : p.due.dueDate;
      clash = picked.due !== undefined && !sameDue(picked.due, p.due);
    } else if (p.field === "repeat") {
      value = shortLabel(p.repeat);
      clash = picked.repeat !== undefined && !sameRepeat(picked.repeat, p.repeat);
    } else if (p.field === "who") {
      const person = editors.find((a) => a.userId === p.userId);
      if (!person) return [];
      value = assigneeName(person);
      clash = picked.assigneeIds !== undefined && !picked.assigneeIds.includes(p.userId);
    } else if (p.field === "label") {
      // Claude names labels of the list it was asked about, which may not be
      // this one; only a #label typed in the title makes a new one.
      if (!p.text.startsWith("#") && !listLabels.some((l) => l.name === p.label)) return [];
      value = p.label;
    } else if (p.field === "list") {
      const list = projects.find((pr) => pr.id === p.projectId);
      if (!list) return [];
      value = list.name;
      clash = Boolean(picked.projectId) && picked.projectId !== p.projectId;
    }
    const isKept = kept.includes(partKey(p));
    const shown = clash ? "clash" : p.remove && !isKept ? "out" : "stays";
    return [{ ...p, kept: isKept, value, shown }];
  });
  const agreeing = shownParts.filter((p) => p.shown !== "clash");
  const titleDue = agreeing.flatMap((p) => (p.field === "due" ? [p.due] : []))[0] ?? null;
  const titleRepeat = agreeing.flatMap((p) => (p.field === "repeat" ? [p.repeat] : []))[0] ?? null;
  const titleWho = [...new Set(agreeing.flatMap((p) => (p.field === "who" ? [p.userId] : [])))];
  const titleLabels = agreeing.flatMap((p) => (p.field === "label" ? [p.label] : []));
  // The title it adds as: without the parts taken out, and what joined them.
  const { saved, struck } = cutTitle(title, shownParts.filter((p) => p.shown === "out"));

  const suggestedDue = prefill?.due && today ? parseDue(prefill.due, today) : null;
  const dueFromTitle = picked.due === undefined && Boolean(titleDue);
  const dueSuggested = picked.due === undefined && !initialDue && !titleDue && Boolean(suggestedDue);
  const due = picked.due !== undefined ? picked.due : (titleDue ?? initialDue ?? suggestedDue);
  const repeatFromTitle = picked.repeat === undefined && Boolean(titleRepeat);
  const repeatSuggested = picked.repeat === undefined && !titleRepeat && Boolean(prefill?.repeat);
  const repeat =
    picked.repeat !== undefined ? picked.repeat : (titleRepeat ?? prefill?.repeat ?? null);
  const suggestedLabel = listLabels.find((l) => l.name === forThisList?.label)?.name;
  const labelsSuggested = picked.labels === undefined && Boolean(suggestedLabel);
  const baseLabels = picked.labels ?? (suggestedLabel ? [suggestedLabel] : NO_IDS);
  // A label in the title adds to the others; taking its chip off drops it.
  const labels = titleLabels.length ? [...new Set([...baseLabels, ...titleLabels])] : baseLabels;
  const canAssignSelf = editors.some((a) => a.userId === viewerId);
  // It's theirs to do unless they say not: on a list only they can edit, or
  // added from the Brief's "+", for their own today.
  const onlyMe = editors.length === 1 && editors[0].userId === viewerId;
  const mine = onlyMe || (dueToday && canAssignSelf);
  const suggestedAssignee = editors.find((a) => a.userId === forThisList?.assigneeId);
  const whoFromTitle = picked.assigneeIds === undefined && titleWho.length > 0;
  const assigneesSuggested =
    picked.assigneeIds === undefined && !mine && !whoFromTitle && Boolean(suggestedAssignee);
  const assigneeIds =
    picked.assigneeIds ??
    (whoFromTitle
      ? titleWho
      : mine
        ? [viewerId]
        : suggestedAssignee
          ? [suggestedAssignee.userId]
          : NO_IDS);
  const assigned = editors.filter((a) => assigneeIds.includes(a.userId));
  const anySuggested =
    listSuggested || dueSuggested || repeatSuggested || labelsSuggested || assigneesSuggested;
  // Whether closing now would lose anything entered: text, a sub-item, a
  // screenshot, or a field picked away from what it opened with. A pick set
  // back as it was doesn't count, nor do choices about the title's parts or Jev's
  // suggestions, which go with the title.
  const asOpened = (p: Picked) => {
    const d = p.due === undefined ? initialDue : p.due;
    return JSON.stringify([
      p.projectId || startList,
      p.parent?.item.id ?? null,
      [...(p.labels ?? NO_IDS)].sort(),
      [...(p.assigneeIds ?? (mine ? [viewerId] : NO_IDS))].sort(),
      d && [d.dueFrom ?? null, d.dueDate],
      p.repeat ?? null,
      Boolean(p.done),
    ]);
  };
  const unsaved =
    Boolean(title.trim() || description.trim() || subDraft.trim() || screenshot || preview) ||
    subItems.length > 0 ||
    pasted.lines.length > 0 ||
    imageDrafts.length > 0 ||
    uploading.length > 0 ||
    asOpened(picked) !== asOpened(unpicked);
  // A list Jev suggested for what was typed before waits for the answer
  // about what's typed now: it decides where the item goes.
  const canAdd =
    Boolean(title.trim()) &&
    Boolean(projectId) &&
    !pending &&
    !attaching &&
    uploading.length === 0 &&
    !(listSuggested && !fresh);
  // What Jev read off the screenshot: offered, and only used when picked.
  // Anything typed wins: a description is offered only while there's none.
  const shotRead = screenshot && read?.id === screenshot ? read.value : null;
  // A title only for one that says little, such as "fix this".
  const shotTitle =
    shotRead?.title && isVagueTitle(title) && shotRead.title.toLowerCase() !== title.trim().toLowerCase()
      ? shotRead.title
      : null;
  const shotDescription = shotRead?.description && !description.trim() ? shotRead.description : null;
  // Keeping a part's words in the title, and stopping it setting its field.
  function keepPart(part: ShownPart) {
    const k = partKey(part);
    setPicked((cur) => {
      const ks = cur.titleKept ?? [];
      return { ...cur, titleKept: ks.includes(k) ? ks.filter((x) => x !== k) : [...ks, k] };
    });
  }
  function dropPart(part: ShownPart) {
    setPicked((cur) => ({ ...cur, titleDropped: [...(cur.titleDropped ?? []), partKey(part)] }));
  }
  // A, I, D and X as in the item dialog, A and I once a list is chosen.
  // They're ignored while typing in a field.
  const openPicker = useCallback(() => setAssignOpen(true), []);
  const toggleMe = () => setAssigneeIds(toggleAssignee(assigneeIds, viewerId));
  const done = Boolean(picked.done);
  const toggleDone = () => setPicked((cur) => ({ ...cur, done: !cur.done || undefined }));
  useItemShortcuts({
    active: open && !pending && !dueOpen && !shownItem && !openLine && discard !== "asking",
    onOpenPicker: projectId ? openPicker : () => {},
    onAssignToMe: projectId && canAssignSelf ? toggleMe : undefined,
    onDue: () => setDueOpen(true),
    // X, as in the item dialog.
    onToggleDone: toggleDone,
  });

  // Create a list from the List field. Nobody chose its icon, so it gets
  // Jev's, as New list would give it.
  function createList(name: string) {
    start(async () => {
      await runAction(
        createProjectAction({ name, iconChosen: false }).then((created) =>
          setPickedProjectId(created.id),
        ),
        "create the list",
      );
    });
  }

  useEffect(() => {
    if (!open || !draft.title) return;
    // Newer typing gives up on the answer for this draft, and stops Jev's work on it.
    const stale = new AbortController();
    const timer = setTimeout(() => {
      // A suggestion that fails is just left out.
      aiRead(
        "newItem",
        { projectId: fixedProjectId || null, ...draft, today: today ?? null },
        stale.signal,
      ).then(
        (value) => {
          if (!stale.signal.aborted) setSuggested({ for: scope, draft: context, value });
        },
        // An answer that can't be had leaves nothing to stand in for it.
        () => {
          if (!stale.signal.aborted) setSuggested(null);
        },
      );
    }, SUGGEST_DELAY_MS);
    return () => {
      stale.abort();
      clearTimeout(timer);
    };
    // `context` covers the draft, the fixed list and the adds so far.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, context]);

  // "@amy" in a line assigns her, "#errands" labels it, as in the item's
  // own checklist.
  const line = useLineParts(
    subDraft,
    editors,
    listLabels.map((l) => l.name),
  );
  function addSubItem() {
    // Lines held while the item saves: the add clears the checklist after.
    if (pending || !subDraft.trim()) return;
    setSubItems((cur) => [...cur, newLine(line, subDone)]);
    setSubDraft("");
    setSubDone(false);
    line.reset();
  }
  // A pasted list: a line for each of its lines, as if typed in turn.
  function paste(lines: PastedLine[]) {
    if (pending) return;
    pasted.add(lines);
    setSubDraft("");
    line.reset();
  }
  const pastedLines = () =>
    pasted.lines.map(({ text, done }) => newLine(readLine(text, editors, listLabels.map((l) => l.name)), done));
  // The input comes back once the paste is added or dropped, focused for
  // the next line: at once, before the dialog takes back the focus its
  // Add button had.
  function closePasted() {
    flushSync(() => pasted.clear());
    subRef.current?.focus();
  }
  function addPasted() {
    if (pending) return;
    setSubItems((cur) => [...cur, ...pastedLines()]);
    closePasted();
  }

  /**
   * Adds the item, then closes the dialog, or with `another` keeps it open
   * for the next one. Enter and ⌘Enter add and close, as the main button.
   */
  function add(another: boolean) {
    // What's typed, and the title it adds as.
    const raw = title.trim();
    const t = saved;
    if (!canAdd) return;
    const d = description.trim() || null;
    // A suggestion for what was typed before is shown, but not added.
    const ls =
      labelsSuggested && !fresh ? labels.filter((l) => l !== suggestedLabel || titleLabels.includes(l)) : labels;
    const emoji = labelEmoji;
    const was = picked;
    const ids = assigneesSuggested && !fresh ? [] : assigned.map((a) => a.userId);
    const du = dueSuggested && !fresh ? null : due;
    const r = repeatSuggested && !fresh ? null : repeat;
    const p = chosenParent?.id ?? null;
    // A sub-item still in its input counts, so it isn't lost to the click.
    const typed: NewLine[] = subDraft.trim()
      ? [{ id: "", title: line.saved, done: subDone, assigneeIds: line.assigneeIds, labels: line.labels }]
      : [];
    // So does a pasted list not yet added.
    const subs = [...subItems, ...pastedLines(), ...typed]
      .filter((s) => s.title.trim())
      .map((s) => ({
        title: s.title.trim(),
        completed: s.done,
        description: (s.id && readDraft(lineDescriptionKey(s.id)).trim()) || null,
        dueDate: s.due?.dueDate ?? null,
        dueFrom: s.due?.dueFrom ?? null,
        repeat: s.repeat ?? null,
        // Only who can edit the list it goes on: one picked on another list drops off.
        assigneeIds: (s.assigneeIds ?? []).filter((id) => editors.some((a) => a.userId === id)),
        labels: s.labels ?? [],
      }));
    const startedIn = session.current;
    const shot = screenshot;
    addingShot.current = shot;
    const images = imageDrafts.map((i) => i.id);
    for (const id of images) keptImages.current.add(id);
    const prefix = projects.find((pr) => pr.id === projectId)?.refPrefix;
    setAddingAnother(another);
    start(async () => {
      const added = await runAction(
        addItemAction({
          projectId,
          title: t,
          description: d,
          labels: ls,
          labelEmoji: emoji,
          parentId: p,
          assigneeIds: ids,
          dueDate: du?.dueDate ?? null,
          dueFrom: du?.dueFrom ?? null,
          repeat: r,
          completed: was.done,
          subItems: subs,
          screenshotId: shot,
          attachmentIds: images,
        }).then((item) => {
          // With no board behind it, there are no filters to hide it.
          const shown = shownOnBoard ? shownOnBoard(item, subs.length) : true;
          // Confirms each add in a run, even one that lands after the dialog
          // closed, and says when the viewer's filters keep it off the board.
          toast.success(
            <AddedToast
              title={t}
              itemRef={formatItemRef(prefix ?? "", item.number)}
              onOpen={() => {
                toast.dismiss(item.id);
                if (openItem) openItem(item.id);
                else onOpenItem?.(item);
              }}
            />,
            {
              id: item.id,
              description: shown ? undefined : "Hidden by your filters",
              // A title can wrap to two lines: the tick and ref tag keep to its
              // first (important: Sonner centres them in CSS loaded after ours).
              classNames: { toast: "items-start!", icon: "mt-0.5" },
            },
          );
        }),
        `add “${t}”`,
      );
      if (addingShot.current === shot) addingShot.current = null;
      // A failed add keeps the form as it was, to try again.
      if (!added) {
        for (const id of images) keptImages.current.delete(id);
        // Closed meanwhile, so close() left them for this add: nobody's now.
        if (session.current !== startedIn) for (const id of images) discardImage(id);
        return;
      }
      // They're the item's now, even if the dialog was closed meanwhile.
      setImageDrafts((cur) => cur.filter((i) => !images.includes(i.id)));
      // It's the item's now, even if the dialog was closed meanwhile.
      if (shot) addedShot.current = shot;
      if (session.current !== startedIn) return;
      if (!another) {
        close();
        return;
      }
      // Stay open for the next item: clear what's per-item, keep the list
      // and labels, and put the cursor back in the title. You can type
      // the next item while this one saves (submitting waits; the button
      // shows "Adding…"), so only clear fields that still hold what was
      // submitted — never text typed for the next item.
      setTitle((cur) => (cur.trim() === raw ? "" : cur));
      setDescription((cur) => ((cur.trim() || null) === d ? "" : cur));
      // Assignees, a due date, repeat, done and parent belong to the item just
      // added, like its title, and so does clearing Jev's suggestions: the
      // next item starts from the defaults (the date it opened with) and
      // Jev's suggestions for it. Compared as JSON: each read from storage
      // is a new copy.
      const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
      setPicked((cur) => ({
        ...cur,
        assigneeIds: same(cur.assigneeIds, was.assigneeIds) ? undefined : cur.assigneeIds,
        due: same(cur.due, was.due) ? undefined : cur.due,
        repeat: same(cur.repeat, was.repeat) ? undefined : cur.repeat,
        done: cur.done === was.done ? undefined : cur.done,
        parent: cur.parent?.item.id === p ? null : cur.parent,
        noSuggestions: undefined,
        titleKept: undefined,
        titleDropped: undefined,
        duplicateIgnored: undefined,
      }));
      // The list and labels kept for the next item aren't anything to lose.
      setUnpicked({ ...NOTHING_PICKED, projectId: was.projectId, labels: was.labels });
      // Sub-items can't be edited while it saves, so they're all this item's.
      clearSubItems();
      setSubDraft("");
      line.reset();
      if (shot) setScreenshot((cur) => (cur === shot ? null : cur));
      setAdded((n) => n + 1);
      setAddedAny(true);
      titleRef.current?.focus();
    });
  }

  /** Takes a screenshot off the server: it's nobody's once off the draft. */
  function discardShot(id: string | null) {
    if (!id || id === addedShot.current || id === addingShot.current) return;
    // Housekeeping only: one left behind is cleared out within the week
    // (addScreenshot), and the draft has already let go of it.
    discardScreenshotAction(id).catch((error) => unstable_rethrow(error));
  }

  /** Shrinks and uploads a pasted or dropped image, in place of any before it. */
  function attach(file: File) {
    if (!screenshots || !file.type.startsWith("image/") || pending) return;
    const url = URL.createObjectURL(file);
    const startedIn = session.current;
    const gen = ++attachGen.current;
    setPreview(url);
    startAttach(async () => {
      let id = "";
      await runAction(
        shrinkScreenshot(file).then(async (small) => {
          const form = new FormData();
          form.append("screenshot", small);
          id = await uploadScreenshotAction(form);
        }),
        "attach the screenshot",
      );
      URL.revokeObjectURL(url);
      setPreview((cur) => (cur === url ? null : cur));
      if (!id) return;
      // Closed meanwhile, or another pasted since: it belongs to no draft.
      if (session.current !== startedIn || gen !== attachGen.current) return discardShot(id);
      discardShot(shotNow.current);
      setScreenshot(id);
    });
  }

  function removeShot() {
    discardShot(screenshot);
    setScreenshot(null);
  }

  /** Takes an image draft off the server: it's nobody's once off the draft. */
  function discardImage(id: string) {
    if (keptImages.current.has(id)) return;
    // Housekeeping only: one left behind is cleared out within the week.
    discardAttachmentDraftAction(id).catch((error) => unstable_rethrow(error));
  }

  /** Shrinks and uploads dropped, pasted or picked images, after any already there. */
  function attachImages(files: File[]) {
    if (pending) return;
    const startedIn = session.current;
    // Only as many as the item has room for: more could never be added with it.
    const room = Math.max(0, MAX_ATTACHMENTS - imageDrafts.length - uploading.length);
    if (files.length > room) toast.error(`An item holds at most ${MAX_ATTACHMENTS} images.`);
    for (const file of files.slice(0, room)) {
      const image = beginUpload(file);
      void runAction(
        imageForm(file)
          .then((form) => uploadAttachmentDraftAction(form))
          .then((draft) => {
            // Closed meanwhile: it belongs to no draft.
            if (session.current !== startedIn) return discardImage(draft.id);
            setImageDrafts((cur) => [...cur, draft]);
          }),
        "attach the image",
      ).finally(() => doneUpload(image));
    }
  }

  function removeImage(id: string) {
    discardImage(id);
    setImageDrafts((cur) => cur.filter((i) => i.id !== id));
  }

  const imageDrop = useImageDrop(screenshots ? null : attachImages);

  /** Closes the dialog, dropping what's typed. */
  function close() {
    // Ends the session: an add still in flight, cancelled, mustn't later
    // close or clear the form, whose drafts the next New item shares (in
    // the Mac panel, the next one is a new instance that stays open).
    session.current += 1;
    setTitle("");
    setDescription("");
    clearSubItems();
    setSubDraft("");
    line.reset();
    setPicked(NOTHING_PICKED);
    if (screenshots) removeShot();
    setPreview(null);
    for (const image of imageDrafts) discardImage(image.id);
    setImageDrafts(NO_IMAGES);
    // Ones still uploading belong to no draft now (attachImages discards them).
    clearUploading();
    setUnpicked(NOTHING_PICKED);
    onOpenChange(false);
  }

  /**
   * Closes the dialog from its ✕, Cancel, Escape, a click outside or a swipe
   * down, first asking when that would lose what's entered. Closing that way
   * again while it asks keeps editing: only Discard throws it away. (The
   * asking view stays as the dialog closes, rather than slide back.)
   */
  function dismiss() {
    if (discard === "asking") setDiscard({ backTo: editingView });
    // Adding and closing: what's entered is on its way, nothing to lose.
    else if (unsaved && !(pending && !addingAnother)) setDiscard("asking");
    else close();
  }

  const editingView = shownItem ? `item:${shownItem.id}` : openLine ? `line:${openLine.id}` : "form";
  // Back from asking slides back; any other move clears that.
  if (discard !== null && discard !== "asking" && discard.backTo !== editingView) setDiscard(null);
  const backFromAsking = discard !== null && discard !== "asking";

  return (
    // Opening an item's ref from here closes the dialog without asking, so
    // what's entered is kept for when it's next opened.
    <CloseOnOpenItemRef close={unsaved ? () => onOpenChange(false) : close}>
    <ResponsiveDialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : dismiss())}>
      <ResponsiveDialogContent initialFocus={titleRef}>
        <ResponsiveDialogViews
          view={discard === "asking" ? "discard" : editingView}
          direction={
            discard === "asking"
              ? "forward"
              : backFromAsking
                ? "back"
                : shownItem
                  ? trail.direction
                  : lineView.direction
          }
        >
        {discard === "asking" ? (
          <>
            <div className="flex flex-col gap-1 px-4 pt-3 pb-4">
              <ResponsiveDialogTitle className="font-medium">Discard this item?</ResponsiveDialogTitle>
              <ResponsiveDialogDescription className="text-sm text-muted-foreground">
                {title.trim() ? `“${title.trim()}” hasn’t been added yet.` : "This item hasn’t been added yet."}{" "}
                Discarding it loses everything you’ve entered
                {subItems.length ? `, its checklist included` : ""}.
              </ResponsiveDialogDescription>
            </div>
            <ResponsiveDialogFooter data-dialog-footer>
              {/* Focused, so Enter or a second Escape keeps what's entered. */}
              <Button
                type="button"
                variant="outline"
                size="sm"
                autoFocus
                onClick={() => setDiscard({ backTo: editingView })}
              >
                Keep editing
              </Button>
              <Button type="button" variant="destructive" size="sm" onClick={close}>
                Discard
              </Button>
            </ResponsiveDialogFooter>
          </>
        ) : shownItem && renderItem ? (
          renderItem(shownItem, {
            back: (
              <ResponsiveDialogBackButton
                label={(trail.previousId && findItem?.(trail.previousId)?.title) || "New item"}
                onClick={trail.back}
              />
            ),
            open,
            cameFrom: trail.direction === "back" ? trail.left : null,
            onOpenItem: (next) => trail.goTo(next.id),
            // Deleted or moved: back to the form.
            onClose: () => trail.reset(null),
          })
        ) : openLine ? (
          <NewItemLine
            key={openLine.id}
            line={openLine}
            onChange={(patch) => updateLine(openLine.id, patch)}
            onRemove={() => {
              setSubItems((cur) => cur.filter((l) => l.id !== openLine.id));
              clearDrafts(lineDescriptionKey(openLine.id));
              setLineView({ id: null, direction: "back" });
            }}
            back={
              <ResponsiveDialogBackButton
                label={title.trim() || "New item"}
                onClick={() => setLineView({ id: null, direction: "back" })}
              />
            }
            projectId={projectId}
            assignees={listAssignees}
            viewerId={viewerId}
            labelEmoji={labelEmoji}
            onLabelEmoji={(name, emoji) => setLabelEmoji((cur) => ({ ...cur, [name]: emoji }))}
            disabled={pending}
          />
        ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            add(false);
          }}
          // Images pasted anywhere in it, or dropped on it, attach to the item.
          {...(!screenshots && {
            ...imageDrop.dropProps,
            onPaste: (e: React.ClipboardEvent) => {
              const files = imageFiles(e.clipboardData.files);
              if (!files.length) return;
              e.preventDefault();
              attachImages(files);
            },
          })}
          // In Quick add, one pasted or dropped is its screenshot.
          {...(screenshots && {
            onPaste: (e: React.ClipboardEvent) => {
              const file = [...e.clipboardData.files].find((f) => f.type.startsWith("image/"));
              if (!file) return;
              e.preventDefault();
              attach(file);
            },
            onDragOver: (e: React.DragEvent) => {
              if (!e.dataTransfer.types.includes("Files")) return;
              e.preventDefault();
              setDragging(true);
            },
            onDragLeave: (e: React.DragEvent) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
            },
            onDrop: (e: React.DragEvent) => {
              setDragging(false);
              const file = [...e.dataTransfer.files].find((f) => f.type.startsWith("image/"));
              if (!file) return;
              e.preventDefault();
              attach(file);
            },
          })}
          className="relative flex min-h-0 flex-1 flex-col"
        >
          {dragging && <DropOverlay label="Drop to add the screenshot" />}
          {imageDrop.dragging && <DropOverlay label="Drop to attach" />}
          {/* One scrolling body, the item's fields included, so on a phone
              the drawer's keyboard handling can bring any field above the
              keyboard: a fixed header would take most of what's left of the
              drawer once the keyboard's up, hiding the checklist input. On
              desktop the fields stay put over the checklist. */}
          <ResponsiveDialogBody inset="none" ref={pinnedHeader}>
          <ResponsiveDialogHeader stack className="bg-popover pb-4 md:sticky md:top-0 md:z-10 data-tall:static">
            <div className="flex min-w-0 items-center gap-1">
              <ResponsiveDialogTitle className="text-sm font-medium text-muted-foreground">
                New item
              </ResponsiveDialogTitle>
              <ResponsiveDialogDescription className="sr-only">
                Create a new task in a list.
              </ResponsiveDialogDescription>
              <ResponsiveDialogCloseButton className="ml-auto" />
            </div>
            {/* The circle the item dialog has, to add it already done; the
                rest is a column beside it, so it all lines up with the title. */}
            <div className="flex items-start gap-2">
            <button
              type="button"
              onClick={toggleDone}
              disabled={pending}
              aria-pressed={done}
              aria-label={done ? "Adds as done" : "Add as done"}
              title={done ? "Adds as done: add it open (X)" : "Add it done (X)"}
              className={cn(
                "shrink-0 rounded-full transition disabled:opacity-50",
                done
                  ? "text-green-600 hover:text-green-700 dark:text-green-500"
                  : "text-faint-foreground hover:text-green-600 dark:hover:text-green-500",
              )}
            >
              {done ? <CheckCircle2 className="size-6" /> : <Circle className="size-6" />}
            </button>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
            <TitleField
              inputRef={titleRef}
              title={title}
              onTitle={setTitle}
              parts={shownParts}
              saved={saved}
              struck={struck}
              onKeep={keepPart}
              onDrop={dropPart}
              disabled={pending}
            />
            {duplicate && (
              <div
                data-item-ref={duplicate.ref}
                className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 rounded-lg bg-amber-500/12 px-2.5 py-1.5 text-xs text-amber-800 dark:text-amber-300"
              >
                {/* The whole sentence is the button: a button can't wrap
                    inline in text, so a long title would sit in a centred
                    block of its own. */}
                <button
                  type="button"
                  onClick={() => (openItem ? openItem(duplicate.id) : trail.goTo(duplicate.id))}
                  className="group flex min-w-0 flex-[1_1_12rem] items-start gap-2 text-left"
                >
                  <span className="mt-[5px] size-1.5 shrink-0 rounded-full bg-amber-500" />
                  <span className="min-w-0">
                    Looks like{" "}
                    <span className="font-medium underline decoration-amber-500/50 underline-offset-2 group-hover:decoration-current">
                      {duplicate.ref} “{duplicate.title}”
                    </span>{" "}
                    is already on this list.
                  </span>
                </button>
                <div className="ml-auto flex shrink-0 gap-1.5">
                  {/* Not the same task but a step of it: put it under it. */}
                  {duplicate.topLevel && !hasChecklist && (
                    <PartButton
                      disabled={pending}
                      onClick={() =>
                        setPicked((cur) => ({
                          ...cur,
                          parent: { projectId, item: duplicate },
                          duplicateIgnored: duplicate.id,
                        }))
                      }
                    >
                      <IndentIncrease className="size-3.5" />
                      Add as sub-item
                    </PartButton>
                  )}
                  <PartButton
                    disabled={pending}
                    onClick={() => setPicked((cur) => ({ ...cur, duplicateIgnored: duplicate.id }))}
                  >
                    <X className="size-3.5" />
                    Ignore
                  </PartButton>
                </div>
              </div>
            )}
            {/* Unstyled, like the title above; no one to mention. */}
            <MentionTextarea
              people={NO_PEOPLE}
              draft={descriptionDraft}
              placeholder="Add description…"
              aria-label="Description"
              disabled={pending}
              rows={1}
              className="field-sizing-content max-h-48 w-full resize-none bg-transparent text-sm text-soft-foreground outline-none placeholder:text-muted-foreground disabled:opacity-50"
            />
            <ImageThumbs images={imageDrafts} uploading={uploading} onRemove={removeImage} disabled={pending} />
            {(preview || screenshot) && (
              <div className="flex min-w-0 items-start gap-3 pt-1">
                {/* Saving until it's uploaded (provisional), then removable. */}
                <div className="relative shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element -- a blob: preview, then a private image: nothing for next/image to optimise. */}
                  <img
                    src={preview ?? `/api/sources/${screenshot}/photo`}
                    alt="Screenshot"
                    aria-busy={Boolean(preview)}
                    className={cn(
                      "h-16 max-w-32 rounded-md object-cover ring-1 ring-neutral-200 dark:ring-neutral-700",
                      preview && "opacity-50",
                    )}
                  />
                  {preview ? (
                    <span className="absolute inset-0 flex items-center justify-center text-[11px] font-medium text-neutral-700 dark:text-neutral-200">
                      Saving…
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={removeShot}
                      disabled={pending}
                      aria-label="Remove screenshot"
                      className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-neutral-900 text-white ring-2 ring-popover hover:bg-neutral-700 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-300 touch:size-7"
                    >
                      <X className="size-3" />
                    </button>
                  )}
                </div>
                {(shotTitle || shotDescription) && (
                  <div className="min-w-0 flex-1 space-y-1.5 text-xs text-soft-foreground">
                    {shotTitle && (
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="min-w-0 flex-1 truncate" title={shotTitle}>
                          “{shotTitle}”
                        </span>
                        <PartButton disabled={pending} onClick={() => setTitle(shotTitle)}>
                          Use as title
                        </PartButton>
                      </div>
                    )}
                    {shotDescription && (
                      <div className="flex min-w-0 items-start gap-2">
                        <p className="line-clamp-3 min-w-0 flex-1">{shotDescription}</p>
                        <PartButton disabled={pending} onClick={() => setDescription(shotDescription)}>
                          Use as description
                        </PartButton>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
            {/* Right-clicking a chip opens its picker, as clicking it does. */}
            <div className="flex flex-wrap items-center gap-1.5 pt-1" onContextMenu={openPickerOnContextMenu}>
              {/* First, and marked until chosen: nothing can be added without it. */}
              <CreatableCombobox
                options={projects.map((p) => ({ value: p.id, label: p.name }))}
                value={projectId}
                onChange={setPickedProjectId}
                onCreate={createList}
                placeholder="Find or create a list…"
                title={listSuggested ? "List (suggested by Jev)" : "List"}
                disabled={pending}
                className={
                  !project
                    ? cn(
                        EMPTY_CHIP,
                        "border-blue-500 text-blue-700 hover:text-blue-800 dark:border-blue-400/70 dark:text-blue-300 dark:hover:text-blue-200 [&_svg]:text-current",
                      )
                    : listSuggested
                      ? SUGGESTED_CHIP
                      : listFromTitle
                        ? cn(CHIP, PART_TONE.list.chip)
                        : CHIP
                }
              >
                {project ? (
                  <>
                    <ProjectIcon
                      icon={project.icon}
                      homepageUrl={project.homepageUrl}
                      name={project.name}
                      size={16}
                    />
                    <span className="min-w-0 truncate">{project.name}</span>
                  </>
                ) : (
                  <>
                    <List />
                    <span data-replay-safe>Choose a list</span>
                  </>
                )}
              </CreatableCombobox>
              <DueChip
                due={due}
                suggested={dueSuggested}
                tone={dueFromTitle ? PART_TONE.due.chip : undefined}
                done={false}
                disabled={pending}
                onChange={setDue}
                open={dueOpen}
                setOpen={setDueOpen}
              />
              <RepeatChip
                repeat={repeat}
                suggested={repeatSuggested}
                tone={repeatFromTitle ? PART_TONE.repeat.chip : undefined}
                completedAt={null}
                disabled={pending}
                onChange={setRepeat}
              />
              <AssigneeChip
                assigned={assigned}
                suggested={assigneesSuggested}
                tone={whoFromTitle ? PART_TONE.who.chip : undefined}
                disabled={pending || !projectId}
                open={assignOpen}
                setOpen={(next) => setAssignOpen(next && Boolean(projectId))}
              >
                <AssigneeOptions
                  selected={assigned.map((a) => a.userId)}
                  assignees={listAssignees}
                  viewerId={viewerId}
                  // Ticking sets this list's people only; keep anyone
                  // picked on another list for when you switch back.
                  // Unassigned clears everyone.
                  onChange={(ids) =>
                    setAssigneeIds((cur = NO_IDS) => [
                      ...cur.filter((id) => !listAssignees.some((a) => a.userId === id)),
                      ...ids,
                    ])
                  }
                  onClear={() => setAssigneeIds([])}
                />
              </AssigneeChip>
              {/* A new label is created with the item that uses it. */}
              <LabelChips
                projectId={projectId}
                value={labels}
                suggested={labelsSuggested}
                onChange={(names, added) => {
                  // A label from the title taken off stops the title setting it.
                  const off = shownParts.filter(
                    (p) => p.field === "label" && labels.includes(p.label) && !names.includes(p.label),
                  );
                  // Labels only the title sets stay the title's, not picks.
                  const onlyTitle = titleLabels.filter((l) => !baseLabels.includes(l));
                  setPicked((cur) => ({
                    ...cur,
                    labels: names.filter((n) => !onlyTitle.includes(n)),
                    titleDropped: off.length
                      ? [...(cur.titleDropped ?? []), ...off.map(partKey)]
                      : cur.titleDropped,
                  }));
                  const emoji = added?.emoji;
                  if (added && emoji) {
                    setLabelEmoji((cur) => ({ ...cur, [added.name]: emoji }));
                  }
                }}
                draftEmoji={labelEmoji}
                // The label is renamed on the server; keep this item's name for it in step.
                onRenamed={(from, to) =>
                  setLabels((cur = baseLabels) => cur.map((n) => (n === from ? to : n)))
                }
                onDraftEmoji={(name, emoji) =>
                  setLabelEmoji((cur) => ({ ...cur, [name]: { emoji, chosen: true } }))
                }
                disabled={pending}
                chipClassName={labels.length ? `${EMPTY_CHIP} px-2` : EMPTY_CHIP}
              />
              {/* Jev's parent hint fills the dashed Parent chip; accepting it sets it. */}
              {chosenParent ? (
                <span
                  data-item-ref={chosenParent.ref}
                  title={`Sub-item of ${chosenParent.ref}`}
                  className={`${CHIP} pr-1`}
                >
                  <IndentIncrease />
                  <span className="max-w-48 truncate">{chosenParent.title}</span>
                  <button
                    type="button"
                    aria-label="Don't add as a sub-item"
                    onClick={() => setParent(null)}
                    className="shrink-0 rounded-full p-0.5 hover:bg-neutral-200 dark:hover:bg-neutral-700"
                  >
                    <X />
                  </button>
                </span>
              ) : (
                parentHint && (
                  <button
                    type="button"
                    onClick={() => setParent({ projectId, item: parentHint })}
                    data-item-ref={parentHint.ref}
                    title={`Add under ${parentHint.ref} “${parentHint.title}”`}
                    className={EMPTY_CHIP}
                  >
                    <IndentIncrease />
                    <span className="max-w-56 truncate">
                      Add under “{parentHint.title}”?
                    </span>
                  </button>
                )
              )}
              <ImageChip disabled={pending} onFiles={attachImages} />
              {/* Fields picked stay as they are; the rest go back to empty. */}
              {anySuggested && (
                <button
                  type="button"
                  onClick={() => setPicked((cur) => ({ ...cur, noSuggestions: true }))}
                  disabled={pending}
                  className={cn(CHIP, "border-transparent text-muted-foreground hover:text-foreground")}
                >
                  <X />
                  <span>Clear suggestions</span>
                </button>
              )}
            </div>
            </div>
            </div>
          </ResponsiveDialogHeader>

          {/* A little less below: the step's row has padding of its own,
              so the checklist sits evenly between the bands. */}
          <div className="px-4 pt-4 pb-3">
            <Field
              label={
                subItems.length
                  ? `Checklist · ${done ? subItems.length : subItems.filter((s) => s.done).length}/${subItems.length}`
                  : "Checklist"
              }
            >
              {/* Laid out as the item's own checklist will be once it's
                  added, and ticked off the same way: a line already done is
                  added done. A gap, not space-y, so the line's empty
                  panel, out of the layout, leaves none under it. */}
              <div className="flex flex-col gap-1">
                {subItems.map((sub) => {
                  const lineAssigned = editors.filter((a) => sub.assigneeIds?.includes(a.userId));
                  // An item added done adds its steps done too (addItem), so
                  // they show ticked, and stay so, while it's ticked.
                  const lineDone = done || sub.done;
                  return (
                  // Opens the line, to set its date, people and the rest, as a
                  // saved sub-item opens from the item's checklist.
                  <ChecklistLine
                    key={sub.id}
                    title={sub.title}
                    done={lineDone}
                    onOpen={() => setLineView({ id: sub.id, direction: "forward" })}
                    disabled={pending}
                    menu={
                      <>
                        <ContextMenuItem onClick={() => setLineView({ id: sub.id, direction: "forward" })}>
                          <Pencil />
                          Edit sub-item
                        </ContextMenuItem>
                        <ContextMenuItem variant="destructive" onClick={() => removeLine(sub.id)}>
                          <X />
                          Remove sub-item
                        </ContextMenuItem>
                      </>
                    }
                    checkbox={
                      <Checkbox
                        checked={lineDone}
                        onCheckedChange={(next) => updateLine(sub.id, { done: next })}
                        disabled={pending}
                        readOnly={done}
                        aria-label={
                          done
                            ? `Done with the item: ${sub.title}`
                            : `${sub.done ? "Uncomplete" : "Complete"} ${sub.title}`
                        }
                      />
                    }
                    badges={
                      <>
                        {sub.due && (
                          <span className="shrink-0">
                            <DueBadge due={sub.due.dueDate} from={sub.due.dueFrom} done={lineDone} />
                          </span>
                        )}
                        {sub.repeat && (
                          <span className="shrink-0">
                            <RepeatBadge repeat={sub.repeat} completedAt={null} />
                          </span>
                        )}
                        {sub.labels?.map((name) => (
                          <span
                            key={name}
                            className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
                          >
                            {name}
                          </span>
                        ))}
                      </>
                    }
                    end={
                      <>
                        {lineAssigned.length > 0 && <AvatarStack users={lineAssigned} size={18} />}
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          disabled={pending}
                          onClick={() => removeLine(sub.id)}
                          aria-label={`Remove sub-item ${sub.title}`}
                          className="text-faint-foreground touch:size-8"
                        >
                          <X />
                        </Button>
                      </>
                    }
                  />
                  );
                })}
                <DraftBox boxed={pasted.lines.length > 0}>
                {pasted.lines.length ? (
                  <PastedLines
                    lines={pasted.lines}
                    people={editors}
                    labels={listLabels.map((l) => l.name)}
                    onAdd={addPasted}
                    onRemove={(id) => (pasted.lines.length === 1 ? closePasted() : pasted.remove(id))}
                    onTick={pasted.tick}
                    onCancel={closePasted}
                    disabled={pending}
                  />
                ) : (
                <TitleField
                  variant="line"
                  inputRef={subRef}
                  title={subDraft}
                  onTitle={setSubDraft}
                  parts={line.parts}
                  saved={line.saved}
                  struck={line.struck}
                  onKeep={line.onKeep}
                  onDrop={line.onDrop}
                  disabled={pending}
                  onKeyDown={(e) => {
                    // Enter adds the typed sub-item; on an empty input it
                    // submits the form as usual.
                    if (e.key === "Enter" && !e.nativeEvent.isComposing && subDraft.trim()) {
                      e.preventDefault();
                      addSubItem();
                    }
                  }}
                  onAdd={addSubItem}
                  onPasteLines={paste}
                  // An item added done adds its steps done too.
                  done={done || subDone}
                  onDone={done ? undefined : setSubDone}
                  placeholder={subItems.length ? "Add another…" : "Add a step…"}
                  label="Add a sub-item"
                />
                )}
                </DraftBox>
              </div>
            </Field>
          </div>
          </ResponsiveDialogBody>

          <ResponsiveDialogFooter data-dialog-footer>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={dismiss}
            >
              {addedAny ? "Done" : "Cancel"}
            </Button>
            {/* type="button", so Enter in a field presses Add item, not this. */}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => add(true)}
              disabled={!canAdd}
            >
              <PendingLabel pending={pending && addingAnother} icon={ListPlus} pendingLabel="Adding">
                Add &amp; create more
              </PendingLabel>
            </Button>
            <Button type="submit" size="sm" disabled={!canAdd}>
              <PendingLabel pending={pending && !addingAnother} icon={Plus} pendingLabel="Adding">
                Add item
              </PendingLabel>
            </Button>
          </ResponsiveDialogFooter>
        </form>
        )}
        </ResponsiveDialogViews>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
    </CloseOnOpenItemRef>
  );
}
