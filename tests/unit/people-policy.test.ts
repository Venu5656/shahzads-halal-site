import { describe, expect, it } from "vitest";
import type { Role } from "@prisma/client";
import {
  canManagePeople,
  canSetKitchenPin,
  creatableRoles,
  decidePeopleAction,
  isStaffRole,
  type PeopleAction,
} from "@/lib/auth/people-policy";

/**
 * Who may make and unmake a manager, and who may set a shop's PIN.
 *
 * A privilege boundary, so every branch is checked rather than sampled. The
 * failures it is here to prevent are specific: a manager minting himself a
 * peer, a manager switching off the owner who could have stopped him, and
 * an owner locking himself out of the only account that opens the back
 * office.
 *
 * The two permissions are deliberately NOT the same width, and that is the
 * thing most worth testing: a manager may set a PIN, because a shop waiting
 * on the owner to answer the phone is a shop that cannot open — but a
 * manager may not touch an account.
 */

const ALL_ROLES: Role[] = ["CUSTOMER", "STAFF", "MANAGER", "OWNER"];
const ACTIONS: PeopleAction[] = ["create", "reset-password", "disable", "enable"];

const actor = (role: Role, id = "actor") => ({ id, role });
const target = (role: Role, id = "target") => ({ id, role });

describe("the two permissions are different widths", () => {
  it("lets only the owner manage accounts", () => {
    expect(canManagePeople("OWNER")).toBe(true);
    expect(canManagePeople("MANAGER")).toBe(false);
    expect(canManagePeople("STAFF")).toBe(false);
    expect(canManagePeople("CUSTOMER")).toBe(false);
  });

  it("lets a manager set a kitchen PIN as well as the owner", () => {
    expect(canSetKitchenPin("OWNER")).toBe(true);
    expect(canSetKitchenPin("MANAGER")).toBe(true);
  });

  it("lets nobody else near a kitchen PIN", () => {
    expect(canSetKitchenPin("STAFF")).toBe(false);
    expect(canSetKitchenPin("CUSTOMER")).toBe(false);
  });
});

describe("what each role may create", () => {
  it("lets an owner make managers, and that is all", () => {
    expect(creatableRoles("OWNER")).toEqual(["MANAGER"]);
  });

  it("lets a manager make nothing", () => {
    expect(creatableRoles("MANAGER")).toEqual([]);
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

  /*
   * There is no shop account any more. If STAFF ever becomes creatable
   * again, somebody has reintroduced the shared login with an address and a
   * password that the six-digit PIN replaced.
   */
  it("never lets anybody create a shop account", () => {
    for (const role of ALL_ROLES) {
      expect(creatableRoles(role)).not.toContain("STAFF");
    }
  });
});

describe("acting on somebody else's login", () => {
  it("lets an owner switch a manager off and on again", () => {
    for (const action of ACTIONS) {
      expect(decidePeopleAction(actor("OWNER"), target("MANAGER"), action)).toEqual({
        allowed: true,
      });
    }
  });

  it("REFUSES a manager everything, including another manager", () => {
    for (const t of ALL_ROLES) {
      for (const action of ACTIONS) {
        expect(decidePeopleAction(actor("MANAGER"), target(t), action).allowed).toBe(false);
      }
    }
  });

  it("REFUSES an owner acting on another owner, so neither can lock the other out", () => {
    for (const action of ACTIONS) {
      const d = decidePeopleAction(actor("OWNER"), target("OWNER"), action);
      expect(d.allowed).toBe(false);
      if (!d.allowed) expect(d.reason).toMatch(/owner/i);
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
    for (const action of ACTIONS) {
      const d = decidePeopleAction(actor("OWNER"), target("CUSTOMER"), action);
      expect(d.allowed).toBe(false);
      if (!d.allowed) expect(d.reason).toMatch(/customer/i);
    }
  });

  it("REFUSES anything aimed at a leftover STAFF row", () => {
    for (const action of ACTIONS) {
      expect(decidePeopleAction(actor("OWNER"), target("STAFF"), action).allowed).toBe(false);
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

  it("refuses self-action for every role and action, by id and not by rank", () => {
    for (const role of ALL_ROLES) {
      for (const action of ACTIONS) {
        const self = { id: "same", role };
        expect(decidePeopleAction(self, { id: "same", role }, action).allowed).toBe(false);
      }
    }
  });
});

describe("which roles count as a login", () => {
  it("counts the ones that can sign in to work here, and not the customer", () => {
    expect(isStaffRole("STAFF")).toBe(true);
    expect(isStaffRole("MANAGER")).toBe(true);
    expect(isStaffRole("OWNER")).toBe(true);
    expect(isStaffRole("CUSTOMER")).toBe(false);
  });
});
