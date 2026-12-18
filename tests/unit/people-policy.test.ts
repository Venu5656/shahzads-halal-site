import { describe, expect, it } from "vitest";
import type { Role } from "@prisma/client";
import {
  canOpenPeople,
  creatableRoles,
  decidePeopleAction,
  isStaffRole,
  storeSlugProblem,
  type PeopleAction,
} from "@/lib/auth/people-policy";

/**
 * Who may make and unmake a login.
 *
 * This is a privilege boundary, so every branch is checked rather than
 * sampled. The failures it is here to prevent are specific: a manager minting
 * himself an owner account, a manager switching off the owner who could have
 * stopped him, and an owner locking himself out of the only account that can
 * open the back office.
 *
 * Written against the role matrix exhaustively — every actor role against
 * every target role — because the interesting cases in a permission table are
 * the ones nobody thought to write a test for.
 */

const ALL_ROLES: Role[] = ["CUSTOMER", "STAFF", "MANAGER", "OWNER"];
const ACTIONS: PeopleAction[] = ["create", "reset-password", "disable", "enable"];

const actor = (role: Role, id = "actor") => ({ id, role });
const target = (role: Role, id = "target") => ({ id, role });

describe("who may open the screen at all", () => {
  it("lets the owner and a manager in, and nobody else", () => {
    expect(canOpenPeople("OWNER")).toBe(true);
    expect(canOpenPeople("MANAGER")).toBe(true);
    expect(canOpenPeople("STAFF")).toBe(false);
    expect(canOpenPeople("CUSTOMER")).toBe(false);
  });
});

describe("what each role may create", () => {
  it("lets an owner make managers and shop logins", () => {
    expect(creatableRoles("OWNER")).toEqual(["MANAGER", "STAFF"]);
  });

  it("lets a manager make shop logins only — not another manager", () => {
    expect(creatableRoles("MANAGER")).toEqual(["STAFF"]);
  });

  it("gives staff and customers nothing", () => {
    expect(creatableRoles("STAFF")).toEqual([]);
    expect(creatableRoles("CUSTOMER")).toEqual([]);
  });

  /*
   * The rule that stops a borrowed session becoming permanent. A role that
   * can mint another of itself can mint a peer the real holder cannot then
   * remove, because nobody may act on their own rank.
   */
  it("never lets any role create another of itself", () => {
    for (const role of ALL_ROLES) {
      expect(creatableRoles(role)).not.toContain(role);
    }
  });

  it("never lets anybody create an owner", () => {
    for (const role of ALL_ROLES) {
      expect(creatableRoles(role)).not.toContain("OWNER");
    }
  });
});

describe("acting on somebody else's login", () => {
  it("lets an owner reset and switch off a manager and a shop login", () => {
    for (const t of ["MANAGER", "STAFF"] as Role[]) {
      for (const action of ACTIONS) {
        expect(decidePeopleAction(actor("OWNER"), target(t), action)).toEqual({ allowed: true });
      }
    }
  });

  it("lets a manager act on a shop login", () => {
    for (const action of ACTIONS) {
      expect(decidePeopleAction(actor("MANAGER"), target("STAFF"), action)).toEqual({
        allowed: true,
      });
    }
  });

  it("REFUSES a manager everything about another manager", () => {
    for (const action of ACTIONS) {
      const d = decidePeopleAction(actor("MANAGER"), target("MANAGER"), action);
      expect(d.allowed).toBe(false);
    }
  });

  it("REFUSES a manager everything about an owner", () => {
    for (const action of ACTIONS) {
      const d = decidePeopleAction(actor("MANAGER"), target("OWNER"), action);
      expect(d.allowed).toBe(false);
      if (!d.allowed) expect(d.reason).toMatch(/owner/i);
    }
  });

  it("REFUSES an owner acting on another owner, so neither can lock the other out", () => {
    for (const action of ACTIONS) {
      const d = decidePeopleAction(actor("OWNER"), target("OWNER"), action);
      expect(d.allowed).toBe(false);
    }
  });

  it("REFUSES staff and customers outright, whatever the target", () => {
    for (const a of ["STAFF", "CUSTOMER"] as Role[]) {
      for (const t of ALL_ROLES) {
        for (const action of ACTIONS) {
          expect(decidePeopleAction(actor(a), target(t), action).allowed).toBe(false);
        }
      }
    }
  });

  it("REFUSES anything aimed at a customer's account", () => {
    for (const a of ["OWNER", "MANAGER"] as Role[]) {
      for (const action of ACTIONS) {
        const d = decidePeopleAction(actor(a), target("CUSTOMER"), action);
        expect(d.allowed).toBe(false);
        if (!d.allowed) expect(d.reason).toMatch(/customer/i);
      }
    }
  });
});

describe("acting on your own login", () => {
  /*
   * The foot-gun this exists for: one owner account, switched off by its own
   * holder, and no second account that could switch it back on.
   */
  it("REFUSES the owner switching himself off", () => {
    const self = { id: "same", role: "OWNER" as Role };
    const d = decidePeopleAction(self, { id: "same", role: "OWNER" }, "disable");
    expect(d.allowed).toBe(false);
    if (!d.allowed) expect(d.reason).toMatch(/your own/i);
  });

  it("REFUSES a manager switching himself off, even though he could a peer's shop login", () => {
    const self = { id: "same", role: "MANAGER" as Role };
    expect(decidePeopleAction(self, { id: "same", role: "MANAGER" }, "disable").allowed).toBe(false);
  });

  it("sends a self password change to the ordinary reset flow instead", () => {
    const self = { id: "same", role: "OWNER" as Role };
    const d = decidePeopleAction(self, { id: "same", role: "OWNER" }, "reset-password");
    expect(d.allowed).toBe(false);
    if (!d.allowed) expect(d.reason).toMatch(/your own account|inbox/i);
  });

  it("refuses self-action for every role and action, by id and not by rank", () => {
    for (const role of ALL_ROLES) {
      for (const action of ACTIONS) {
        const self = { id: "same", role };
        expect(decidePeopleAction(self, { id: "same", role }, action).allowed).toBe(false);
      }
    }
  });
});

describe("a shop login must have a shop, and only a shop login may have one", () => {
  it("refuses a shop login with no shop — it would see nothing at all", () => {
    expect(storeSlugProblem("STAFF", null)).toMatch(/which shop/i);
  });

  it("accepts a shop login with a shop", () => {
    expect(storeSlugProblem("STAFF", "new-brunswick")).toBeNull();
  });

  it("refuses a manager pinned to a shop", () => {
    expect(storeSlugProblem("MANAGER", "new-brunswick")).toMatch(/only a shop login/i);
    expect(storeSlugProblem("OWNER", "paterson")).toMatch(/only a shop login/i);
  });

  it("accepts a manager with no shop", () => {
    expect(storeSlugProblem("MANAGER", null)).toBeNull();
    expect(storeSlugProblem("OWNER", null)).toBeNull();
  });
});

describe("which roles count as a login", () => {
  it("counts the three that can sign in to work here, and not the customer", () => {
    expect(isStaffRole("STAFF")).toBe(true);
    expect(isStaffRole("MANAGER")).toBe(true);
    expect(isStaffRole("OWNER")).toBe(true);
    expect(isStaffRole("CUSTOMER")).toBe(false);
  });
});
