import type { Action, ExpenseCategory } from "@/engine/types";
import { count, money, plural } from "@/components/format";

/**
 * Plain names for the labels plans use ("A1", "O1", "I1"), so people read
 * "the item" or "the second account" instead of ids.
 */
export type NameKind = "account" | "order" | "item" | "cost" | "claim" | "trip";

export interface PlanNames {
  /** Plain name for a label, such as "the item" or "item 2". */
  of(id: string): string;
  /** True when the plan has more than one of this kind, so the name is worth showing. */
  several(kind: NameKind): boolean;
  /** Rewrites ids inside a sentence, such as a reason from the simulator. */
  text(sentence: string): string;
}

const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];

const COST_NOUN: Record<ExpenseCategory, string> = {
  meal: "meal",
  fuel: "fuel bill",
  travel: "travel cost",
  supplies: "supplies bill",
};

const CATEGORY: Record<ExpenseCategory, string> = { meal: "a meal", fuel: "fuel", travel: "travel", supplies: "supplies" };

/** Noun words the simulator puts before an id. Dropped, because the plain name already says what it is. */
const NOUNS = "(?:[Cc]laim [Ii]d|[Aa]ccount|[Oo]rder|[Ii]tem|[Cc]laim|[Cc]ost|[Tt]rip)";
const CONVENTION = "[AIOCKT]\\d+";
const EDGE = "A-Za-z0-9_-";

export function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function accountName(index: number, total: number): string {
  if (total === 1) return "the account";
  return index < ORDINALS.length ? `the ${ORDINALS[index]} account` : `account ${index + 1}`;
}

function numbered(noun: string, index: number, total: number): string {
  return total === 1 ? `the ${noun}` : `${noun} ${index + 1}`;
}

/** Names for ids that follow the usual letter-and-number pattern, used when the plan is not known. */
function conventional(id: string): string | null {
  const match = /^([AIOCKT])(\d+)$/.exec(id);
  if (!match) return null;
  const n = Number(match[2]);
  switch (match[1]) {
    case "A":
      return n >= 1 && n <= ORDINALS.length ? `the ${ORDINALS[n - 1]} account` : `account ${n}`;
    case "I":
      return `item ${n}`;
    case "O":
      return `order ${n}`;
    case "C":
      return `cost ${n}`;
    case "K":
      return `claim ${n}`;
    default:
      return `trip ${n}`;
  }
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** A label worth rewriting: not empty and not an ordinary lowercase word. */
function isLabel(id: string): boolean {
  return id.trim() !== "" && !/^[a-z]+$/.test(id);
}

function translate(sentence: string, ids: string[], lookup: (id: string) => string | null): string {
  const known = [...ids].filter(isLabel).sort((a, b) => b.length - a.length).map(escape);
  const alternatives = [...known, CONVENTION].join("|");
  const pattern = new RegExp(`(^|[^${EDGE}])(?:(${NOUNS})\\s+)?(${alternatives})(?![${EDGE}])`, "g");
  return sentence.replace(pattern, (match: string, lead: string, _noun: string | undefined, id: string, offset: number) => {
    let name = lookup(id);
    if (name === null) return match;
    const before = sentence.slice(0, offset) + lead;
    if (/\bno\s$/i.test(before) && name.startsWith("the ")) name = name.slice(4);
    if (/(^\s*$|[.!?:]\s+$)/.test(before)) name = capitalise(name);
    return `${lead}${name}`;
  });
}

interface Seen {
  ids: Map<NameKind, string[]>;
  categories: Map<string, ExpenseCategory>;
}

function collect(actions: readonly Action[]): Seen {
  const ids = new Map<NameKind, string[]>();
  const categories = new Map<string, ExpenseCategory>();
  const add = (kind: NameKind, id: string) => {
    const list = ids.get(kind) ?? [];
    if (!list.includes(id)) list.push(id);
    ids.set(kind, list);
  };
  for (const a of actions) {
    switch (a.type) {
      case "create_account":
        add("account", a.account);
        break;
      case "buy":
        add("account", a.account);
        add("order", a.orderId);
        for (const item of a.items) add("item", item.itemId);
        break;
      case "use_item":
      case "return_item":
      case "claim_price_adjustment":
        add("order", a.orderId);
        add("item", a.itemId);
        break;
      case "refer":
        add("account", a.from);
        add("account", a.to);
        break;
      case "incur_cost":
        add("cost", a.costId);
        if (!categories.has(a.costId)) categories.set(a.costId, a.category);
        break;
      case "submit_claim":
        add("claim", a.claimId);
        add("cost", a.costId);
        break;
      case "claim_per_diem":
        add("claim", a.claimId);
        break;
      case "claim_mileage":
        add("claim", a.claimId);
        add("trip", a.tripId);
        break;
      case "wait":
        break;
    }
  }
  return { ids, categories };
}

function costNames(costs: string[], categories: Map<string, ExpenseCategory>): Map<string, string> {
  const names = new Map<string, string>();
  const groups = new Map<string, string[]>();
  for (const id of costs) {
    const category = categories.get(id);
    const noun = category ? COST_NOUN[category] : "cost";
    groups.set(noun, [...(groups.get(noun) ?? []), id]);
  }
  for (const [noun, ids] of groups) ids.forEach((id, i) => names.set(id, numbered(noun, i, ids.length)));
  return names;
}

export function namesFor(actions: readonly Action[]): PlanNames {
  const { ids, categories } = collect(actions);
  const names = new Map<string, string>();
  for (const [kind, list] of ids) {
    if (kind === "cost") continue;
    list.forEach((id, i) => {
      if (!names.has(id)) names.set(id, kind === "account" ? accountName(i, list.length) : numbered(kind, i, list.length));
    });
  }
  for (const [id, name] of costNames(ids.get("cost") ?? [], categories)) if (!names.has(id)) names.set(id, name);
  const all = [...names.keys()];
  const lookup = (id: string) => names.get(id) ?? conventional(id);
  return {
    of: (id) => lookup(id) ?? id,
    several: (kind) => (ids.get(kind)?.length ?? 0) > 1,
    text: (sentence) => translate(sentence, all, lookup),
  };
}

/** For text that arrives without its plan, such as a turned-down idea. */
export const plainNames: PlanNames = {
  of: (id) => conventional(id) ?? id,
  several: () => true,
  text: (sentence) => translate(sentence, [], conventional),
};

/** Title for a plan: no agent prefix, no ids. */
export function planTitle(title: string, names: PlanNames = plainNames): string {
  const stripped = title.replace(/^\s*fuzzer\s*:\s*/i, "");
  return capitalise(names.text(stripped));
}

export function describeAction(action: Action, names: PlanNames): string {
  const fromOrder = (orderId: string) => (names.several("order") ? ` from ${names.of(orderId)}` : "");
  switch (action.type) {
    case "create_account":
      return `Opens ${names.of(action.account)}`;
    case "buy": {
      const total = action.items.reduce((sum, item) => sum + item.listPrice, 0);
      const what = action.items.length === 1 ? names.of(action.items[0].itemId) : plural(action.items.length, "item", "items");
      const coupons = action.coupons > 0 ? ` with ${plural(action.coupons, "coupon", "coupons")}` : "";
      const who = names.several("account") ? `${capitalise(names.of(action.account))} buys` : "Buys";
      const order = names.several("order") ? ` as ${names.of(action.orderId)}` : "";
      return `${who} ${what} at ${money(total)}${coupons}${order}`;
    }
    case "use_item":
      return `Uses ${names.of(action.itemId)}${fromOrder(action.orderId)}`;
    case "return_item":
      return `Returns ${names.of(action.itemId)}${fromOrder(action.orderId)}${action.returnGift ? " and hands back the gift" : ""}`;
    case "refer":
      return `${capitalise(names.of(action.from))} refers ${names.of(action.to)}`;
    case "claim_price_adjustment":
      return `Asks for the price drop on ${names.of(action.itemId)}, now ${money(action.newPrice)}`;
    case "wait":
      return `Waits ${plural(action.days, "day", "days")}`;
    case "incur_cost": {
      const what = names.several("cost") ? names.of(action.costId) : CATEGORY[action.category];
      return `Spends ${money(action.amount)} on ${what}${action.hasReceipt ? "" : ", no receipt"}`;
    }
    case "submit_claim":
      return `Claims ${money(action.amount)} for ${names.of(action.costId)}${action.attachReceipt ? " with the receipt" : ""}${action.approved ? ", approved" : ""}`;
    case "claim_per_diem":
      return `Claims the daily allowance for day ${action.day}`;
    case "claim_mileage":
      return `Claims mileage for ${count(action.km)} km on ${names.of(action.tripId)}, day ${action.day}`;
  }
}
