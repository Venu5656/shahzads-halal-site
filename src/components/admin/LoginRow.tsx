"use client";

import { useActionState, useState } from "react";
import { FormAlert } from "@/components/ui/form";
import { setLoginDisabled } from "@/lib/admin/people";

export type LoginSummary = {
  id: string;
  name: string;
  email: string;
  role: "MANAGER";
  disabledAt: string | null;
  lastLoginAt: string | null;
};

/**
 * One manager, and the one thing ever done to one from here.
 *
 * There is no "new password" button. A manager who has forgotten theirs
 * uses the ordinary forgot-password email, which proves the inbox first —
 * an admin button that sets somebody else's password is a second way into
 * their account and proves nothing.
 *
 * Switching off is behind a second tap. It signs somebody out of the back
 * office mid-shift, and a confirm() dialog gets dismissed by muscle memory.
 */
export function LoginRow({ login }: { login: LoginSummary }) {
  const [state, action, pending] = useActionState(setLoginDisabled, undefined);
  const [confirmOff, setConfirmOff] = useState(false);

  const off = login.disabledAt !== null;

  return (
    <li
      className="rounded-xl border p-4"
      style={{ borderColor: off ? "var(--line)" : "var(--line-strong)", opacity: off ? 0.72 : 1 }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[16px] font-semibold">
            {login.name}
            <span
              className="ml-2 rounded-full px-2 py-0.5 text-[12px] font-semibold"
              style={{ background: "rgb(245 181 61 / 0.18)" }}
            >
              manager
            </span>
            {off && (
              <span
                className="ml-2 rounded-full border px-2 py-0.5 text-[12px] font-semibold"
                style={{ borderColor: "var(--line-strong)" }}
              >
                switched off
              </span>
            )}
          </p>
          <p className="mt-1 truncate text-[14px] opacity-70">{login.email}</p>
          <p className="mt-0.5 text-[13px] opacity-60">
            {login.lastLoginAt
              ? `Last signed in ${new Date(login.lastLoginAt).toLocaleString("en-US", {
                  timeZone: "America/New_York",
                  dateStyle: "medium",
                  timeStyle: "short",
                })}`
              : "Has never signed in"}
          </p>
        </div>

        <div className="flex-none">
          {off ? (
            <form action={action}>
              <input type="hidden" name="userId" value={login.id} />
              <input type="hidden" name="disable" value="0" />
              <button
                type="submit"
                disabled={pending}
                className="rounded-lg border px-3 py-1.5 text-[13px] font-semibold disabled:opacity-60"
                style={{ borderColor: "var(--line-strong)" }}
              >
                {pending ? "Working…" : "Switch back on"}
              </button>
            </form>
          ) : confirmOff ? (
            <form action={action} className="flex gap-2">
              <input type="hidden" name="userId" value={login.id} />
              <input type="hidden" name="disable" value="1" />
              <button
                type="submit"
                disabled={pending}
                className="rounded-lg px-3 py-1.5 text-[13px] font-bold text-white disabled:opacity-60"
                style={{ background: "var(--accent)" }}
              >
                {pending ? "Working…" : "Yes, switch it off"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmOff(false)}
                className="rounded-lg border px-3 py-1.5 text-[13px]"
                style={{ borderColor: "var(--line-strong)" }}
              >
                No
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmOff(true)}
              className="rounded-lg border px-3 py-1.5 text-[13px] font-semibold"
              style={{ borderColor: "var(--line-strong)", color: "var(--accent)" }}
            >
              Switch off
            </button>
          )}
        </div>
      </div>

      {confirmOff && !off && (
        <p className="mt-3 text-[13px] opacity-75">
          Signs them out of the back office straight away. Everything they did stays on the record,
          and you can switch them back on.
        </p>
      )}

      {state ? (
        <div className="mt-3">
          {state.ok ? <FormAlert notice={state.notice} /> : <FormAlert error={state.error} />}
        </div>
      ) : null}
    </li>
  );
}
