"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import type { ProjectView } from "@/components/Kanban";
import { LabelsContext } from "@/components/Labels";
import { useReloadWhenShownOutdated } from "@/components/LatestDeploy";
import { closePanel, inMacApp, onShown, openItem, resizePanel } from "@/components/native-bridge";
import { NewItemDialog } from "@/components/NewItemDialog";
import { type CollisionPadding, CollisionPaddingContext } from "@/components/ui/collision-padding";
import { ResponsiveDialogDesktopQuery } from "@/components/ui/responsive-dialog";
import type { Label } from "@/core/schema";
import type { AssigneeView } from "@/core/members";
import { itemPath } from "@/lib/links";

/**
 * The board's New item, open on a page of its own. In the Mac app's panel,
 * closing it or adding an item hides the panel, and a fresh one waits for
 * the next time it opens; in a browser, it goes on to the Brief.
 */
export function QuickAdd({
  viewerId,
  projects,
  labelsByProject,
  assigneesByProject,
}: {
  viewerId: string;
  projects: ProjectView[];
  labelsByProject: Record<string, Label[]>;
  assigneesByProject: Record<string, AssigneeView[]>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(true);
  // Bumped as the panel hides, to start the next New item afresh.
  const [opened, setOpened] = useState(0);

  // The panel stays loaded in the background, so it can be on an older
  // deploy by the time it's shown, where saving fails: LatestDeploy, which
  // checks as it's shown, moves it over. What's typed is a draft, which the
  // reload keeps.
  useReloadWhenShownOutdated();
  useFitPanel();
  const menuRoom = useMenuRoom();

  return (
    // Marks the page for its transparent background and the dialog's place
    // near the top (globals.css).
    <div data-quick-add>
      <CollisionPaddingContext value={menuRoom}>
        <LabelsContext value={labelsByProject}>
          {/* The Mac app's panel is narrower than the board's switch to the
              phone's drawer, so here a mouse gets the centred dialog. */}
          <ResponsiveDialogDesktopQuery query="(min-width: 768px), (pointer: fine)">
            <NewItemDialog
              key={opened}
              open={open}
              onOpenChange={(next) => {
                if (next) return;
                if (closePanel()) {
                  // Unseen once the panel hides, they'd greet the next item.
                  toast.dismiss();
                  setOpened((n) => n + 1);
                  return;
                }
                setOpen(false);
                router.push("/");
              }}
              openItem={(id) => {
                if (!openItem(id)) router.push(itemPath(id));
              }}
              projects={projects}
              assigneesByProject={assigneesByProject}
              viewerId={viewerId}
              initialProjectId={null}
              screenshots
              focusWhenShown
            />
          </ResponsiveDialogDesktopQuery>
        </LabelsContext>
      </CollisionPaddingContext>
    </div>
  );
}

/**
 * In the Mac app, sizes its panel, which is the dialog's card, to the dialog
 * as it grows and shrinks (checklist lines, a screenshot), with room for a
 * toast under it while one shows. The dialog is no taller than the screen
 * (`--quick-add-max-height`, globals.css), where it scrolls, as the panel
 * can't be either. While a popover or menu is open and reaches below that
 * (useMenuRoom), it says how far, and the app makes the window that much
 * taller, clear under the card, so the menu shows whole over the desktop.
 */
function useFitPanel() {
  useEffect(() => {
    if (!inMacApp()) return;
    const root = document.documentElement;
    root.style.setProperty("--quick-add-max-height", `${screen.availHeight}px`);
    let sent = "";
    function report() {
      const card = document.querySelector<HTMLElement>('[data-slot="dialog-content"]');
      if (!card) return;
      // Layout sizes, not an animation's scaled ones.
      const toasts = [...document.querySelectorAll<HTMLElement>("[data-sonner-toast]")];
      // Sonner stacks them at its 24px offset from the bottom, the front one
      // showing, 1rem clear of the dialog.
      const toast = toasts.length ? 16 + Math.max(...toasts.map((t) => t.offsetHeight)) + 24 : 0;
      // Room for the toasts under the dialog: globals.css takes it off the
      // dialog's max height, so a screen-tall one still leaves it.
      root.style.setProperty("--quick-add-toast-room", `${toast}px`);
      const height = Math.ceil(card.offsetHeight + toast);
      // Open popovers and menus, whichever they are (the ui/ primitives'
      // popups), by their Positioner's box: where Base UI put them, rather
      // than the popup's, which its opening animation scales.
      let bottom = 0;
      for (const popup of document.querySelectorAll<HTMLElement>(POPUPS)) {
        bottom = Math.max(bottom, (popup.parentElement ?? popup).getBoundingClientRect().bottom);
      }
      const overflow = bottom > 0 ? Math.max(0, Math.ceil(bottom + POPUP_SHADOW) - height) : 0;
      if (`${height} ${overflow}` === sent) return;
      sent = `${height} ${overflow}`;
      resizePanel(height, overflow);
    }
    // The dialog, toasts and popups come and go (a fresh dialog after each
    // item), so whatever's there now is what's watched; and popups move as
    // they open (their Positioner's style) without changing size.
    const sizes = new ResizeObserver(report);
    let watched: Element[] = [];
    function watch() {
      const now = [
        ...document.querySelectorAll('[data-slot="dialog-content"], [data-sonner-toast]'),
        ...[...document.querySelectorAll(POPUPS)].map((popup) => popup.parentElement ?? popup),
      ];
      if (now.length !== watched.length || now.some((el, i) => el !== watched[i])) {
        sizes.disconnect();
        for (const el of now) sizes.observe(el);
        watched = now;
      }
      report();
    }
    const added = new MutationObserver(watch);
    added.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style", "data-open"],
    });
    watch();
    return () => {
      added.disconnect();
      sizes.disconnect();
    };
  }, []);
}

/** The ui/ primitives' open popups: popovers, menus, combobox lists,
 * tooltips. */
const POPUPS = '[data-slot$="-content"][data-side][data-open]';
/** How far a popup's shadow shows below it: shadow-lg's, a submenu's, the
 * deepest of theirs. */
const POPUP_SHADOW = 24;
/** Base UI's own distance from the edge it keeps popups within. */
const EDGE = 5;

/**
 * In the Mac app, lets popovers and menus open below the panel, over the
 * desktop, as a native menu would, rather than squeezed or flipped into the
 * window, which is only the dialog's height until they open. As it shows the
 * panel, the app says how far the screen reaches below its top (`room`,
 * onShown). Base UI fits popups within the viewport less their
 * `collisionPadding`, which floating-ui adds to how far they overflow it
 * (detectOverflow): a bottom padding of minus the room below the window
 * moves that edge down to the screen's. Then useFitPanel has the app grow
 * the window to show the popup. The edge is measured from the window's
 * bottom, so the padding follows the window's height (a resize, which Base
 * UI repositions on too) to keep it at the screen's.
 */
function useMenuRoom(): CollisionPadding | undefined {
  const [room, setRoom] = useState<number>();
  useEffect(() => (inMacApp() ? onShown((shown) => setRoom(shown.room)) : undefined), []);
  const viewport = useSyncExternalStore(subscribeToResize, () => window.innerHeight, () => 0);
  return useMemo(
    () =>
      room === undefined
        ? undefined
        : { top: EDGE, right: EDGE, left: EDGE, bottom: EDGE - Math.max(0, room - viewport) },
    [room, viewport],
  );
}

function subscribeToResize(onChange: () => void) {
  // Only the panel's window grows for its menus.
  if (!inMacApp()) return () => {};
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
}
