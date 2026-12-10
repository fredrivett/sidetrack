import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { FoundingTicket } from "@/components/FoundingTicket";
import { LoginForm } from "@/components/LoginForm";
import { showsPrivacyPolicy } from "@/app/site";
import { sanitizeNext } from "@/lib/safe-next";
import { isOAuthRequest } from "@/auth/oauth-request";
import { getCurrentSession } from "@/auth/session";
import { isSignUpOpen } from "@/auth/signup";
import { getDb } from "@/core/db";
import { nextUserNumber } from "@/core/users";
import { getEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{
    next?: string | string[];
    mode?: string | string[];
    sig?: string | string[];
  }>;
}) {
  const session = await getCurrentSession();
  const params = await searchParams;
  const { next, mode } = params;
  const safeNext = sanitizeNext(next);
  // An app's OAuth request lands here signed in only when it asks to sign in
  // again (prompt=login), so it stays to sign in instead of leaving.
  if (session && !isOAuthRequest(params)) redirect(safeNext);

  const allowSignUp = isSignUpOpen();

  return (
    // ?mode=sign-up, as the landing page links, opens on signup.
    <LoginForm
      allowSignUp={allowSignUp}
      initialMode={allowSignUp && mode === "sign-up" ? "sign-up" : "sign-in"}
      next={safeNext}
      privacyPolicy={showsPrivacyPolicy()}
      signUpAbove={
        allowSignUp && getEnv().FOUNDING_SEATS ? (
          <FoundingTicket next={nextUserNumber(getDb().db)} />
        ) : undefined
      }
    />
  );
}
