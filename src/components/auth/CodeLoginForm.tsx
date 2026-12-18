"use client";

import { useActionState, useState } from "react";
import { loginWithCode, sendLoginCode } from "@/lib/auth/actions";
import { Field, FormAlert, SubmitButton } from "@/components/ui/form";

/**
 * Signing in with a code from your inbox.
 *
 * The default way in, because almost nobody here has a password: accounts
 * are made at the checkout, where asking somebody to invent one between
 * choosing a gyro and paying for it is how a basket gets abandoned.
 *
 * Two steps in one component, so the address typed in the first is still on
 * screen during the second — and so "wrong address, start again" is one tap
 * rather than a page back. The step is driven by whether a code has been
 * sent, which the action reports back, rather than by a route: a refresh
 * mid-way should put somebody back at the beginning rather than at a code
 * box with nothing behind it.
 */
export function CodeLoginForm({ next }: { next: string }) {
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);

  const [sendState, send, sending] = useActionState(sendLoginCode, undefined);
  const [codeState, submit, checking] = useActionState(loginWithCode, undefined);

  // The send action reports back rather than redirecting, so the second step
  // appears without losing what is on screen.
  const waiting = sentTo ?? (sendState?.values?.sent ? sendState.values.email : null);

  if (!waiting) {
    return (
      <form
        action={send}
        onSubmit={() => setSentTo(null)}
        className="flex flex-col gap-5"
        noValidate
      >
        <FormAlert error={sendState?.error} />
        <Field
          label="Email address"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="you@example.com"
          required
          autoFocus
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={sendState?.fieldErrors?.email}
          hint="We'll email you a six-digit code. No password needed."
        />
        <SubmitButton pending={sending} pendingLabel="Sending…">
          Email me a code
        </SubmitButton>
      </form>
    );
  }

  return (
    <form action={submit} className="flex flex-col gap-5" noValidate>
      <input type="hidden" name="next" value={next} />
      <input type="hidden" name="email" value={waiting} />

      <FormAlert
        error={codeState?.error}
        notice={codeState?.error ? undefined : `Code sent to ${waiting}.`}
      />

      <Field
        label="The six digits"
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        placeholder="123456"
        maxLength={6}
        required
        autoFocus
        error={codeState?.fieldErrors?.code}
        hint="It works for ten minutes."
      />

      <SubmitButton pending={checking} pendingLabel="Checking…">
        Sign in
      </SubmitButton>

      <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-center text-[13px] text-muted">
        <button
          type="button"
          onClick={() => {
            setSentTo(null);
            setEmail(waiting);
          }}
          className="text-gold underline-offset-4 hover:underline"
        >
          Use a different address
        </button>
        <span>Nothing arrived? Check spam, then ask again.</span>
      </div>
    </form>
  );
}
