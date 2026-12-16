import Link from "next/link";
import type { InvitePerson } from "@/core/invitations";
import { UserAvatar } from "./UserAvatar";
import { EmptyState } from "@/components/ui/empty-state";
import { RowList } from "@/components/ui/row-list";
import { SettingsSection } from "@/components/ui/settings-section";

const joined = (at: number) =>
  new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

function Person({ person, note }: { person: InvitePerson; note: string }) {
  return (
    <li className="flex items-center gap-3 px-4 py-3 text-sm">
      <UserAvatar
        user={{ userId: person.userId, displayUsername: person.displayUsername, name: person.name, email: null, image: person.image }}
        size={28}
      />
      <span className="min-w-0 leading-tight">
        <span className="block truncate">
          {person.name}
          {person.displayUsername && <span className="text-muted-foreground"> @{person.displayUsername}</span>}
        </span>
        <span className="block text-xs text-muted-foreground">{note}</span>
      </span>
    </li>
  );
}

/** Who invited the user to Sidetrack, and who joined through their invites. */
export function InvitesPanel({ invitedBy, invited }: { invitedBy: InvitePerson | null; invited: InvitePerson[] }) {
  return (
    <SettingsSection title="Invites">
      {(invitedBy || invited.length > 0) && (
        <RowList>
          {invitedBy && (
            <Person person={invitedBy} note={`Invited you · you joined ${joined(invitedBy.joinedAt)}`} />
          )}
          {invited.map((p) => (
            <Person key={p.userId} person={p} note={`You invited them · joined ${joined(p.joinedAt)}`} />
          ))}
        </RowList>
      )}
      {invited.length === 0 && (
        <EmptyState>
          {invitedBy ? "Nobody’s joined through you yet. " : "Nobody yet. "}
          <Link href="/settings/people?invite" className="font-medium text-foreground hover:underline">
            Invite a friend
          </Link>
          , or{" "}
          <Link href="/check-ins?open=share-day" className="font-medium text-foreground hover:underline">
            share your day
          </Link>{" "}
          with someone new.
        </EmptyState>
      )}
    </SettingsSection>
  );
}
