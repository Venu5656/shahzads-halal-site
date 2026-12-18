"use server";

import { revalidatePath } from "next/cache";
import { checkKitchenPin } from "@/lib/auth/kitchen-pin";
import { endKitchenSession, startKitchenSession } from "@/lib/auth/kitchen-session";
import { PIN_LENGTH } from "@/lib/auth/pin-policy";
import { isStoreSlug } from "@/lib/stores";

/**
 * Opening and closing the shop floor screen.
 *
 * The two things the tablet does outside of service: six digits in the
 * morning, log off at close. Nothing else about it is an account.
 */

export type DoorResult = { ok: true } | { ok: false; error: string };

export async function unlockKitchen(_prev: unknown, raw: FormData): Promise<DoorResult> {
  const storeSlug = String(raw.get("storeSlug") ?? "");
  // Digits only, and never trimmed into something longer: a keypad sends
  // digits, and anything else is not a fumble, it is a probe.
  const pin = String(raw.get("pin") ?? "").replace(/\D/g, "");

  if (!isStoreSlug(storeSlug)) return { ok: false, error: "Which shop is this?" };
  if (pin.length !== PIN_LENGTH) {
    return { ok: false, error: `Tap in all ${PIN_LENGTH} digits.` };
  }

  // Rate limiting, the timing-safe compare and the attempt record all live
  // in here, so this action cannot forget one of them.
  const checked = await checkKitchenPin(storeSlug, pin);
  if (!checked.ok) return checked;

  await startKitchenSession(storeSlug);
  revalidatePath("/kitchen");
  return { ok: true };
}

/**
 * "Log off", at closing.
 *
 * Takes no argument and ends whatever session this device holds — there is
 * nothing to get wrong, and nothing one shop's tablet could pass to end
 * another shop's shift.
 */
export async function lockKitchen(): Promise<void> {
  await endKitchenSession();
  revalidatePath("/kitchen");
}
