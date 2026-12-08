import { BoardHeader, BoardMain, BoardRail, ColumnCard } from "./BoardLayout";
import type { BoardView } from "./Kanban";
import { ViewTabs } from "./ViewTabs";

// The board page while it loads: the real frame from BoardLayout with grey
// placeholders sized to the elements they stand in for, so nothing shifts when
// the page replaces it. Its body is the view that's opening: the Brief, the
// board's lists, Check-ins, Rewind or Archived lists. Shown by the board route's loading.tsx, for the view in the path,
// and by the service-worker-cached /launch page the installed app opens into,
// which goes on to the Brief.

/** A grey placeholder block; size and shape come from `className`. */
function Bone({ className }: { className: string }) {
  return (
    <span
      className={`block rounded bg-neutral-200 motion-safe:animate-pulse dark:bg-neutral-800 ${className}`}
    />
  );
}

/** An item row (ItemRow): checkbox, a 20px title line, then the space of the assignee avatar. */
function RowBone({ width }: { width: string }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-neutral-200 bg-white p-2 dark:border-neutral-800 dark:bg-neutral-900">
      <Bone className="mt-0.5 size-4 shrink-0 rounded-full!" />
      <span className="block flex-1 space-y-0.5">
        <span className="block py-1">
          <Bone className={`h-3 ${width}`} />
        </span>
      </span>
      <span className="size-5 shrink-0" />
    </div>
  );
}

/** A section's quiet xs label (16px tall), as the Brief, Check-ins and Rewind head theirs. */
function LabelBone({ width }: { width: string }) {
  return (
    <span className="flex h-4 items-center px-1">
      <Bone className={`h-3 ${width}`} />
    </span>
  );
}

/** A due date's section in the Brief: its label and count, then its rows. */
function SectionBone({ label, titles }: { label: string; titles: string[] }) {
  return (
    <div className="space-y-1.5">
      <LabelBone width={label} />
      {titles.map((width, row) => (
        <RowBone key={row} width={width} />
      ))}
    </div>
  );
}

/** Title widths per placeholder item, one list per column. */
const COLUMNS = [
  ["w-3/4", "w-1/2", "w-2/3", "w-4/5", "w-3/5"],
  ["w-2/3", "w-4/5", "w-1/2"],
  ["w-3/5", "w-3/4", "w-2/3", "w-1/2"],
];

/** The board's lists, as Kanban's BoardRail of ProjectColumns. */
function BoardBody() {
  return (
    <BoardRail>
      <span className="sr-only" role="status">
        Loading lists…
      </span>
      {COLUMNS.map((titles, col) => (
        <ColumnCard
          key={col}
          aria-hidden="true"
          header={
            <>
              {/* One 32px row, as in ProjectColumn: the icon inside its p-1
                  button (pulled left by that padding), then the name inside
                  its h-8 edit box (pulled left by the box's border and
                  padding). A list's status and Shared badges get a second
                  row only when they apply, so most lists have none. */}
              <span className="-ml-1 p-1">
                <Bone className="size-6 rounded-[4px]" />
              </span>
              <div className="-ml-[7px] flex h-8 min-w-0 flex-1 items-center">
                <span className="px-[7px]">
                  <Bone className="h-4 w-24" />
                </span>
              </div>
            </>
          }
        >
          {/* No summary line: like the status badges, a list's summary
              only shows once written, so most lists have none. */}
          <div className="space-y-1.5 pt-1.5">
            {titles.map((width, row) => (
              <RowBone key={row} width={width} />
            ))}
          </div>
        </ColumnCard>
      ))}
      {/* The frame of AddProjectButton, which always ends the rail. */}
      <span
        aria-hidden="true"
        className="h-full min-h-32 w-72 shrink-0 snap-center sm:snap-start rounded-2xl border-2 border-dashed border-neutral-300 dark:border-neutral-700"
      />
    </BoardRail>
  );
}

/**
 * The Brief (AgendaView, with its greeting): the same columns, and the
 * greeting's date line, rule and hello over the three lines it shows while
 * its text loads (AgendaGreeting), so they carry on from here unchanged.
 * Then one section of rows, as what's due is the user's own.
 */
function BriefBody() {
  return (
    <div className="flex-1 overflow-y-auto" aria-hidden="true">
      <div className="mx-auto w-full max-w-xl px-3 pt-6 pb-[max(0.75rem,env(safe-area-inset-bottom))] min-[900px]:grid min-[900px]:max-w-[68rem] min-[900px]:grid-cols-[minmax(0,24rem)_minmax(0,36rem)] min-[900px]:justify-center min-[900px]:gap-10 min-[900px]:pt-12 min-[1100px]:gap-16">
        <div className="mb-4 min-[900px]:mb-0 min-[900px]:pt-4">
          <div className="px-1 pt-2 pb-1">
            <span className="flex h-4 items-center">
              <Bone className="h-3 w-32" />
            </span>
            <div className="mt-3 h-px w-8 bg-neutral-300 dark:bg-neutral-700" />
            {/* One line of the hello's italic serif: 36px (46px on wide
                screens) at leading-[1.1]. */}
            <span className="mt-3 flex h-[39.6px] items-center min-[900px]:h-[50.6px]">
              <Bone className="h-7 w-64 min-[900px]:h-9 min-[900px]:w-80" />
            </span>
            <div className="mt-3 space-y-2.5 pt-1">
              <div className="h-3 w-full animate-pulse rounded bg-neutral-100 dark:bg-neutral-800/70" />
              <div className="h-3 w-11/12 animate-pulse rounded bg-neutral-100 dark:bg-neutral-800/70" />
              <div className="h-3 w-2/3 animate-pulse rounded bg-neutral-100 dark:bg-neutral-800/70" />
            </div>
          </div>
        </div>
        <div className="min-w-0 space-y-4">
          <SectionBone label="w-12" titles={["w-3/4", "w-1/2", "w-2/3"]} />
        </div>
      </div>
    </div>
  );
}

/**
 * Check-ins (CheckInsView): What you're sharing over your day's card (its
 * header, an empty day, and who sees it with Share my day), and Following
 * over the frame it shows while nobody shares theirs. Side by side on wide
 * screens.
 */
function CheckInsBody() {
  return (
    <div className="flex-1 overflow-y-auto" aria-hidden="true">
      <div className="mx-auto grid w-full max-w-5xl items-start gap-6 px-3 pt-6 pb-[calc(5rem+env(safe-area-inset-bottom))] min-[900px]:grid-cols-2 min-[900px]:pt-12">
        <div className="min-w-0 space-y-2">
          <LabelBone width="w-28" />
          <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm dark:border-stone-800 dark:bg-neutral-950">
            <div className="flex items-center gap-3 px-4 pt-4 pb-3">
              <Bone className="size-11 shrink-0 rounded-full" />
              <span className="block space-y-2">
                <Bone className="h-5 w-24" />
                <Bone className="h-3 w-32" />
              </span>
            </div>
            {/* The empty day's count, bar and note: its note wraps to two
                lines on a phone. */}
            <div className="h-[81px] space-y-2.5 border-t border-stone-100 px-4 py-3 max-sm:h-[97px] dark:border-stone-800/60">
              <span className="flex justify-between">
                <Bone className="h-3 w-28" />
                <Bone className="h-3 w-16" />
              </span>
              <Bone className="h-1.5 w-full rounded-full" />
              <Bone className="h-3 w-4/5" />
            </div>
            <div className="space-y-1 border-t border-stone-100 px-4 py-3 dark:border-stone-800/60">
              <span className="flex h-5 items-center pb-1">
                <Bone className="h-3 w-24" />
              </span>
              <Bone className="h-7 w-[128px] rounded-md touch:h-9 touch:w-[132px]" />
            </div>
          </div>
        </div>
        <div className="min-w-0 space-y-2">
          <LabelBone width="w-16" />
          <div className="h-[106px] rounded-2xl border border-dashed border-stone-200 dark:border-stone-800" />
        </div>
      </div>
    </div>
  );
}

/**
 * Rewind (RewindView): its list and period menus over the chart, at the
 * view's width, then the day's serif title and its Done and Added, at the
 * board's reading width.
 */
function RewindBody() {
  return (
    <div className="flex-1 overflow-y-auto" aria-hidden="true">
      <div className="space-y-3 px-3 pt-3 sm:px-4">
        <div className="flex min-h-7 items-center justify-end gap-1.5 touch:min-h-9">
          <Bone className="h-6 w-[68px] rounded-md" />
          <Bone className="h-6 w-[106px] rounded-md" />
        </div>
        <Bone className="h-[174px] w-full rounded-md" />
      </div>
      <div className="mx-auto w-full max-w-xl space-y-4 p-3 pt-9 sm:pt-[52px]">
        {/* One line of the title's italic serif: 36px (46px from sm) at leading-[1.1]. */}
        <span className="flex h-[39.6px] items-center px-1 sm:h-[50.6px]">
          <Bone className="h-7 w-28 sm:h-9 sm:w-36" />
        </span>
        {["w-10", "w-12"].map((label) => (
          <div key={label} className="space-y-1.5">
            <LabelBone width={label} />
            <div className="h-[46px] rounded-xl border border-stone-200 bg-stone-50/60 dark:border-stone-800 dark:bg-neutral-900/40" />
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Archived lists: its title and Back to board (MenuViewTitle), over the rail,
 * left empty, as most people have none.
 */
function ArchivedBody() {
  return (
    <>
      <div className="flex items-center justify-between gap-2 px-4 pt-3" aria-hidden="true">
        <span className="flex h-5 items-center">
          <Bone className="h-3.5 w-[91px]" />
        </span>
        <Bone className="h-7 w-[114px] rounded-md touch:h-9 touch:w-[118px]" />
      </div>
      <BoardRail>
        <span className="sr-only" role="status">
          Loading archived lists…
        </span>
      </BoardRail>
    </>
  );
}

export function BoardSkeleton({ view, feedback = false }: { view: BoardView; feedback?: boolean }) {
  return (
    <BoardMain>
      {/* The real view tabs, inert till the board takes over, so each view's
          name and the underline are where they'll stay. */}
      <BoardHeader nav={<ViewTabs view={view} shortcuts={false} />}>
        {/* Filter (with no filters on, and only where the board shows them:
            Kanban's filtersApply; on phones it's in the account menu), Send
            feedback (where it's taken, FEEDBACK_LIST_ID; on phones, in the
            account menu too), Notifications, Account (Kanban), measured.
            Square on phones, like the header's buttons there (BoardHeader).
            Not What's new, which comes first and only while a post is
            unread, so its arrival moves nothing. */}
        {(view === "board" || view === "archived") && (
          <Bone className="h-7 w-[90px] rounded-md max-sm:hidden touch:h-9 touch:w-[72px]" />
        )}
        {feedback && <Bone className="h-7 w-7 rounded-md max-sm:hidden touch:h-9 touch:w-[34px]" />}
        <Bone className="h-7 w-7 rounded-md touch:h-9 touch:w-9 touch:sm:w-[34px]" />
        <span data-account>
          <Bone className="size-7 rounded-full touch:size-9" />
        </span>
      </BoardHeader>
      {view === "board" ? (
        <BoardBody />
      ) : view === "archived" ? (
        <ArchivedBody />
      ) : (
        <>
          <span className="sr-only" role="status">
            {view === "brief" ? "Loading your Brief…" : view === "rewind" ? "Loading your days…" : "Loading your check-ins…"}
          </span>
          {view === "brief" ? <BriefBody /> : view === "rewind" ? <RewindBody /> : <CheckInsBody />}
        </>
      )}
      {/* New item, floating in the corner of every view (Kanban). */}
      <span
        aria-hidden="true"
        className="fixed right-[max(1rem,env(safe-area-inset-right))] bottom-[calc(1rem+env(safe-area-inset-bottom))] z-40"
      >
        <Bone className="h-12 w-[50px] rounded-full! touch:h-14 touch:w-[58px]" />
      </span>
    </BoardMain>
  );
}
