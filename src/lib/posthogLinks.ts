import posthog from "posthog-js";

/** This session's PostHog replay and the sender's person page, or nulls when
 * PostHog isn't set up here. The replay starts a minute before sending. */
export function posthogLinks(): { replayUrl: string | null; personUrl: string | null } {
  if (!posthog.__loaded) return { replayUrl: null, personUrl: null };
  const replayUrl = posthog.get_session_replay_url({ withTimestamp: true, timestampLookBack: 60 }) || null;
  if (!replayUrl) return { replayUrl, personUrl: null };
  // Same host and project as the replay: …/project/<token>/person/<id>.
  const person = new URL(replayUrl);
  person.search = "";
  person.pathname = person.pathname.replace(
    /\/replay\/.*$/,
    `/person/${encodeURIComponent(posthog.get_distinct_id())}`,
  );
  return { replayUrl, personUrl: person.href };
}
