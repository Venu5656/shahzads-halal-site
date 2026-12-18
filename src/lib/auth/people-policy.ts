import type { Role } from "@prisma/client";

/**
 * Who may make, change and switch off a login.
 *
 * Pure, and kept away from the database for the same reason decideLogin and
 * decideKitchenAccess are: this is a privilege boundary, and a privilege
 * boundary you cannot test every branch of is one you are hoping about. The
 * failure here is not a wrong page — it is a manager quietly minting himself
 * an owner account, or disabling the only login that could have stopped him.
 *
 * Two rules carry the whole thing:
 *
 *   1. **Nobody creates a login that outranks their own, or equals it.** An
 *      owner makes managers and shop logins; a manager makes shop logins. No
 *      role can make another of itself — which is what stops a stolen session
 *      from minting a peer that the real holder cannot then remove.
 *   2. **Nobody acts on themselves here.** Not to switch off, not to reset.
 *      Both are how you end up with a restaurant whose only owner account is
 *      locked out at nine on a Friday. Changing your own password is the
 *      ordinary reset flow, which proves you own the inbox first.
 *
 * Customers are not in this screen at all. They are not staff, there are
 * thousands of them, and "manage accounts" quietly becoming "browse every
 * customer" is how a back office turns into a data breach.
 */

/** The roles a login screen deals in — CUSTOMER is deliberately absent. */
export const STAFF_ROLES: Role[] = ["STAFF", "MANAGER", "OWNER"];

export function isStaffRole(role: Role): boolean {
  return STAFF_ROLES.includes(role);
}

/**
 * The roles this actor may bring into existence.
 *
 * Note what is NOT here: an owner cannot create another owner. A second owner
 * is a real event in the business — the other two shops belong to a different
 * person — and it should happen deliberately at the console with the seed,
 * not from a button that a borrowed laptop can press.
 */
export function creatableRoles(actorRole: Role): Role[] {
  switch (actorRole) {
    case "OWNER":
      return ["MANAGER", "STAFF"];
    case "MANAGER":
      return ["STAFF"];
    default:
      return [];
  }
}

export function canOpenPeople(actorRole: Role): boolean {
  return creatableRoles(actorRole).length > 0;
}

export type PeopleAction = "create" | "reset-password" | "disable" | "enable";

export type PeopleDecision =
  | { allowed: true }
  | {
      allowed: false;
      /**
       * Said out loud, unlike the kitchen's deliberately silent refusal. By
       * the time somebody is on this screen they are already a manager or the
       * owner, so "you cannot do that to an owner's account" tells them
       * nothing they did not know and saves them wondering if it is broken.
       */
      reason: string;
    };

/**
 * May `actor` do `action` to the account `target`?
 *
 * `targetId` is compared rather than trusted from the form: the self-check is
 * the one that stops the owner locking himself out, so it must be made
 * against the session's own id.
 */
export function decidePeopleAction(
  actor: { id: string; role: Role },
  target: { id: string; role: Role },
  action: PeopleAction,
): PeopleDecision {
  if (!canOpenPeople(actor.role)) {
    return { allowed: false, reason: "Only a manager or the owner can change logins." };
  }

  if (!isStaffRole(target.role)) {
    // A customer. Nothing on this screen applies to them, and the screen
    // should never have been holding their id in the first place.
    return { allowed: false, reason: "That is a customer's account, not a login." };
  }

  if (target.id === actor.id) {
    return {
      allowed: false,
      reason:
        action === "reset-password"
          ? "Change your own password from your account, where your inbox proves it is you."
          : "You cannot switch your own login off.",
    };
  }

  if (!creatableRoles(actor.role).includes(target.role)) {
    // An owner's account, from a manager or from another owner. The rule is
    // symmetrical on purpose — see the note on creatableRoles.
    return {
      allowed: false,
      reason:
        target.role === "OWNER"
          ? "An owner's login is not changed from here."
          : "That login is above yours.",
    };
  }

  return { allowed: true };
}

/**
 * A shop login needs a shop; nothing else may carry one.
 *
 * `User.storeSlug` IS the kitchen's permission boundary, so a MANAGER row
 * that happens to carry one, or a STAFF row that does not, are both real
 * faults rather than untidiness: the first reads as pinned to a shop it was
 * never meant to be pinned to, and the second can see nothing at all.
 */
export function storeSlugProblem(role: Role, storeSlug: string | null): string | null {
  if (role === "STAFF") {
    return storeSlug ? null : "Which shop is this login for?";
  }
  return storeSlug ? "Only a shop login belongs to one shop." : null;
}
