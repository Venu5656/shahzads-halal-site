"use server";

import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { isStoreSlug } from "@/lib/stores";
import { STORE_COOKIE, STORE_COOKIE_MAX_AGE, STORE_PROMPT_COOKIE } from "@/lib/store-choice";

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
/**
 * Whether this request arrived over https, taken from the request rather than
 * from NODE_ENV.
 *
 * Marking the cookie Secure on a production build that is being served over
 * plain http means Safari throws it away without a word: the panel closes, the
 * header shows the new shop from that one response, and the next page is back
 * to the default. The customer has no way to tell that their choice did not
 * take. Vercel terminates TLS and forwards x-forwarded-proto, so the real site
 * still gets Secure; a local production build on http does not need it.
 */
async function servedOverHttps(): Promise<boolean> {
  const proto = (await headers()).get("x-forwarded-proto");
  // The header can be a list when more than one proxy has handled it; the
  // first entry is the one the client spoke.
  return proto?.split(",")[0]?.trim() === "https";
}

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
