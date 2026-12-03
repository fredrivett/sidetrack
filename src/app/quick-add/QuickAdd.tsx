"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { ProjectView } from "@/components/Kanban";
import { LabelsContext } from "@/components/Labels";
import { closePanel, openItem } from "@/components/native-bridge";
import { NewItemDialog } from "@/components/NewItemDialog";
import { ResponsiveDialogDesktopQuery } from "@/components/ui/responsive-dialog";
import type { Label } from "@/core/schema";
import type { AssigneeView } from "@/core/members";
import { itemPath } from "@/lib/links";
import { RELEASE } from "@/lib/release";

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
  // deploy by the time it's shown, where saving fails. Moves over as it
  // shows: what's typed is a draft, which the reload keeps.
  useEffect(() => {
    async function onVisible() {
      if (document.visibilityState !== "visible") return;
      const live = await fetch("/api/version", { cache: "no-store" })
        .then((r) => (r.ok ? r.text() : null))
        .catch(() => null);
      if (live !== null && live !== RELEASE) location.reload();
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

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
            openItem={({ id, ref }) => {
              if (!openItem(ref, itemPath(id))) router.push(itemPath(id));
            }}
            projects={projects}
            assigneesByProject={assigneesByProject}
            viewerId={viewerId}
            initialProjectId={null}
          />
        </ResponsiveDialogDesktopQuery>
      </LabelsContext>
    </div>
  );
}
