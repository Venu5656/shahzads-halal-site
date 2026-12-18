"use client";

import { useActionState } from "react";
import { Field, FormAlert, SubmitButton } from "@/components/ui/form";
import { createLogin } from "@/lib/admin/people";

/**
 * Making a manager.
 *
 * One kind of account, because there is only one left. The shop floor is
 * not an account at all now — it taps a six-digit PIN in, which the manager
 * sets further down this page.
 *
 * The password is typed here and shown while typing, deliberately: whoever
 * is making this account has to pass it on, so hiding it behind dots helps
 * nobody and produces a password nobody can use. They change it to their
 * own through the ordinary forgot-password email.
 */
export function NewLoginForm() {
  const [state, action, pending] = useActionState(createLogin, undefined);

  const errors = state && !state.ok ? (state.fieldErrors ?? {}) : {};
  const values = state && !state.ok ? (state.values ?? {}) : {};

  return (
    <form action={action} className="flex flex-col gap-5">
      {state?.ok ? <FormAlert notice={state.notice} /> : null}
      {state && !state.ok && state.error ? <FormAlert error={state.error} /> : null}

      <input type="hidden" name="role" value="MANAGER" />

      <Field
        label="Name"
        name="name"
        defaultValue={values.name ?? ""}
        error={errors.name}
        autoComplete="off"
        placeholder="Full name"
      />

      <Field
        label="Email"
        name="email"
        type="email"
        defaultValue={values.email ?? ""}
        error={errors.email}
        autoComplete="off"
        hint="This is what they log in with, and where a forgotten password is reset."
      />

      <Field
        label="Phone"
        name="phone"
        type="tel"
        defaultValue={values.phone ?? ""}
        error={errors.phone}
        autoComplete="off"
        hint="Their own mobile. Every account has one — it is how a login can also be found."
      />

      <Field
        label="Password"
        name="password"
        // Not a password input: see the note at the top. Whoever makes this
        // has to pass it on, and autocomplete must not offer their own.
        type="text"
        error={errors.password}
        autoComplete="off"
        spellCheck={false}
        hint="Eight characters or more. Write it down now — it is not shown again."
      />

      <SubmitButton pending={pending} pendingLabel="Making it…">
        Create the manager
      </SubmitButton>
    </form>
  );
}
