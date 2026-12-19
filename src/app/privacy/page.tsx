import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LogoMark } from "@/components/LogoMark";
import { RETENTION } from "@/core/backup";
import { POLICY_UPDATED, VENDORS } from "@/lib/privacy";
import { showsPrivacyPolicy } from "@/app/site";

// Public, like the changelog (src/proxy.ts). sidetrack.it's alone: Jotmake's
// policy says nothing true about a copy someone else runs. privacy.test.ts
// fails when the code starts or stops sharing data in a way it doesn't cover.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: "What Sidetrack keeps about you, who it shares it with, and your rights.",
  alternates: { canonical: "/privacy" },
};

const EMAIL = "fred@fredrivett.com";

export default function PrivacyPage() {
  if (!showsPrivacyPolicy()) notFound();
  const mail = (
    <a href={`mailto:${EMAIL}`} className="underline underline-offset-2">
      {EMAIL}
    </a>
  );
  return (
    <div className="min-h-dvh bg-neutral-50 dark:bg-neutral-950">
      <header className="mx-auto flex w-full max-w-2xl items-center px-5 py-4 sm:px-8">
        <Link
          href="/"
          className="flex items-center gap-2 rounded-md font-semibold tracking-tight outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <LogoMark />
          Sidetrack
        </Link>
      </header>
      <main className="mx-auto max-w-2xl space-y-8 px-5 pb-16 pt-6 text-sm leading-6 sm:px-8 sm:pt-10 [&_h2]:mb-2 [&_h2]:text-base [&_h2]:font-semibold [&_li]:mt-1.5 [&_p+p]:mt-2 [&_ul+p]:mt-2 [&_ul]:list-disc [&_ul]:pl-5">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Privacy policy</h1>
          <p className="text-muted-foreground">Updated {POLICY_UPDATED}</p>
        </div>

        <section>
          <p>
            Sidetrack at sidetrack.it is run by Jotmake Limited, a company registered in England and Wales
            (14266840) at 1 Sopwith Crescent, Wickford SS11 8YU, United Kingdom. We decide how your personal
            data is used, so we&apos;re its controller under UK data protection law. For anything about your
            data, email {mail}.
          </p>
        </section>

        <section>
          <h2>What we keep</h2>
          <ul>
            <li>
              <strong>Your account:</strong> your email address, username, name, password (scrambled so we
              can&apos;t read it), photo and two-factor settings; the IP address and browser of each sign-in;
              and the devices, API keys and AI apps you connect.
            </li>
            <li>
              <strong>What you put in:</strong> lists, items, comments, images, notes on your day, email you
              send in, the calendar events you choose to include and pull requests you link. People you share
              a list or your day with see what&apos;s on it.
            </li>
            <li>
              <strong>Activity:</strong> a log of each change and who made it (you, an agent or an app), the
              changes an agent asked you to approve, the email we&apos;ve sent you, and how much each AI request
              used.
            </li>
            <li>
              <strong>Feedback:</strong> what you send with Send feedback, and crash reports you agree to send
              from the Mac app, become items on our own list.
            </li>
          </ul>
        </section>

        <section>
          <h2>Why we use it</h2>
          <p>
            To run Sidetrack for you, which is our contract with you; you need an email address to have an
            account. And to keep Sidetrack secure and working and make it better, with analytics, error
            reports and the activity log, which is our legitimate interest. You can turn analytics off.
          </p>
          <p>
            We don&apos;t sell your data or use it for ads, and we make no decisions about you by automated
            means that affect you legally or similarly.
          </p>
        </section>

        <section>
          <h2>Who we share it with</h2>
          <p>Only these providers, each under a contract that limits what they may do with it:</p>
          <ul>
            {VENDORS.map((v) => (
              <li key={v.name}>
                <strong>{v.name}:</strong> {v.does} <span className="text-muted-foreground">{v.gets}</span>
              </li>
            ))}
          </ul>
          <p>
            When you give a list a website, our server fetches that site&apos;s icon, so the site sees a request
            from us, not from you. An AI app you connect to Sidetrack reads and changes what you let it, under its own provider&apos;s
            terms. We&apos;ll also share data when the law requires it.
          </p>
        </section>

        <section>
          <h2>Outside the UK</h2>
          <p>
            Most of these providers are in the US, so your data goes there. It&apos;s protected by the UK-US
            data bridge where the provider has joined it, and otherwise by the UK&apos;s standard contract
            clauses.
          </p>
        </section>

        <section>
          <h2>Cookies</h2>
          <p>
            A cookie keeps you signed in, which Sidetrack needs to work. PostHog keeps an id in your browser
            for analytics; to turn that off, go to{" "}
            <Link href="/settings/profile#usage-analytics" className="underline underline-offset-2">
              Settings, Profile
            </Link>
            , on each browser you use.
          </p>
        </section>

        <section>
          <h2>How long we keep it</h2>
          <p>
            As long as you have an account. Ask us to delete it and we will within 30 days; it then leaves our
            backups within {RETENTION} days, as we keep only the last {RETENTION} daily ones.
          </p>
        </section>

        <section>
          <h2>Your rights</h2>
          <p>
            You can ask us for a copy of your data, to correct it, to delete it, to stop or limit how we use it,
            or to send it to you to take elsewhere. Email {mail} and we&apos;ll answer within a month. If
            you&apos;re unhappy with how we handle your data, you can complain to the Information
            Commissioner&apos;s Office at{" "}
            <a href="https://ico.org.uk/make-a-complaint/" className="underline underline-offset-2">
              ico.org.uk
            </a>
            .
          </p>
        </section>

        <section>
          <h2>Security</h2>
          <p>
            Everything travels encrypted. Passwords and API keys are stored scrambled, and calendar passwords
            encrypted.
          </p>
        </section>

        <section>
          <h2>Children</h2>
          <p>Sidetrack isn&apos;t for anyone under 13.</p>
        </section>

        <section>
          <h2>Changes</h2>
          <p>
            We update this page whenever any of this changes, and email you first when a change affects how we
            use your data.
          </p>
        </section>
      </main>
    </div>
  );
}
