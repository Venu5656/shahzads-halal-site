import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth/AuthCard";
import { LoginForm } from "@/components/auth/LoginForm";
import { CodeLoginForm } from "@/components/auth/CodeLoginForm";
import { FormAlert } from "@/components/ui/form";
import { getCurrentUser, homeFor } from "@/lib/auth/dal";
import { safeNextPath } from "@/lib/auth/redirect";

export const metadata: Metadata = { title: "Log in · Shahzad's Halal Food" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; signedOut?: string; reset?: string; password?: string }>;
}) {
  const params = await searchParams;

  /*
   * No `?next=` means "wherever this person belongs", not "/admin".
   *
   * The fallback used to be the manager area, from when the only reason to
   * sign in was to edit the menu. It is now mostly customers signing in on
   * the way to a checkout, and one arriving at a bare /login — from the
   * header, or a bookmark — was being sent to a screen their role cannot
   * open. Empty here, so the login action decides from the role it has just
   * loaded.
   */
  const next = safeNextPath(params.next, "");

  // Staff and the owner have passwords; customers mostly do not.
  const withPassword = params.password === "1";

  const signedIn = await getCurrentUser();
  if (signedIn) redirect(next || homeFor(signedIn.role));

  return (
    <>
      <AuthCard
        eyebrow="Welcome back"
        title="Log"
        accent="in."
        intro={
          withPassword
            ? "Your email address — or your mobile number — and your password."
            : "Your email address. We'll send a code — there's no password to remember."
        }
      >
        {params.signedOut === "all" ? (
          <div className="mb-5">
            <FormAlert notice="You're signed out on every device." />
          </div>
        ) : null}
        {params.reset === "1" ? (
          <div className="mb-5">
            <FormAlert notice="Password changed. Log in with your new one." />
          </div>
        ) : null}
        {/*
          * The code is the default and the password is the door beside it.
          *
          * Almost every account here is made at the checkout and never has a
          * password set, so leading with one asks most customers for
          * something they do not have. Managers and the owner do have one,
          * and they get to it in a tap.
          *
          * The shop floor is not here at all: it taps its shop's PIN into
          * /kitchen and has no account to sign in to.
          */}
        {withPassword ? <LoginForm next={next} /> : <CodeLoginForm next={next} />}

        <p className="mt-6 text-center text-[13px] text-muted">
          {withPassword ? (
            <>
              No password?{" "}
              <Link
                href={next ? `/login?next=${encodeURIComponent(next)}` : "/login"}
                className="text-gold underline-offset-4 hover:underline"
              >
                Email me a code instead
              </Link>
            </>
          ) : (
            <>
              Manager?{" "}
              <Link
                href={
                  next
                    ? `/login?password=1&next=${encodeURIComponent(next)}`
                    : "/login?password=1"
                }
                className="text-gold underline-offset-4 hover:underline"
              >
                Use a password
              </Link>
            </>
          )}
        </p>
      </AuthCard>
    </>
  );
}
