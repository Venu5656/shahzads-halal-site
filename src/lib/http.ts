import "server-only";
import { headers } from "next/headers";

/**
 * Whether this request arrived over https, taken from the request rather
 * than from NODE_ENV.
 *
 * Marking a cookie Secure on a production build that is being served over
 * plain http means the browser throws it away without a word. For the shop
 * picker that meant a choice that would not stick; for the basket it meant
 * a basket that silently never filled. Neither reports an error — the
 * Set-Cookie is simply ignored — which is what makes guessing from NODE_ENV
 * the wrong call.
 *
 * Vercel terminates TLS and forwards x-forwarded-proto, so the real site
 * still gets Secure cookies; a local production build on http does not need
 * them.
 */
export async function servedOverHttps(): Promise<boolean> {
  const proto = (await headers()).get("x-forwarded-proto");
  // The header can be a list when more than one proxy has handled it; the
  // first entry is the one the client spoke.
  return proto?.split(",")[0]?.trim() === "https";
}
