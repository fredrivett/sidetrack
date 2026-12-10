// Who sidetrack.it shares personal data with, as the privacy policy
// (app/privacy) lists them. privacy.test.ts checks this against the code: a
// host the code reaches or an env var it reads that no vendor here claims,
// and a vendor whose hosts and env vars the code no longer uses, both fail
// it until the policy says so. Change the policy's wording to match, and
// POLICY_UPDATED, in the same change.

/** When the policy last changed, as it shows at the top. */
export const POLICY_UPDATED = "10 December 2026";

export interface Vendor {
  name: string;
  /** What we use them for. */
  does: string;
  /** What of yours they get. */
  gets: string;
  /** Hosts the code reaches them at, and env vars that turn them on. */
  hosts?: string[];
  env?: string[];
}

export const VENDORS: Vendor[] = [
  {
    name: "Railway",
    does: "Runs Sidetrack and stores its database, in the US.",
    gets: "Everything Sidetrack keeps.",
  },
  {
    name: "Resend",
    does: "Sends our email.",
    gets: "Your email address and what the email says.",
    hosts: ["api.resend.com"],
    env: ["RESEND_API_KEY", "EMAIL_FROM", "SIGNUP_NOTIFY_EMAIL"],
  },
  {
    name: "PostHog",
    does: "Usage analytics, session replays and error reports, so we can see what's confusing or broken.",
    gets:
      "Which pages you open and what you click, with your user id and username. Replays hide your typing and " +
      "everything you wrote, show only the app's own labels, and block images. You can turn this off in Settings.",
    hosts: ["us.i.posthog.com", "us.posthog.com"],
    env: [
      "POSTHOG_KEY",
      "POSTHOG_HOST",
      "NEXT_PUBLIC_POSTHOG_KEY",
      "NEXT_PUBLIC_POSTHOG_HOST",
      "POSTHOG_PROJECT_ID",
      "POSTHOG_API_HOST",
      "POSTHOG_API_KEY",
    ],
  },
  {
    name: "Anthropic",
    does: "AI suggestions, such as reading a new item's title as you type it, and your daily greeting.",
    gets: "The text a suggestion is about, such as that title, a screenshot you paste, or what your greeting mentions.",
    hosts: ["api.anthropic.com"],
    env: ["ANTHROPIC_API_KEY"],
  },
  {
    name: "TypeSafe",
    does: "AI suggestions, such as a list's icon and what your greeting picks out.",
    gets: "The text a suggestion is about, such as a list's name or your items due today.",
    hosts: ["api.typesafe.ai"],
    env: ["TYPESAFE_API_KEY"],
  },
  {
    name: "Cloudflare",
    does: "Receives email you send to your Sidetrack address.",
    gets: "Those emails.",
    env: ["EMAIL_IN_DOMAIN", "EMAIL_IN_SECRET"],
  },
  {
    name: "Apple, Google or Mozilla",
    does: "Deliver notifications to your devices, depending on your browser.",
    gets: "Each notification's text.",
    env: ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"],
  },
  {
    name: "Apple iCloud",
    does: "Your calendar, if you connect it.",
    gets: "Your Apple ID and the app-specific password you give us, to read your events.",
    hosts: ["caldav.icloud.com"],
    env: ["CALENDAR_SECRET_KEY"],
  },
  {
    name: "GitHub",
    does: "Pull request updates, if you add a webhook.",
    gets: "Nothing from us: GitHub sends us each pull request's title, number and state.",
    hosts: ["api.github.com"],
  },
  {
    name: "Google",
    does: "Shows the icon of a list's website.",
    gets: "Your browser asks Google for the icon, so Google sees the site's address and your IP address.",
    hosts: ["www.google.com"],
  },
  {
    name: "here/now",
    does: "Counts visitors to the home page.",
    gets: "Your visit, from your browser, if you open the home page.",
    hosts: ["api.herenow.fyi", "herenow.fyi"],
  },
];
