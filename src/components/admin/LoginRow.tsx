"use client";

import { useActionState, useState } from "react";
import { FormAlert } from "@/components/ui/form";
import { resetLoginPassword, setLoginDisabled } from "@/lib/admin/people";

export type LoginSummary = {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: "STAFF" | "MANAGER" | "OWNER";
  shopName: string | null;
  disabledAt: string | null;
  lastLoginAt: string | null;
};

/**
 * One login, and the two things that are ever done to one.
 *
 * Both are behind a second tap. Switching off the shop login on a Friday
 * night is the kind of mistake that is noticed by a queue of people, and a
 * password reset signs the counter's tablet out mid-service, so neither is a
 * button you can brush past. Nothing here is a confirm() dialog either —
 * those get dismissed by muscle memory.
 */
export function LoginRow({ login }: { login: LoginSummary }) {
  const [resetState, resetAction, resetting] = useActionState(resetLoginPassword, undefined);
  const [toggleState, toggleAction, toggling] = useActionState(setLoginDisabled, undefined);
  const [showReset, setShowReset] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);

  const off = login.disabledAt !== null;
  const state = resetState ?? toggleState;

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
              style={{
                background:
                  login.role === "MANAGER" ? "rgb(245 181 61 / 0.18)" : "rgb(226 58 47 / 0.14)",
              }}
            >
              {login.role === "MANAGER" ? "manager" : (login.shopName ?? "no shop")}
            </span>
            {off && (
              <span className="ml-2 rounded-full border px-2 py-0.5 text-[12px] font-semibold"
                style={{ borderColor: "var(--line-strong)" }}>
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

        <div className="flex flex-none flex-col items-stretch gap-2">
          {!off && (
            <button
              type="button"
              onClick={() => {
                setShowReset((v) => !v);
                setConfirmOff(false);
              }}
              className="rounded-lg border px-3 py-1.5 text-[13px] font-semibold"
              style={{ borderColor: "var(--line-strong)" }}
            >
              {showReset ? "Never mind" : "New password"}
            </button>
          )}

          {off ? (
            <form action={toggleAction}>
              <input type="hidden" name="userId" value={login.id} />
              <input type="hidden" name="disable" value="0" />
              <button
                type="submit"
                disabled={toggling}
                className="w-full rounded-lg border px-3 py-1.5 text-[13px] font-semibold disabled:opacity-60"
                style={{ borderColor: "var(--line-strong)" }}
              >
                {toggling ? "Working…" : "Switch back on"}
              </button>
            </form>
          ) : confirmOff ? (
            <form action={toggleAction} className="flex gap-2">
              <input type="hidden" name="userId" value={login.id} />
              <input type="hidden" name="disable" value="1" />
              <button
                type="submit"
                disabled={toggling}
                className="rounded-lg px-3 py-1.5 text-[13px] font-bold text-white disabled:opacity-60"
                style={{ background: "var(--accent)" }}
              >
                {toggling ? "Working…" : "Yes, switch it off"}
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
              onClick={() => {
                setConfirmOff(true);
                setShowReset(false);
              }}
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
          Signs this login out everywhere straight away, including a tablet open on the counter.
          Its past orders stay exactly as they are, and you can switch it back on.
        </p>
      )}

      {showReset && !off && (
        <form action={resetAction} className="mt-3 flex flex-wrap items-end gap-2">
          <input type="hidden" name="userId" value={login.id} />
          <div className="min-w-[200px] flex-1">
            <label
              htmlFor={`pw-${login.id}`}
              className="text-[13px] font-bold uppercase tracking-[0.14em] text-muted"
            >
              New password
            </label>
            <input
              id={`pw-${login.id}`}
              name="password"
              // Readable on purpose — it has to be passed on to the shop.
              type="text"
              autoComplete="off"
              spellCheck={false}
              required
              minLength={8}
              className="mt-1.5 h-12 w-full rounded-xl border border-line bg-ink px-3 text-[16px] text-cream outline-none focus:border-gold"
            />
          </div>
          <button
            type="submit"
            disabled={resetting}
            className="h-12 rounded-xl px-4 text-[14px] font-bold text-white disabled:opacity-60"
            style={{ background: "var(--accent)" }}
          >
            {resetting ? "Changing…" : "Change it"}
          </button>
          <p className="w-full text-[13px] opacity-70">
            Every device on this login is signed out, so whoever is on shift will have to type the
            new one.
          </p>
        </form>
      )}

      {state ? (
        <div className="mt-3">
          {state.ok ? <FormAlert notice={state.notice} /> : <FormAlert error={state.error} />}
        </div>
      ) : null}
    </li>
  );
}
