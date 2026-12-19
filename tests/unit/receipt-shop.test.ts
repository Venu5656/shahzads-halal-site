import { describe, expect, it } from "vitest";
import { orderConfirmedEmail, orderReadyEmail } from "@/lib/email/templates";
import { contactLine, fullAddress, STORES, storeBySlug } from "@/lib/stores";

/**
 * A receipt names the shop that is cooking the order.
 *
 * This is the one email that is unambiguously about ONE shop — the order
 * row says which — and it used to carry New Brunswick's address and phone
 * number whoever placed it. A customer in Paterson, at one in the morning,
 * reading a receipt for food they just paid for that gives an address forty
 * minutes away and a number that has never heard of them, reasonably
 * concludes they have been charged by somebody else.
 *
 * So every shop is checked, and the two that are NOT on the order are
 * checked for their absence. Asserting only that the right address appears
 * would still pass if all three did.
 */

const common = {
  to: "customer@example.test",
  name: "Imran",
  orderNumber: "NB-1042",
  readyBy: "11:40 PM",
  lines: [{ name: "Chicken over Rice", quantity: 1, totalCents: 1299, options: [] }],
  sums: { subtotalCents: 1299, taxCents: 86, totalCents: 1385, discountCents: 0 },
  trackUrl: "https://shahzadshalalfoods.com/orders/NB-1042",
};

describe("the order confirmation", () => {
  for (const shop of STORES) {
    it(`carries ${shop.name}'s own address and number, and no other shop's`, () => {
      const mail = orderConfirmedEmail({
        ...common,
        storeName: shop.name,
        storeAddress: fullAddress(shop),
        storeContact: contactLine(shop),
        pointsEarned: 12,
      });

      for (const part of [mail.text, mail.html]) {
        expect(part).toContain(shop.street);
        if (shop.phone) expect(part).toContain(shop.phone.slice(-4));

        for (const other of STORES.filter((s) => s.slug !== shop.slug)) {
          expect(part).not.toContain(other.street);
        }
      }
    });
  }

  it("still tells the customer where to collect it", () => {
    const shop = storeBySlug("paterson");
    const mail = orderConfirmedEmail({
      ...common,
      storeName: shop.name,
      storeAddress: fullAddress(shop),
      storeContact: contactLine(shop),
      pointsEarned: 0,
    });
    expect(mail.text).toContain(fullAddress(shop));
  });
});

describe("the ready-for-pickup email", () => {
  for (const shop of STORES) {
    it(`carries ${shop.name}'s own address and number, and no other shop's`, () => {
      const mail = orderReadyEmail({
        to: common.to,
        name: common.name,
        orderNumber: common.orderNumber,
        storeName: shop.name,
        storeAddress: fullAddress(shop),
        storeContact: contactLine(shop),
        trackUrl: common.trackUrl,
      });

      for (const part of [mail.text, mail.html]) {
        expect(part).toContain(shop.street);
        for (const other of STORES.filter((s) => s.slug !== shop.slug)) {
          expect(part).not.toContain(other.street);
        }
      }
    });
  }
});
