import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SettingsHeader } from "@/components/SettingsHeader";
import { DevicesPanel } from "@/components/DevicesPanel";
import { listDevices } from "@/core/devices";
import { getDb } from "@/core/db";
import { requireUserId } from "@/auth/session";

export const metadata: Metadata = { title: "Devices" };

export const dynamic = "force-dynamic";

export default async function DevicesPage() {
  const userId = await requireUserId();
  const { db } = getDb();
  const devices = listDevices(db, userId);
  // Only Mac app users have devices; nobody else sees this page.
  if (devices.length === 0) notFound();

  return (
    <>
      <SettingsHeader title="Devices">
        Where you use the Sidetrack Mac app. Changes you make in it show as
        from the Mac app in an item&apos;s history. Remove one you no longer
        use; if it&apos;s still in use, it comes back with its next change.
      </SettingsHeader>
      <DevicesPanel initial={devices} />
    </>
  );
}
