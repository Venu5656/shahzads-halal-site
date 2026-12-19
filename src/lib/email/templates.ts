import "server-only";
import type { Mail } from "./mailer";
import { allShopsContactLines } from "@/lib/stores";

/**
 * The transactional emails, in the restaurant's voice and colours.
 *
 * Both are written text-first: plenty of people read mail as plain text, and
 * spam filters treat an HTML-only message with suspicion. The HTML is
 * deliberately plain — table-free, inline styles, no images, no web fonts —
 * because that is what survives Gmail, Outlook and the rest intact.
 */

const BRAND = {
  bg: "#0d0907",
  card: "#1b140f",
  cream: "#f6ecdc",
  muted: "#b3a393",
  red: "#e23a2f",
  gold: "#f5b53d",
  line: "rgba(246,236,220,.14)",
};

const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

function shell(options: {
  heading: string;
  body: string[];
  buttonLabel: string;
  url: string;
  footnote: string;
  /**
   * Markup between the paragraphs and the button — the itemised receipt, for
   * the order emails. Already escaped by its caller: everything that reaches
   * it goes through `escapeHtml` there, because item names and option names
   * are typed by the owner in the manager.
   */
  extra?: string;
  /**
   * The address and phone in the footer.
   *
   * Defaults to every shop, which is right for anything that is not about
   * one of them — an offer goes to the whole list, and a login code is
   * about an inbox, not a counter. The order emails pass the shop that is
   * cooking the order instead, because a receipt that names the wrong
   * town reads as somebody else's charge.
   */
  contact?: string;
}): string {
  const paragraphs = options.body
    .map(
      (line) =>
        `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:${BRAND.cream}">${escapeHtml(line)}</p>`,
    )
    .join("");

  return `<!doctype html>
<html lang="en">
<body style="margin:0;padding:32px 16px;background:${BRAND.bg};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif">
  <div style="max-width:520px;margin:0 auto;background:${BRAND.card};border:1px solid ${BRAND.line};border-radius:18px;padding:36px 32px">
    <div style="font-size:13px;font-weight:700;letter-spacing:.24em;text-transform:uppercase;color:${BRAND.gold};margin-bottom:22px">Shahzad's Halal Food</div>
    <h1 style="margin:0 0 20px;font-size:26px;line-height:1.25;color:${BRAND.cream}">${escapeHtml(options.heading)}</h1>
    ${paragraphs}
    ${options.extra ?? ""}
    <p style="margin:28px 0">
      <a href="${options.url}" style="display:inline-block;padding:15px 28px;border-radius:999px;background:${BRAND.red};color:#ffffff;font-weight:700;font-size:16px;text-decoration:none">${escapeHtml(options.buttonLabel)}</a>
    </p>
    <p style="margin:0 0 8px;font-size:13px;line-height:1.6;color:${BRAND.muted}">Or paste this into your browser:</p>
    <p style="margin:0 0 24px;font-size:13px;line-height:1.6;color:${BRAND.muted};word-break:break-all">${options.url}</p>
    <p style="margin:0;padding-top:20px;border-top:1px solid ${BRAND.line};font-size:13px;line-height:1.6;color:${BRAND.muted}">${escapeHtml(options.footnote)}</p>
    <p style="margin:16px 0 0;font-size:12px;line-height:1.6;color:${BRAND.muted}">${(options.contact ? [options.contact] : allShopsContactLines()).map(escapeHtml).join("<br>")}</p>
  </div>
</body>
</html>`;
}

export function verificationEmail(options: {
  to: string;
  name: string;
  url: string;
  hours: number;
}): Mail {
  const body = [
    `Hi ${options.name}, thanks for signing up.`,
    "Confirm this address and your account is ready to order from.",
  ];
  return {
    to: options.to,
    tag: "verify",
    subject: "Confirm your email — Shahzad's Halal Food",
    text: [
      `Hi ${options.name}, thanks for signing up at Shahzad's Halal Food.`,
      "",
      "Confirm your email address by opening this link:",
      options.url,
      "",
      `The link works for ${options.hours} hours and can only be used once.`,
      "If you didn't sign up, you can ignore this — no account will be used.",
      "",
      "Shahzad's Halal Food",
      allShopsContactLines().join("\n"),
    ].join("\n"),
    html: shell({
      heading: "Confirm your email",
      body,
      buttonLabel: "Confirm my email",
      url: options.url,
      footnote: `The link works for ${options.hours} hours and can only be used once. If you didn't sign up, ignore this email — no account will be used.`,
    }),
  };
}

/**
 * A code, not a link.
 *
 * Most customers here never set a password — their account was made at the
 * checkout — so this is how they get back in, and it is read off a
 * notification and typed into a box on the same phone. A link would mean
 * leaving the page they are standing on, losing the basket they built, and
 * finishing in whatever browser the mail app decided to open.
 *
 * So it has its own markup rather than the shared shell: the shell is built
 * around a button, and the thing to look at here is six digits. They are set
 * large, spaced, and repeated in the subject line, because plenty of people
 * read the code off the notification and never open the mail at all.
 */
export function loginCodeEmail(options: {
  to: string;
  name: string;
  code: string;
  minutes: number;
}): Mail {
  const spaced = `${options.code.slice(0, 3)} ${options.code.slice(3)}`;
  const footnote = `The code works for ${options.minutes} minutes and only once. If you did not ask to sign in, ignore this email — nobody can get into your account without the code.`;

  return {
    to: options.to,
    tag: "login-code",
    subject: `${options.code} is your sign-in code — Shahzad's Halal Food`,
    text: [
      `Hi ${options.name},`,
      "",
      `Your sign-in code is ${options.code}`,
      "",
      footnote,
      "",
      "Shahzad's Halal Food",
      allShopsContactLines().join("\n"),
    ].join("\n"),
    html: `<!doctype html>
<html lang="en">
<body style="margin:0;padding:32px 16px;background:${BRAND.bg};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif">
  <div style="max-width:520px;margin:0 auto;background:${BRAND.card};border:1px solid ${BRAND.line};border-radius:18px;padding:36px 32px">
    <div style="font-size:13px;font-weight:700;letter-spacing:.24em;text-transform:uppercase;color:${BRAND.gold};margin-bottom:22px">Shahzad's Halal Food</div>
    <h1 style="margin:0 0 20px;font-size:26px;line-height:1.25;color:${BRAND.cream}">Your sign-in code</h1>
    <p style="margin:0 0 20px;font-size:16px;line-height:1.6;color:${BRAND.cream}">Hi ${escapeHtml(options.name)}, type this back into the page you left open.</p>
    <p style="margin:0 0 28px;padding:20px 24px;background:${BRAND.bg};border:1px solid ${BRAND.line};border-radius:14px;text-align:center;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:34px;font-weight:700;letter-spacing:.18em;color:${BRAND.cream}">${escapeHtml(spaced)}</p>
    <p style="margin:0;padding-top:20px;border-top:1px solid ${BRAND.line};font-size:13px;line-height:1.6;color:${BRAND.muted}">${escapeHtml(footnote)}</p>
    <p style="margin:16px 0 0;font-size:12px;line-height:1.6;color:${BRAND.muted}">${allShopsContactLines().map(escapeHtml).join("<br>")}</p>
  </div>
</body>
</html>`,
  };
}

export function passwordResetEmail(options: {
  to: string;
  name: string;
  url: string;
  minutes: number;
}): Mail {
  const body = [
    `Hi ${options.name}, someone asked to reset the password on this account.`,
    "If that was you, choose a new one here.",
  ];
  return {
    to: options.to,
    tag: "reset",
    subject: "Reset your password — Shahzad's Halal Food",
    text: [
      `Hi ${options.name}, someone asked to reset the password for your Shahzad's Halal Food account.`,
      "",
      "If that was you, choose a new password here:",
      options.url,
      "",
      `The link expires in ${options.minutes} minutes and can only be used once.`,
      "If it wasn't you, ignore this email. Your password has not changed.",
      "",
      "Shahzad's Halal Food",
      allShopsContactLines().join("\n"),
    ].join("\n"),
    html: shell({
      heading: "Reset your password",
      body,
      buttonLabel: "Choose a new password",
      url: options.url,
      footnote: `The link expires in ${options.minutes} minutes and can only be used once. If it wasn't you, ignore this email — your password has not changed.`,
    }),
  };
}

/**
 * An offer.
 *
 * No name field: the list asks for an address and nothing else, so "Hi Sam"
 * is not available and a cheerful "Hi there" is worse than no greeting. The
 * unsubscribe URL is required rather than optional — a marketing email that
 * can be sent without one is a mistake waiting for a quiet afternoon.
 */
// ------------------------------------------------------------- the order

export type OrderLine = { quantity: number; name: string; options: string[] };

export type OrderMoney = {
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
};

const money = (cents: number) =>
  `$${Math.floor(Math.abs(cents) / 100)}.${String(Math.abs(cents) % 100).padStart(2, "0")}`;

/** The itemised block both order emails carry. Plain text and HTML. */
function receiptText(lines: OrderLine[], sums: OrderMoney): string[] {
  const rows = lines.map(
    (l) => `  ${l.quantity}x ${l.name}${l.options.length ? ` (${l.options.join(", ")})` : ""}`,
  );
  return [
    ...rows,
    "",
    `  Order amount   ${money(sums.subtotalCents)}`,
    ...(sums.discountCents > 0 ? [`  Reward         -${money(sums.discountCents)}`] : []),
    `  Sales tax      ${money(sums.taxCents)}`,
    `  Paid           ${sums.totalCents === 0 ? "Nothing" : money(sums.totalCents)}`,
  ];
}

function receiptHtml(lines: OrderLine[], sums: OrderMoney): string {
  const rows = lines
    .map(
      (l) => `<tr>
        <td style="padding:6px 0;font-size:15px;color:${BRAND.cream}">${escapeHtml(String(l.quantity))}× ${escapeHtml(l.name)}${
          l.options.length
            ? `<div style="font-size:13px;color:${BRAND.muted}">${escapeHtml(l.options.join(" · "))}</div>`
            : ""
        }</td>
      </tr>`,
    )
    .join("");

  const line = (label: string, value: string, strong = false) =>
    `<tr>
      <td style="padding:4px 0;font-size:${strong ? "17px" : "14px"};color:${strong ? BRAND.cream : BRAND.muted};font-weight:${strong ? 700 : 400}">${escapeHtml(label)}</td>
      <td align="right" style="padding:4px 0;font-size:${strong ? "17px" : "14px"};color:${strong ? BRAND.red : BRAND.cream};font-weight:${strong ? 700 : 600}">${escapeHtml(value)}</td>
    </tr>`;

  return `<table role="presentation" width="100%" style="border-collapse:collapse;margin:0 0 20px">${rows}</table>
    <table role="presentation" width="100%" style="border-collapse:collapse;border-top:1px solid ${BRAND.line};padding-top:12px">
      ${line("Order amount", money(sums.subtotalCents))}
      ${sums.discountCents > 0 ? line("Reward", `−${money(sums.discountCents)}`) : ""}
      ${line("Sales tax", money(sums.taxCents))}
      ${line("Paid", sums.totalCents === 0 ? "Nothing" : money(sums.totalCents), true)}
    </table>`;
}

/**
 * "The kitchen has your order" — the receipt.
 *
 * Sent when a shop accepts the ticket rather than when the card clears,
 * because that is the moment the customer's twenty minutes start and the
 * moment the page promises an email. It carries the whole receipt, so this
 * is also the thing somebody digs out of their inbox a week later.
 */
export function orderConfirmedEmail(options: {
  to: string;
  name: string;
  orderNumber: string;
  storeName: string;
  storeAddress: string;
  /**
   * The shop's address and phone for the footer — the counter cooking this
   * order, never a default.
   *
   * A receipt is the one email that is unambiguously ABOUT one shop, and
   * the order row says which. Printing New Brunswick on a Paterson
   * customer's receipt at one in the morning reads as somebody else's
   * order, or a scam, and the number on it rings a kitchen that has never
   * heard of them.
   */
  storeContact: string;
  readyBy: string;
  lines: OrderLine[];
  sums: OrderMoney;
  pointsEarned: number;
  trackUrl: string;
}): Mail {
  const points =
    options.pointsEarned > 0
      ? `You earned ${options.pointsEarned} points on this order.`
      : "";

  return {
    to: options.to,
    tag: "order-confirmed",
    subject: `${options.orderNumber} — the kitchen has your order`,
    text: [
      `Hi ${options.name},`,
      "",
      `${options.storeName} has started on your order. It should be ready by about ${options.readyBy}.`,
      "",
      `Order ${options.orderNumber}`,
      ...receiptText(options.lines, options.sums),
      "",
      `Collect from: ${options.storeAddress}`,
      points,
      "",
      `Follow it here: ${options.trackUrl}`,
      "",
      "Shahzad's Halal Food",
      options.storeContact,
    ]
      .filter((l) => l !== "")
      .join("\n"),
    html: shell({
      contact: options.storeContact,
      heading: "The kitchen has your order",
      body: [
        `Hi ${options.name}, ${options.storeName} has started on it.`,
        `Ready by about ${options.readyBy}. We'll email you again when it is on the counter.`,
      ],
      extra: `<p style="margin:0 0 10px;font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:${BRAND.gold}">Order ${escapeHtml(options.orderNumber)}</p>
        ${receiptHtml(options.lines, options.sums)}
        <p style="margin:0 0 6px;font-size:14px;color:${BRAND.muted}">Collect from ${escapeHtml(options.storeAddress)}</p>
        ${points ? `<p style="margin:0;font-size:14px;color:${BRAND.muted}">${escapeHtml(points)}</p>` : ""}`,
      buttonLabel: "Follow your order",
      url: options.trackUrl,
      footnote:
        "Something wrong with this order? Call the shop — it is quicker than email while the food is being made.",
    }),
  };
}

/** "It is on the counter." The one email somebody reads standing up. */
export function orderReadyEmail(options: {
  to: string;
  name: string;
  orderNumber: string;
  storeName: string;
  storeAddress: string;
  /**
   * The shop's address and phone for the footer — the counter cooking this
   * order, never a default.
   *
   * A receipt is the one email that is unambiguously ABOUT one shop, and
   * the order row says which. Printing New Brunswick on a Paterson
   * customer's receipt at one in the morning reads as somebody else's
   * order, or a scam, and the number on it rings a kitchen that has never
   * heard of them.
   */
  storeContact: string;
  trackUrl: string;
}): Mail {
  return {
    to: options.to,
    tag: "order-ready",
    subject: `${options.orderNumber} is ready to collect`,
    text: [
      `Hi ${options.name},`,
      "",
      `Your order ${options.orderNumber} is on the counter at ${options.storeName}.`,
      options.storeAddress,
      "",
      `Details: ${options.trackUrl}`,
      "",
      "Shahzad's Halal Food",
      options.storeContact,
    ].join("\n"),
    html: shell({
      contact: options.storeContact,
      heading: "Ready to collect",
      body: [
        `Hi ${options.name}, order ${options.orderNumber} is on the counter at ${options.storeName}.`,
        options.storeAddress,
      ],
      buttonLabel: "See your order",
      url: options.trackUrl,
      footnote: "Bring the order number. It is on this email and on the order page.",
    }),
  };
}

export function marketingEmail(options: {
  to: string;
  subject: string;
  heading: string;
  body: string[];
  buttonLabel: string;
  url: string;
  unsubscribeUrl: string;
}): Mail {
  const paragraphs = options.body
    .map(
      (line) =>
        `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:${BRAND.cream}">${escapeHtml(line)}</p>`,
    )
    .join("");

  return {
    to: options.to,
    tag: "marketing",
    subject: options.subject,
    headers: {
      "List-Unsubscribe": `<${options.unsubscribeUrl}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
    text: [
      ...options.body,
      "",
      options.url,
      "",
      "—",
      "You're getting this because you asked Shahzad's to send you offers.",
      "Stop getting them, in one click:",
      options.unsubscribeUrl,
      "",
      "Shahzad's Halal Food",
      allShopsContactLines().join("\n"),
    ].join("\n"),
    html: `<!doctype html>
<html lang="en">
<body style="margin:0;padding:32px 16px;background:${BRAND.bg};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif">
  <div style="max-width:520px;margin:0 auto;background:${BRAND.card};border:1px solid ${BRAND.line};border-radius:18px;padding:36px 32px">
    <div style="font-size:13px;font-weight:700;letter-spacing:.24em;text-transform:uppercase;color:${BRAND.gold};margin-bottom:22px">Shahzad's Halal Food</div>
    <h1 style="margin:0 0 20px;font-size:26px;line-height:1.25;color:${BRAND.cream}">${escapeHtml(options.heading)}</h1>
    ${paragraphs}
    <p style="margin:28px 0">
      <a href="${options.url}" style="display:inline-block;padding:15px 28px;border-radius:999px;background:${BRAND.red};color:#ffffff;font-weight:700;font-size:16px;text-decoration:none">${escapeHtml(options.buttonLabel)}</a>
    </p>
    <p style="margin:0;padding-top:20px;border-top:1px solid ${BRAND.line};font-size:13px;line-height:1.6;color:${BRAND.muted}">
      You&rsquo;re getting this because you asked Shahzad&rsquo;s to send you offers.
      <a href="${options.unsubscribeUrl}" style="color:${BRAND.gold}">Unsubscribe in one click</a> — it takes effect straight away.
    </p>
    <p style="margin:16px 0 0;font-size:12px;line-height:1.6;color:${BRAND.muted}">Shahzad's Halal Food &middot; ${allShopsContactLines().map(escapeHtml).join("<br>")}</p>
  </div>
</body>
</html>`,
  };
}

/**
 * The one email we are allowed to send to an address nobody has proved.
 *
 * Everything else — every offer, every new-item announcement — waits until
 * this link is opened. A list built without that step is a list of other
 * people's typos, and the complaints land on the sender.
 */
export function listConfirmationEmail(options: {
  to: string;
  url: string;
  days: number;
  /** Set when they also asked to be texted, so the email names it. */
  phoneLabel?: string | null;
}): Mail {
  const body = [
    "You asked to hear about Shahzad's offers and new menu items.",
    "Open the link below and you're on the list. If this wasn't you, ignore this email — nothing else will be sent.",
  ];
  if (options.phoneLabel) {
    body.splice(
      1,
      0,
      `You also asked us to text offers to ${options.phoneLabel}. Confirming here covers both.`,
    );
  }

  return {
    to: options.to,
    tag: "list-confirm",
    subject: "Confirm your email for Shahzad's offers",
    text: [
      "You asked to hear about Shahzad's offers and new menu items.",
      ...(options.phoneLabel
        ? [`You also asked us to text offers to ${options.phoneLabel}.`]
        : []),
      "",
      "Confirm your email address by opening this link:",
      options.url,
      "",
      `The link works for ${options.days} days and can only be used once.`,
      "If this wasn't you, ignore this email — nothing else will be sent.",
      "",
      "Shahzad's Halal Food",
      allShopsContactLines().join("\n"),
    ].join("\n"),
    html: shell({
      heading: "Confirm your email",
      body,
      buttonLabel: "Yes, add me to the list",
      url: options.url,
      footnote: `The link works for ${options.days} days and can only be used once. If this wasn't you, ignore this email — nothing else will be sent.`,
    }),
  };
}
