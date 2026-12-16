"use client";

import { Check, Link2, Pencil } from "lucide-react";
import Link from "next/link";
import { ContextMenuContent } from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { NotificationLevel } from "@/core/schema";
import { spacePath, spaceSettingsPath } from "@/lib/links";
import { MoveMenuItems } from "./MoveMenuItems";
import { NotificationsSubmenu } from "./notification-levels";
import { useCardMenu } from "./RowMenu";
import { trayMenuKey } from "./SpaceTray";
import { useCopyLink } from "./useCopyLink";

type SpaceMenuProps = {
  /** The Space to edit, or null when there's none the viewer may edit:
   * Personal, or a Space they're only a member of. */
  editId: string | null;
  name: string;
  prevId: string | null;
  nextId: string | null;
  firstId: string;
  lastId: string;
  saving: boolean;
  /** Moves the Space: start | end | after:<id> | before:<id>. */
  onMove: (ref: string) => void;
  /** Sets the viewer's notifications for the Space, by id; absent for Personal. */
  onSetNotifications?: { spaceId: string; set: (level: NotificationLevel | null) => void };
};

/**
 * A tray's ⋯ menu (a Space's, or Personal's): for a Space's admin, a link to
 * its card in Spaces settings, for anyone in a Space, a link to copy to it,
 * and for anyone, moves among the board's
 * trays, as a list's menu moves it among its tray's lists. The board holds
 * the tray while a move saves (`saving`), and the menu won't open meanwhile.
 * Right-click on the tray outside its lists opens it too (SpaceContextMenu).
 */
export function SpaceMenu(props: SpaceMenuProps) {
  return (
    <DropdownMenu
      // aria-disabled rather than disabled while saving, so the trigger the
      // closing menu hands focus back to keeps it; it just won't open.
      onOpenChange={(open, details) => open && props.saving && details.cancel()}
    >
      <DropdownMenuTrigger
        aria-label={`${props.name} options`}
        aria-disabled={props.saving || undefined}
        className="relative flex size-7 shrink-0 items-center touch:after:absolute touch:after:-inset-1.5 justify-center rounded-lg text-muted-foreground hover:bg-neutral-300/50 hover:text-neutral-700 aria-disabled:opacity-50 dark:hover:bg-neutral-700/50 dark:hover:text-neutral-300"
      >
        ⋯
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <SpaceMenuItems {...props} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * The tray's items in the board's right-click menu (RowMenus), while it's
 * this tray's: its tray carries `data-menu={trayMenuKey(id)}`.
 */
export function SpaceContextMenu({ trayId, ...props }: SpaceMenuProps & { trayId: string }) {
  const menu = useCardMenu(trayMenuKey(trayId));
  return (
    menu && (
      <ContextMenuContent className="w-44">
        <SpaceMenuItems {...props} />
      </ContextMenuContent>
    )
  );
}

function SpaceMenuItems({
  editId,
  prevId,
  nextId,
  firstId,
  lastId,
  onMove,
  onSetNotifications,
}: SpaceMenuProps) {
  // Personal has no Space to link to, and no notifications to set.
  const spaceId = onSetNotifications?.spaceId;
  const { copied, copy: copyLink } = useCopyLink(spacePath(spaceId ?? ""));
  return (
    <>
      {spaceId && (
        <>
          {editId && (
            <DropdownMenuItem
              render={
                <Link href={spaceSettingsPath(editId)}>
                  <Pencil />
                  Edit space
                </Link>
              }
            />
          )}
          {/* Stays open, so the item can say Copied. */}
          <DropdownMenuItem closeOnClick={false} onClick={() => void copyLink()}>
            {copied ? <Check /> : <Link2 />}
            {copied ? "Copied" : "Copy link"}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
        </>
      )}
      <MoveMenuItems
        prevId={prevId}
        nextId={nextId}
        firstId={firstId}
        lastId={lastId}
        onMove={onMove}
      />
      {onSetNotifications && (
        <>
          <DropdownMenuSeparator />
          <NotificationsSubmenu
            scope={`space:${onSetNotifications.spaceId}`}
            parent={null}
            onChoose={onSetNotifications.set}
          />
        </>
      )}
    </>
  );
}
