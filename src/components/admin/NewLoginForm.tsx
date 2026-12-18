"use client";

import { useActionState, useState } from "react";
import { Field, FormAlert, SubmitButton } from "@/components/ui/form";
import { createLogin } from "@/lib/admin/people";

export type ShopChoice = { slug: string; name: string; phone: string | null };

/**
 * Making a login.
 *
 * Two kinds, and the form changes shape between them because they are not the
 * same thing:
 *
 *   * **A shop login** is shared. A tablet on the counter that whoever is on
 *     shift uses, pinned to one shop, seeing only that shop's orders. It
 *     needs a shop, and the shop's own phone number is the honest thing to
 *     put on it — so it is filled in where we know it.
 *   * **A manager** is a person. Their own address, their own number, the
 *     whole back office.
 *
 * The password is typed here and shown while typing, deliberately: whoever is
 * making this login has to read it out or write it down for somebody else, so
 * hiding it behind dots helps nobody and produces a password nobody can use.
 */
export function NewLoginForm({
  shops,
  canMakeManagers,
}: {
  shops: ShopChoice[];
  canMakeManagers: boolean;
}) {
  const [state, action, pending] = useActionState(createLogin, undefined);
  const [role, setRole] = useState<"STAFF" | "MANAGER">("STAFF");
  const [shop, setShop] = useState(shops[0]?.slug ?? "");

  const errors = state && !state.ok ? (state.fieldErrors ?? {}) : {};
  const values = state && !state.ok ? (state.values ?? {}) : {};
  const chosen = shops.find((s) => s.slug === shop);

  return (
    <form action={action} className="flex flex-col gap-5">
      {state?.ok ? <FormAlert notice={state.notice} /> : null}
      {state && !state.ok && state.error ? <FormAlert error={state.error} /> : null}

      {canMakeManagers ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="text-[13px] font-bold uppercase tracking-[0.14em] text-muted">
            What kind
          </legend>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["STAFF", "A shop login", "The tablet on the counter"],
                ["MANAGER", "A manager", "The whole back office"],
              ] as const
            ).map(([value, label, hint]) => (
              <label
                key={value}
                className="flex-1 cursor-pointer rounded-2xl border px-4 py-3 transition-colors"
                style={{
                  borderColor: role === value ? "var(--accent)" : "var(--line)",
                  background: role === value ? "rgb(226 58 47 / 0.12)" : "transparent",
                }}
              >
                <input
                  type="radio"
                  name="role"
                  value={value}
                  checked={role === value}
                  onChange={() => setRole(value)}
                  className="sr-only"
                />
                <span className="block text-[15px] font-semibold">{label}</span>
                <span className="mt-0.5 block text-[13px] opacity-60">{hint}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : (
        // A manager may only make shop logins, so there is nothing to choose.
        <input type="hidden" name="role" value="STAFF" />
      )}

      {role === "STAFF" ? (
        <div className="flex flex-col gap-2">
          <label
            htmlFor="f-storeSlug"
            className="text-[13px] font-bold uppercase tracking-[0.14em] text-muted"
          >
            Which shop
          </label>
          <select
            id="f-storeSlug"
            name="storeSlug"
            value={shop}
            onChange={(e) => setShop(e.target.value)}
            className="h-14 w-full rounded-2xl border border-line bg-ink px-4 text-[17px] text-cream outline-none focus:border-gold"
          >
            {shops.map((s) => (
              <option key={s.slug} value={s.slug}>
                {s.name}
              </option>
            ))}
          </select>
          {errors.storeSlug ? (
            <p role="alert" className="text-sm font-medium text-brand-2">
              {errors.storeSlug}
            </p>
          ) : (
            <p className="text-sm text-muted">
              This login sees that shop&rsquo;s orders and nothing else — not prices, not the
              dashboard, not another shop.
            </p>
          )}
        </div>
      ) : (
        // Carried even when hidden, so switching back and forth does not post
        // a shop on a manager. The server refuses one anyway.
        <input type="hidden" name="storeSlug" value="" />
      )}

      <Field
        label="Name"
        name="name"
        defaultValue={values.name ?? ""}
        error={errors.name}
        autoComplete="off"
        placeholder={role === "STAFF" ? "New Brunswick counter" : "Full name"}
        hint={
          role === "STAFF"
            ? "Whatever the kitchen calls this tablet. It shows on orders this login accepts."
            : undefined
        }
      />

      <Field
        label="Email"
        name="email"
        type="email"
        defaultValue={values.email ?? ""}
        error={errors.email}
        autoComplete="off"
        hint={
          role === "STAFF"
            ? "Where a password reset would go. The shop's own address is fine."
            : "This is what they log in with."
        }
      />

      <Field
        label="Phone"
        name="phone"
        type="tel"
        // Prefilled from stores.ts where we have it, because a shared login
        // has no mobile of its own and the shop's own number is the truthful
        // answer. Every account needs one — it is a unique column.
        defaultValue={values.phone ?? (role === "STAFF" ? (chosen?.phone ?? "") : "")}
        key={`phone-${role}-${shop}`}
        error={errors.phone}
        autoComplete="off"
        hint="Needed because every account has one. The shop's own number works."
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
        {role === "STAFF" ? "Create the shop login" : "Create the manager"}
      </SubmitButton>
    </form>
  );
}
