import { ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { SettingsHeader } from "@/components/SettingsHeader";
import { settingsGroups } from "@/components/settings-pages";
import { hasDevice } from "@/core/devices";
import { getDb } from "@/core/db";
import { requireUserId } from "@/auth/session";
import { RowList } from "@/components/ui/row-list";
import { SectionLabel } from "@/components/ui/section-label";

export const metadata: Metadata = { title: "Settings" };

export const dynamic = "force-dynamic";

/** Every settings page, grouped, with a line on what each is for. */
export default async function SettingsIndexPage() {
  const userId = await requireUserId();
  const hasDevices = hasDevice(getDb().db, userId);
  return (
    <>
      <SettingsHeader title="Settings" />
      {settingsGroups(hasDevices).map((group) => (
        <section key={group.label} className="space-y-2">
          <SectionLabel as="h2">{group.label}</SectionLabel>
          <RowList className="overflow-hidden">
            {group.pages.map(({ href, label, about, Icon }) => (
              <li key={href}>
                <Link
                  href={href}
                  className="flex items-center gap-3 px-3 py-2.5 transition hover:bg-muted [&_svg]:shrink-0"
                >
                  <Icon className="size-4 text-muted-foreground" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{label}</span>
                    <span className="block text-xs text-muted-foreground">{about}</span>
                  </span>
                  <ChevronRight className="size-4 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </RowList>
        </section>
      ))}
    </>
  );
}
