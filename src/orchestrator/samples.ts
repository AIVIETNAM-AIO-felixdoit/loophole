import type { PolicyKind } from "@/engine/types";

export interface SamplePolicy {
  id: "clothing" | "electronics" | "travel";
  title: string;
  kind: PolicyKind;
  /** Default for the "attempts per year" assumption shown next to annual loss. */
  attemptsPerYear: number;
  text: string;
}

const clothing = `Juniper & Thread: returns and offers

We want you to love what you ordered. You can return any item within 30 days of delivery for a full refund of the original price, paid back to your original payment method. Please include the packing slip with your parcel.

New to Juniper & Thread? Sign up for our newsletter and get 15% off your first order of $80 or more. The welcome code works once per account and cannot be combined with other offers.

Orders over $150 receive a free canvas tote worth $25 while stocks last.

If something you bought goes on sale within 14 days of your order, email us and we will refund the difference.

Sale items marked final sale cannot be returned. Original shipping costs are non-refundable. Please allow 5 to 7 business days for your refund to appear on your statement. Questions? Our team replies within one business day.`;

const electronics = `Voltline Electronics: returns, rewards and referrals

Most products can be returned within 15 days of purchase. Opened items are welcome back as long as all accessories and packaging are included. Refunds go back to the original payment method.

Join Voltline Rewards for free and get 10% off your first purchase of $200 or more. Limit one welcome discount per account.

Refer a friend: when they make their first purchase, you both receive a $25 store credit. There is no limit on how many friends you can refer, so share your link anywhere.

Price protection: if we lower the price of an item within 30 days of your purchase, we will refund the difference as store credit.

Refurbished items, software and gift cards cannot be returned. Defective products are covered by the manufacturer's warranty, and our support team can help you file a claim. Voltline may update these terms at any time.`;

const travel = `Harbor Analytics: travel and expense policy

This policy covers costs that employees incur while travelling for work. Submit claims through the expense portal within 60 days of the expense.

Receipts are required for any expense over $75. Any single claim above $500 needs written approval from your manager before it is paid.

When travelling overnight you may claim a daily allowance of $60 for food and incidentals. Meals with clients can be claimed separately, up to $120 per person.

Employees who use their own car are reimbursed at $0.68 per kilometre. Tolls and parking can be claimed with a receipt.

Business-class flights need approval from a director. Personal expenses, traffic fines, alcohol and in-flight entertainment are not reimbursable. Finance may audit any claim and recover overpayments from future pay.`;

export const SAMPLES: readonly SamplePolicy[] = [
  { id: "clothing", title: "Clothing shop", kind: "store", attemptsPerYear: 200, text: clothing },
  { id: "electronics", title: "Electronics shop with referrals", kind: "store", attemptsPerYear: 120, text: electronics },
  { id: "travel", title: "Travel expenses", kind: "expense", attemptsPerYear: 40, text: travel },
];

export function getSample(id: string): SamplePolicy | undefined {
  return SAMPLES.find((s) => s.id === id);
}
