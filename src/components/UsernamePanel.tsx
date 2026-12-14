"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Check } from "lucide-react";
import { unstable_rethrow, useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PendingLabel } from "@/components/ui/pending-label";
import { Input } from "@/components/ui/input";
import { setUsernameAction } from "@/app/actions";
import { authClient } from "@/auth/client";
import { USERNAME_MAX, USERNAME_MIN, validateUsername } from "@/lib/username";
import { SettingsSection } from "@/components/ui/settings-section";

type Status =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "available" }
  | { kind: "taken" }
  | { kind: "invalid"; message: string }
  | { kind: "current" }
  // Same normalized handle, different casing (fred -> Fred) — a real change to
  // the display name, so it's saveable even though availability is moot.
  | { kind: "recase" }
  // Availability request failed (network/server). Non-blocking: setUsername
  // re-validates on save, so let the user try rather than locking the button.
  | { kind: "error" };

export function UsernamePanel({ initial }: { initial: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [value, setValue] = useState(initial);
  // Save and Cancel go once the value is back to what's saved, so focus
  // returns here rather than falling to the page.
  const inputRef = useRef<HTMLInputElement>(null);
  // Async availability result, tagged with the handle it was checked for so a
  // stale result is never shown against a newer input. `result` captures the
  // errored case explicitly so it's distinguishable from "still in flight" —
  // otherwise a failed check would look like a perpetual "checking" and lock
  // the Save button.
  const [avail, setAvail] = useState<{
    handle: string;
    result: "available" | "taken" | "error";
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  // `sameHandle` = same normalized handle (possibly re-cased); `identical` =
  // byte-for-byte unchanged. A case-only edit changes display_username, so the
  // save gate keys off `identical`, while the availability check skips
  // `sameHandle` (checking your own handle would always report "taken").
  const sameHandle = value.toLowerCase() === initial.toLowerCase();
  const identical = value === initial;
  const formatError = value === "" ? null : validateUsername(value);

  // Debounced availability check, skipping the user's own current handle.
  // Only the async callback sets state — the synchronous status is derived
  // during render below.
  useEffect(() => {
    if (value === "" || sameHandle || validateUsername(value)) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      const res = await authClient.isUsernameAvailable({ username: value });
      if (cancelled) return;
      setAvail({
        handle: value,
        result: res.error
          ? "error"
          : res.data?.available
            ? "available"
            : "taken",
      });
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [value, sameHandle]);

  let status: Status;
  if (value === "") status = { kind: "idle" };
  else if (formatError) status = { kind: "invalid", message: formatError };
  else if (identical) status = { kind: "current" };
  else if (sameHandle) status = { kind: "recase" };
  else if (avail && avail.handle === value) status = { kind: avail.result };
  else status = { kind: "checking" };

  function onSave() {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      // setUsername stores it lowercased for lookups and keeps the casing
      // typed for display, and audits the change.
      let res: Awaited<ReturnType<typeof setUsernameAction>>;
      try {
        res = await setUsernameAction(value);
      } catch (e) {
        // A signed-out session rejects with Next's redirect to /login.
        unstable_rethrow(e);
        res = { error: "Couldn't update username." };
      }
      if (res) {
        setError(res.error);
        return;
      }
      toast.success("Username updated");
      inputRef.current?.focus();
      router.refresh();
    });
  }

  // Allow saving on a failed availability check too — setUsername re-validates
  // server-side and surfaces "taken"/"invalid" as an error if it really is.
  const canSave =
    !identical &&
    value !== "" &&
    (status.kind === "available" ||
      status.kind === "error" ||
      status.kind === "recase");

  return (
    <SettingsSection>
      <label htmlFor="username" className="block text-sm font-medium">
        Username
      </label>
      <Input
        ref={inputRef}
        id="username"
        name="username"
        autoComplete="username"
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
        }}
        minLength={USERNAME_MIN}
        maxLength={USERNAME_MAX}
        aria-invalid={status.kind === "taken" || status.kind === "invalid"}
      />
      {status.kind === "checking" && (
        <p className="text-xs text-muted-foreground">Checking…</p>
      )}
      {status.kind === "available" && (
        <p className="text-xs text-emerald-600 dark:text-emerald-500">
          {value} is available.
        </p>
      )}
      {status.kind === "taken" && (
        <p className="text-xs text-destructive">{value} is taken.</p>
      )}
      {status.kind === "invalid" && (
        <p className="text-xs text-destructive">{status.message}</p>
      )}
      {status.kind === "current" && (
        <p className="text-xs text-muted-foreground">
          This is your current username.
        </p>
      )}
      {status.kind === "recase" && (
        <p className="text-xs text-muted-foreground">
          Updates how your username is capitalized.
        </p>
      )}
      {status.kind === "error" && (
        <p className="text-xs text-muted-foreground">
          Couldn&apos;t check availability — you can still try to save.
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {/* Only once there's something to save, so an untouched field has no
          grey button that looks broken. */}
      {!identical && (
        <div className="flex gap-2">
          {/* aria-disabled while saving, not disabled, so focus stays put. */}
          <Button type="button" size="sm" onClick={onSave} disabled={!canSave && !pending} aria-disabled={pending || undefined}>
            <PendingLabel pending={pending} icon={Check} pendingLabel="Saving">
              Save
            </PendingLabel>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() => {
              setValue(initial);
              setError(null);
              inputRef.current?.focus();
            }}
          >
            Cancel
          </Button>
        </div>
      )}
    </SettingsSection>
  );
}
