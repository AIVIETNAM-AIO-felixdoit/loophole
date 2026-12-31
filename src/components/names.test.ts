import { describe, expect, it } from "vitest";
import type { Action } from "@/engine/types";
import { describeAction, namesFor, plainNames, planTitle } from "@/components/names";

const twoAccounts: Action[] = [
  { type: "create_account", account: "A1" },
  { type: "create_account", account: "A2" },
  { type: "buy", account: "A1", orderId: "O1", items: [{ itemId: "I1", listPrice: 16000 }], coupons: 1 },
  { type: "buy", account: "A2", orderId: "O2", items: [{ itemId: "I2", listPrice: 15000 }], coupons: 1 },
  { type: "refer", from: "A1", to: "A2" },
];

const oneItem: Action[] = [
  { type: "create_account", account: "A1" },
  { type: "buy", account: "A1", orderId: "O1", items: [{ itemId: "I1", listPrice: 16000 }], coupons: 0 },
  { type: "use_item", orderId: "O1", itemId: "I1" },
  { type: "return_item", orderId: "O1", itemId: "I1", returnGift: false },
];

describe("plan names", () => {
  it("uses the item and the account when there is only one", () => {
    const names = namesFor(oneItem);
    expect(names.of("I1")).toBe("the item");
    expect(names.of("O1")).toBe("the order");
    expect(names.of("A1")).toBe("the account");
    expect(oneItem.map((a) => describeAction(a, names))).toEqual([
      "Opens the account",
      "Buys the item at $160.00",
      "Uses the item",
      "Returns the item",
    ]);
  });

  it("numbers accounts, items and orders when there are several", () => {
    const names = namesFor(twoAccounts);
    expect(names.of("A1")).toBe("the first account");
    expect(names.of("A2")).toBe("the second account");
    expect(names.of("I2")).toBe("item 2");
    expect(describeAction(twoAccounts[3], names)).toBe("The second account buys item 2 at $150.00 with 1 coupon as order 2");
    expect(describeAction(twoAccounts[4], names)).toBe("The first account refers the second account");
  });

  it("rewrites ids in simulator sentences, dropping the noun before them", () => {
    const names = namesFor(oneItem);
    expect(names.text("I1 was used and then refunded in full.")).toBe("The item was used and then refunded in full.");
    expect(names.text("Opened account A1.")).toBe("Opened the account.");
    expect(names.text("The customer kept the free gift from order O1.")).toBe("The customer kept the free gift from the order.");
    expect(namesFor(twoAccounts).text("A1 earned a reward for A2, owned by the same person.")).toBe(
      "The first account earned a reward for the second account, owned by the same person.",
    );
  });

  it("leaves longer ids and ordinary words alone", () => {
    const names = namesFor(oneItem);
    expect(names.text("I10 and AI1x stay.")).toBe("Item 10 and AI1x stay.");
    expect(names.text("Waiting is always allowed.")).toBe("Waiting is always allowed.");
  });

  it("names expense costs by category", () => {
    const names = namesFor([
      { type: "incur_cost", costId: "C1", category: "meal", amount: 4500, hasReceipt: true },
      { type: "submit_claim", claimId: "K1", costId: "C1", amount: 4500, attachReceipt: true, approved: false },
      { type: "claim_mileage", claimId: "K2", tripId: "T1", km: 120, day: 2 },
    ]);
    expect(names.text("C1 cost $45.00 but $90.00 was paid back.")).toBe("The meal cost $45.00 but $90.00 was paid back.");
    expect(names.text("There is no cost C1.")).toBe("There is no meal.");
    expect(describeAction({ type: "claim_mileage", claimId: "K2", tripId: "T1", km: 120, day: 2 }, names)).toBe(
      "Claims mileage for 120 km on the trip, day 2",
    );
  });

  it("falls back to the usual pattern without a plan", () => {
    expect(plainNames.text("Step 2 was refused: Account A3 does not exist.")).toBe(
      "Step 2 was refused: The third account does not exist.",
    );
    expect(planTitle("Fuzzer: Discount kept below the minimum spend")).toBe("Discount kept below the minimum spend");
    expect(planTitle("A1 refers A2")).toBe("The first account refers the second account");
  });
});
