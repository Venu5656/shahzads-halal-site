"use client";

import { useActionState, useState } from "react";
import { formatCents } from "@/lib/money";
import { payForOrder, type CheckoutState } from "@/lib/orders/checkout";
import { cutoutShadow } from "@/lib/menu/images";
import { OrderSummaryTable } from "@/components/order/OrderSummaryTable";
import { RewardMeter } from "@/components/order/RewardMeter";

export type CheckoutPreview = {
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
  pointsSpent: number;
  pointsAfter: number;
  pointsEarned: number;
  goodwillCents: number;
  isFree: boolean;
};

export type CheckoutLine = {
  id: string;
  name: string;
  /** The section. Belt and braces now that the names say "Chicken Gyro". */
  categoryName: string;
  imagePath: string;
  quantity: number;
  options: string[];
  note: string | null;
  lineTotalCents: number | null;
};

/**
 * The last screen before the money moves.
 *
 * **One column, at every width.** This was a two-column layout with the
 * order in a rail down the right, which reads well on a laptop and badly on
 * the thing people actually order from: stacked on a phone it became a
 * screen and a half of boxes, and the button that finishes the order was
 * below all of them. A phone layout that a desktop also gets is shorter for
 * everybody, and it is the same column the basket panel already is — so
 * going from basket to checkout no longer rearranges the furniture.
 *
 * Three things save the height. The shop and the time are one line each
 * rather than a table. The note is folded away behind a summary, because
 * almost nobody writes one and the ones who do will open it. And the order
 * itself is the compact card row the basket uses, without the steppers —
 * quantities change in the basket, and a stepper here invites somebody to
 * edit their order on the screen where the price has already been quoted.
 *
 * The reward toggle re-renders the whole breakdown from a preview the server
 * computed for both states, so ticking it is instant and needs no round trip
 * — but the server re-quotes from the database before charging anything, so
 * the preview can never become the price.
 */
export function CheckoutForm({
  lines,
  storeName,
  storeAddress,
  readyMinutes,
  withReward,
  withoutReward,
  rewardAvailable,
  rewardRefusal,
  pointsBalance,
  pointsEarning,
  signedIn,
  guestName,
  payLabel,
}: {
  lines: CheckoutLine[];
  storeName: string;
  storeAddress: string;
  readyMinutes: number;
  withReward: CheckoutPreview;
  withoutReward: CheckoutPreview;
  rewardAvailable: boolean;
  /** Only the refusals worth stating. Having too few points is not one. */
  rewardRefusal: string | null;
  pointsBalance: number;
  /** Points this order will add, which is what makes the meter encouraging. */
  pointsEarning: number;
  /** False for a guest, who gives their details on this form instead. */
  signedIn: boolean;
  /** Their name, when we already know it. */
  guestName: string;
  /** What the button says — Stripe, or the stand-in while keys are missing. */
  payLabel: string;
}) {
  const [state, action, pending] = useActionState(payForOrder, undefined);
  const [useReward, setUseReward] = useState(rewardAvailable);
  const [note, setNote] = useState("");

  const q = useReward && rewardAvailable ? withReward : withoutReward;

  /*
   * The form keeps what a guest typed across a failed submit.
   *
   * These are controlled inputs rather than `defaultValue`, because the
   * details survive two round trips: once when the server finds the address
   * already belongs to an account and asks for a code, and again if the
   * code is mistyped. Losing a name and a phone number at that point, on a
   * phone, is how an order ends up never placed.
   */
  const [guest, setGuest] = useState({ name: guestName, phone: "", email: "" });
  const [code, setCode] = useState("");

  /*
   * An error stops being true the moment the customer fixes it.
   *
   * `state` only changes when the form is submitted, so a field error from
   * the server outlives the mistake that caused it: somebody who forgot
   * their email address, was told so, and then typed one still had "Enter
   * your email address." sitting in red under a box that now holds an email
   * address. On a phone, in a queue, that reads as a form refusing what you
   * just gave it — and the people it happens to are the ones who are
   * already fumbling, which is to say the ones most likely to give up and
   * walk out. It is worse again when the address turns out to belong to an
   * account, because then the stale error sits directly above "we've
   * emailed you a six-digit code" and flatly contradicts it.
   *
   * Dismissals are remembered AGAINST the state object they answer, not in
   * a set of their own, so the next submit's verdict is never pre-silenced:
   * `state` is a fresh object every time the action returns, so a new
   * answer from the server clears every dismissal by construction. No
   * effect, nothing to reset, nothing to get out of step.
   */
  const [dismissed, setDismissed] = useState<{ answering: CheckoutState; fields: string[] }>({
    answering: undefined,
    fields: [],
  });

  const dismiss = (field: string) =>
    setDismissed((d) =>
      d.answering === state
        ? d.fields.includes(field)
          ? d
          : { answering: state, fields: [...d.fields, field] }
        : { answering: state, fields: [field] },
    );

  const fieldError = (name: string) => {
    if (dismissed.answering === state && dismissed.fields.includes(name)) return undefined;
    return state && "fieldErrors" in state ? state.fieldErrors?.[name] : undefined;
  };

  const codeStep = state && "step" in state && state.step === "code";

  /*
   * "Check your details below." is a pointer, so it goes when there is
   * nothing left below to point at. Errors that are not about a particular
   * field — a lockout, a card that was refused — are not pointers and stay.
   */
  const fieldErrorsShowing = (["name", "phone", "email"] as const).some((f) => fieldError(f));
  const summaryError =
    state && !state.ok && !codeStep && state.error
      ? "fieldErrors" in state && state.fieldErrors && !fieldErrorsShowing
        ? null
        : state.error
      : null;

  return (
    <form action={action} className="flex flex-col gap-4">
      {useReward && rewardAvailable && <input type="hidden" name="useReward" value="on" />}
      <input type="hidden" name="note" value={note} />

      {/* ------------------------------------------------------ who you are */}
      {!signedIn && (
        <section
          className="rounded-2xl border px-4 py-4"
          style={{ borderColor: "var(--line)", background: "rgb(242 236 228 / 0.035)" }}
        >
          <p className="kuro-label kuro-label-accent">Your details</p>
          <p className="mt-2 text-[12.5px]" style={{ color: "var(--muted)" }}>
            No password needed. We use these to call your name out and send the receipt.
          </p>

          <div className="mt-3.5 flex flex-col gap-2.5">
            <GuestField
              label="Name"
              name="guestName"
              autoComplete="name"
              placeholder="What we call out"
              value={guest.name}
              onChange={(v) => {
                setGuest((g) => ({ ...g, name: v }));
                dismiss("name");
              }}
              error={fieldError("name")}
              locked={codeStep}
            />
            <GuestField
              label="Mobile"
              name="guestPhone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="(732) 555-0123"
              value={guest.phone}
              onChange={(v) => {
                setGuest((g) => ({ ...g, phone: v }));
                dismiss("phone");
              }}
              error={fieldError("phone")}
              locked={codeStep}
            />
            <GuestField
              label="Email"
              name="guestEmail"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={guest.email}
              onChange={(v) => {
                setGuest((g) => ({ ...g, email: v }));
                dismiss("email");
              }}
              error={fieldError("email")}
              locked={codeStep}
            />
          </div>

          {codeStep ? (
            /*
             * These details already belong to an account, so the order is
             * held until somebody proves they can read its inbox. Said as a
             * welcome back rather than as a refusal, because that is what it
             * is — and because the alternative, handing over a stranger's
             * points balance to anybody who can type their email, is not an
             * alternative.
             */
            <div
              className="mt-4 rounded-xl border p-4"
              style={{ borderColor: "var(--accent)", background: "rgb(226 58 47 / 0.07)" }}
            >
              <p className="text-[14.5px] font-semibold">You&rsquo;ve ordered with us before</p>
              <p className="mt-1 text-[13px]" style={{ color: "var(--muted)" }}>
                We&rsquo;ve emailed a six-digit code to {state.maskedEmail}. Pop it in and your
                points come with you.
              </p>
              <input
                name="code"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                aria-label="The six-digit code we emailed you"
                placeholder="123456"
                className="mt-3 w-full rounded-xl border px-4 py-3 text-center text-[22px] font-bold tracking-[0.4em] tabular-nums"
                style={{ borderColor: "var(--line-strong)", background: "transparent" }}
              />
              {state.error && (
                <p role="alert" className="mt-2 text-[13px] font-semibold" style={{ color: "var(--accent)" }}>
                  {state.error}
                </p>
              )}
            </div>
          ) : null}
        </section>
      )}

      {/* ------------------------------------------------- where and when */}
      <section
        className="rounded-2xl border px-4 py-3.5"
        style={{ borderColor: "var(--line)", background: "rgb(242 236 228 / 0.035)" }}
      >
        <div className="flex items-baseline justify-between gap-4">
          <span className="text-[13px]" style={{ color: "var(--muted)" }}>
            Collecting from
          </span>
          <span className="text-right text-[14.5px] font-semibold">{storeName}</span>
        </div>
        <div className="mt-1.5 flex items-baseline justify-between gap-4">
          <span className="shrink-0 text-[13px]" style={{ color: "var(--muted)" }}>
            Ready
          </span>
          <span className="text-right text-[13px]" style={{ color: "var(--muted)" }}>
            About {readyMinutes} min once accepted
          </span>
        </div>
        <p className="mt-2 text-[12.5px] leading-snug" style={{ color: "var(--muted-dim)" }}>
          {storeAddress} · we&rsquo;ll email you when the kitchen accepts it.
        </p>
      </section>

      {/* ------------------------------------------------------- the food */}
      <ul className="flex flex-col gap-2.5">
        {lines.map((line) => (
          <li
            key={line.id}
            className="flex items-center gap-3 rounded-2xl border p-3"
            style={{ borderColor: "var(--line)", background: "rgb(242 236 228 / 0.035)" }}
          >
            <div
              className="grid size-[52px] shrink-0 place-items-center rounded-xl"
              style={{ background: "rgb(242 236 228 / 0.05)" }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={line.imagePath}
                alt=""
                className={`size-full object-contain p-1 ${cutoutShadow(line.imagePath, "sm")}`}
              />
            </div>

            <div className="min-w-0 flex-1">
              <p className="text-[15px] leading-tight font-semibold">
                <span style={{ color: "var(--muted)" }}>{line.quantity}×</span> {line.name}
              </p>
              {line.options.length > 0 && (
                <p
                  className="mt-0.5 line-clamp-1 text-[12.5px] leading-snug"
                  style={{ color: "var(--muted)" }}
                >
                  {line.options.join(" · ")}
                </p>
              )}
              {line.note && (
                <p
                  className="mt-0.5 line-clamp-1 text-[12.5px] italic"
                  style={{ color: "var(--muted-dim)" }}
                >
                  &ldquo;{line.note}&rdquo;
                </p>
              )}
            </div>

            <p className="shrink-0 text-[15px] font-semibold tabular-nums">
              {line.lineTotalCents === null ? "—" : formatCents(line.lineTotalCents)}
            </p>
          </li>
        ))}
      </ul>

      {/* ----------------------------------------------------- the reward */}
      {rewardAvailable ? (
        <label
          className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border py-2.5 pr-2.5 pl-4"
          style={{
            borderColor: useReward ? "var(--accent)" : "var(--line)",
            background: useReward ? "rgb(226 58 47 / 0.07)" : "rgb(242 236 228 / 0.035)",
          }}
        >
          <span className="flex min-w-0 items-center gap-3">
            <input
              type="checkbox"
              checked={useReward}
              onChange={(e) => setUseReward(e.target.checked)}
              className="h-5 w-5 shrink-0 accent-[var(--accent)]"
            />
            <span className="min-w-0">
              <span className="block text-[14.5px] font-semibold">
                Reward — {formatCents(withReward.discountCents)} off
              </span>
              <span className="block text-[12.5px]" style={{ color: "var(--muted)" }}>
                Spends {withReward.pointsSpent} points
                {withReward.pointsAfter > 0 && `, ${withReward.pointsAfter} stay on your account`}
              </span>
            </span>
          </span>
          {/* Borrowed from a promo-code field, and doing the same work: a
              discount somebody is not sure has applied is one they will ring
              up about. The basket shows the unlit version of this row. */}
          <span
            aria-hidden="true"
            className="shrink-0 rounded-full px-3 py-1.5 text-[12px] font-bold whitespace-nowrap"
            style={
              useReward
                ? { background: "var(--accent-ink)", color: "#fff" }
                : { background: "rgb(242 236 228 / 0.07)", color: "var(--muted)" }
            }
          >
            {useReward ? "Applied" : "Tap to use"}
          </span>
        </label>
      ) : rewardRefusal ? (
        <p
          className="rounded-2xl border px-4 py-3 text-[13px]"
          style={{ borderColor: "var(--line)", color: "var(--muted)" }}
        >
          {rewardRefusal}
        </p>
      ) : (
        /* Not enough points yet — which is every new customer, so this says
           how far along they are rather than what they lack. */
        <div
          className="rounded-2xl border px-4 py-3.5"
          style={{ borderColor: "var(--line)", background: "rgb(242 236 228 / 0.035)" }}
        >
          <RewardMeter balance={pointsBalance} earning={pointsEarning} compact />
        </div>
      )}

      {/* Folded away. Almost nobody writes one, and on a phone an empty box
          three lines tall pushed the total off the screen. */}
      <details className="group">
        <summary
          className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-[14px] [&::-webkit-details-marker]:hidden"
          style={{ borderColor: "var(--line)", background: "rgb(242 236 228 / 0.035)" }}
        >
          <span style={{ color: note ? "var(--ink)" : "var(--muted)" }}>
            {note ? "Note for the kitchen added" : "Anything the kitchen should know?"}
          </span>
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            className="size-4 shrink-0 transition-transform group-open:rotate-180"
            style={{ color: "var(--muted)" }}
          >
            <path d="M6 9l6 6 6-6" />
          </svg>
        </summary>
        <textarea
          aria-label="Anything the kitchen should know?"
          rows={2}
          maxLength={300}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Ring when you're outside…"
          className="mt-2 w-full rounded-2xl border px-4 py-3 text-[15px]"
          style={{ borderColor: "var(--line)", background: "transparent" }}
        />
      </details>

      {/* ------------------------------------------------------ the money */}
      <section
        className="rounded-2xl border px-4 py-4"
        style={{ borderColor: "var(--line-strong)", background: "var(--bg-panel)" }}
      >
        <OrderSummaryTable figures={q} />
      </section>

      {q.pointsEarned > 0 && (
        <p className="-mt-1 text-[13px]" style={{ color: "var(--muted)" }}>
          You&rsquo;ll earn {q.pointsEarned} points on this order.
        </p>
      )}

      {q.isFree && (
        <p
          className="rounded-2xl px-4 py-3 text-[13.5px]"
          style={{ background: "rgb(226 58 47 / 0.12)" }}
        >
          Your reward covers the whole order, so there&rsquo;s nothing to pay. It still goes to the
          kitchen the same way.
        </p>
      )}

      {summaryError && (
        <p role="alert" className="text-[14px] font-semibold" style={{ color: "var(--accent)" }}>
          {summaryError}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="kuro-cta w-full justify-center !py-4 !text-[16px] disabled:opacity-50"
      >
        {pending
          ? "One moment…"
          : codeStep
            ? "Check the code and pay"
            : q.isFree
              ? "Place the order"
              : payLabel}
      </button>

      <p className="text-center text-[12px]" style={{ color: "var(--muted-dim)" }}>
        Collection orders aren&rsquo;t refunded online. If something is wrong, call the shop.
      </p>
    </form>
  );
}

/**
 * One labelled box on the guest block.
 *
 * Its own component because there are three of them and they have to agree
 * about where the error sits — under the field it belongs to, not collected
 * at the top where somebody has to work out which one is wrong.
 */
function GuestField({
  label,
  name,
  value,
  onChange,
  error,
  locked,
  ...input
}: {
  label: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  /**
   * Settled, while the code is being checked — read-only rather than
   * disabled. A disabled input is not submitted, so disabling these three
   * sent the next submit up with no name, no number and no address: the
   * server rejected it, the code box vanished, and the customer was back at
   * the start with three errors and no idea why.
   */
  locked?: boolean;
  // The native handlers this component owns are kept off the spread, or
  // `onChange` arrives typed two ways at once.
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange" | "value" | "name" | "readOnly">) {
  return (
    <label className="block">
      <span className="block text-[12.5px]" style={{ color: "var(--muted)" }}>
        {label}
      </span>
      <input
        {...input}
        name={name}
        value={value}
        readOnly={locked}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded-xl border px-3.5 py-2.5 text-[15px]"
        style={{
          borderColor: error ? "var(--accent)" : "var(--line-strong)",
          background: "transparent",
          opacity: locked ? 0.6 : 1,
        }}
      />
      {error && (
        <span className="mt-1 block text-[12.5px] font-semibold" style={{ color: "var(--accent)" }}>
          {error}
        </span>
      )}
    </label>
  );
}
