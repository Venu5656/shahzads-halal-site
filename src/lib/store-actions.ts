"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isStoreSlug } from "@/lib/stores";
import { servedOverHttps } from "@/lib/http";
import { orderUrl } from "@/lib/ordering";
import {
  ORDER_MODE_COOKIE,
  STORE_COOKIE,
  STORE_COOKIE_MAX_AGE,
  STORE_PROMPT_COOKIE,
  isOrderMode,
} from "@/lib/store-choice";

/**
 * Choosing a shop.
 *
 * A server function because a cookie cannot be set while a server component
 * renders — only a response can carry Set-Cookie — and a form posting to this
 * means the picker works with no JavaScript at all. Somebody on a bad phone
 * connection outside the shop at one in the morning still gets to choose.
 *
 * An unknown slug is ignored rather than rejected. Nothing a customer can do
 * should produce an error page here; the worst case is that the shop does not
 * change, which is visible on the very next render.
 */
export async function chooseStore(formData: FormData): Promise<void> {
  const slug = String(formData.get("store") ?? "");
  if (!isStoreSlug(slug)) return;

  const jar = await cookies();
  jar.set(STORE_COOKIE, slug, {
    path: "/",
    maxAge: STORE_COOKIE_MAX_AGE,
    sameSite: "lax",
    // Only the server reads this, so there is no reason to expose it to
    // scripts. It is a preference, not a secret, but the narrower default is
    // free.
    httpOnly: true,
    secure: await servedOverHttps(),
  });

  // Choosing answers the question, so it is not asked again.
  jar.set(STORE_PROMPT_COOKIE, "1", {
    path: "/",
    maxAge: STORE_COOKIE_MAX_AGE,
    sameSite: "lax",
    httpOnly: true,
    secure: await servedOverHttps(),
  });

  // Every order link on every page is built from this, so the whole tree is
  // stale the instant it changes.
  revalidatePath("/", "layout");
}

/**
 * "Not now."
 *
 * Records that they were asked, and nothing else. They stay on the default
 * shop, the picker goes on saying so rather than claiming they chose it, and
 * the question does not come back.
 */
export async function dismissStorePrompt(): Promise<void> {
  const jar = await cookies();
  jar.set(STORE_PROMPT_COOKIE, "1", {
    path: "/",
    maxAge: STORE_COOKIE_MAX_AGE,
    sameSite: "lax",
    httpOnly: true,
    secure: await servedOverHttps(),
  });
  revalidatePath("/", "layout");
}

/**
 * Answer both questions at once.
 *
 * One submit, because they are one decision in the customer's head: "Parlin,
 * picking up." Two round trips to answer two radio groups is two chances to
 * abandon, and the owner was specific that this is one popup with two
 * questions.
 *
 * Returns nothing and sets nothing when either answer is missing — the panel
 * stays open and the customer sees the same question, rather than getting half
 * a choice recorded.
 *
 * **Delivery leaves immediately.** We do not deliver; that shop's own delivery
 * page does, and there is no basket we could hand over to it. So the answer
 * "deliver it" is not a mode this site then renders itself in — it is a
 * departure, and the one tap takes them there. Keeping them here afterwards
 * only gives them a site that cannot finish their order.
 *
 * The cookies are still written on the way out. They come back eventually, and
 * when they do the shop they picked is the shop they get.
 */
export async function chooseStoreAndMode(formData: FormData): Promise<void> {
  const slug = String(formData.get("store") ?? "");
  const mode = String(formData.get("mode") ?? "");
  if (!isStoreSlug(slug) || !isOrderMode(mode)) return;

  const jar = await cookies();
  const options = {
    path: "/",
    maxAge: STORE_COOKIE_MAX_AGE,
    sameSite: "lax" as const,
    httpOnly: true,
    secure: await servedOverHttps(),
  };

  jar.set(STORE_COOKIE, slug, options);
  jar.set(ORDER_MODE_COOKIE, mode, options);
  jar.set(STORE_PROMPT_COOKIE, "1", options);

  if (mode === "delivery") {
    const href = orderUrl("store-prompt", { store: slug });
    // Null only if that shop's link is malformed, which would be a mistake in
    // this repo. Falling through leaves them here with the panel closed,
    // rather than on a dead redirect.
    if (href) redirect(href);
  }

  revalidatePath("/", "layout");
}

/** Change just the method later, from the basket or the header. */
export async function chooseOrderMode(formData: FormData): Promise<void> {
  const mode = String(formData.get("mode") ?? "");
  if (!isOrderMode(mode)) return;

  const jar = await cookies();
  jar.set(ORDER_MODE_COOKIE, mode, {
    path: "/",
    maxAge: STORE_COOKIE_MAX_AGE,
    sameSite: "lax",
    httpOnly: true,
    secure: await servedOverHttps(),
  });
  revalidatePath("/", "layout");
}
