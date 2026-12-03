"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { ProjectView } from "@/components/Kanban";
import { LabelsContext } from "@/components/Labels";
import { useReloadWhenShownOutdated } from "@/components/LatestDeploy";
import { closePanel, inMacApp, openItem, resizePanel } from "@/components/native-bridge";
import { NewItemDialog } from "@/components/NewItemDialog";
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

  return (
    // Marks the page for its transparent background and the dialog's place
    // near the top (globals.css).
    <div data-quick-add>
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
    </div>
  );
}

/**
 * In the Mac app, sizes its panel, which is the dialog's card, to the dialog
 * as it grows and shrinks (checklist lines, a screenshot), with room for a
 * toast under it while one shows. The dialog is no taller than the screen
 * (`--quick-add-max-height`, globals.css), where it scrolls, as the panel
 * can't be either.
 */
function useFitPanel() {
  useEffect(() => {
    if (!inMacApp()) return;
    const root = document.documentElement;
    root.style.setProperty("--quick-add-max-height", `${screen.availHeight}px`);
    let sent = 0;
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
      if (height !== sent) resizePanel((sent = height));
    }
    // The dialog and toasts come and go (a fresh dialog after each item), so
    // whatever's there now is what's watched.
    const sizes = new ResizeObserver(report);
    let watched: Element[] = [];
    function watch() {
      const now = [...document.querySelectorAll('[data-slot="dialog-content"], [data-sonner-toast]')];
      if (now.length === watched.length && now.every((el, i) => el === watched[i])) return;
      sizes.disconnect();
      for (const el of now) sizes.observe(el);
      watched = now;
      report();
    }
    const added = new MutationObserver(watch);
    added.observe(document.body, { childList: true, subtree: true });
    watch();
    return () => {
      added.disconnect();
      sizes.disconnect();
    };
  }, []);
}
