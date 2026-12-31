import { emptyPolicy } from "@/engine";
import type { ParamName, ParamValue, PolicyKind } from "@/engine/types";
import { splitSentences } from "@/orchestrator/policy-text";
import { coerceValue, withParam, type CompileResult } from "@/orchestrator/schemas";

/**
 * Keyword compiler used when no model is available or its output is unusable.
 * Each rule scans sentences in order; the first sentence that yields a value wins
 * and becomes the verbatim quote. Anything not matched stays silent (null).
 */

type Reader = (sentence: string) => ParamValue | undefined;
interface Rule {
  param: ParamName;
  when: RegExp;
  unless?: RegExp;
  read: Reader;
}

const MONEY = String.raw`[$£€]\s?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?`;
const NUMBER_WORDS: Readonly<Record<string, number>> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fourteen: 14, fifteen: 15, twenty: 20, thirty: 30, forty: 40, sixty: 60, ninety: 90,
};
const DAYS_RE = new RegExp(
  String.raw`\b(\d{1,4}|${Object.keys(NUMBER_WORDS).join("|")})[\s-]+(?:calendar\s+|business\s+|working\s+)?(day|week|month)s?\b`,
  "i",
);
const PCT_RE = /(\d{1,3}(?:\.\d+)?)\s?(?:%|percent\b|per cent\b)/i;

function toCents(money: string): number {
  const [whole, frac = ""] = money.replace(/[^\d.]/g, "").split(".");
  return Number(whole) * 100 + Number(`${frac}00`.slice(0, 2));
}

function firstMoney(s: string): number | undefined {
  const m = new RegExp(MONEY).exec(s);
  return m ? toCents(m[0]) : undefined;
}

function moneyAfter(s: string, words: string): number | undefined {
  const m = new RegExp(String.raw`\b(?:${words})\s+(?:of\s+|than\s+|up to\s+)?(${MONEY})`, "i").exec(s);
  return m ? toCents(m[1]) : undefined;
}

function minSpend(s: string): number | undefined {
  const after = moneyAfter(s, "over|above|exceeding|at least|minimum(?: spend| order)?(?: of)?|orders? of|purchases? of|of");
  if (after !== undefined) return after;
  const m = new RegExp(String.raw`(${MONEY})\s+(?:or more|and up|and above)`, "i").exec(s);
  return m ? toCents(m[1]) : undefined;
}

function parseDays(s: string): number | undefined {
  const m = DAYS_RE.exec(s);
  if (!m) return undefined;
  const n = /^\d/.test(m[1]) ? Number(m[1]) : NUMBER_WORDS[m[1].toLowerCase()];
  if (n === undefined) return undefined;
  const unit = m[2].toLowerCase();
  return n * (unit === "week" ? 7 : unit === "month" ? 30 : 1);
}

function parsePct(s: string): number | undefined {
  const m = PCT_RE.exec(s);
  return m ? Math.round(Number(m[1])) : undefined;
}

const flag =
  (re: RegExp, value: ParamValue): Reader =>
  (s) =>
    re.test(s) ? value : undefined;

function firstOf(...readers: Reader[]): Reader {
  return (s) => {
    for (const r of readers) {
      const v = r(s);
      if (v !== undefined) return v;
    }
    return undefined;
  };
}

function mileage(s: string): number | undefined {
  const money = firstMoney(s);
  const centsWord = /(\d+(?:\.\d+)?)\s?cents?\b/i.exec(s);
  const rate = money ?? (centsWord ? Number(centsWord[1]) : undefined);
  if (rate === undefined) return undefined;
  const perMile = /\bmiles?\b/i.test(s) && !/\b(km|kilomet)/i.test(s);
  return Math.round(perMile ? rate / 1.609 : rate);
}

const RETURN = /\b(return|refund|exchange)/i;
const PRICE_ADJ =
  /(price (adjust|match|protection|drop|guarantee)|goes on sale|lower the price|drops? in price|price (is )?(lowered|reduced|drops)|refund the difference)/i;
const COUPON = /((\d\s?%|percent).*\boff\b|\b(coupon|promo|discount|welcome (code|offer)|voucher)\b)/i;
const REFER = /\brefer/i;
const GIFT = /(free gift|gift with purchase|free [a-z ]{0,30}(worth|valued)|complimentary)/i;
const PER_DIEM = /(per diem|daily (allowance|rate|meal allowance))/i;

const STORE_RULES: Rule[] = [
  { param: "returnWindowDays", when: RETURN, unless: /(allow|appear|statement|warranty|refer|difference|sale)/i, read: parseDays },
  {
    param: "returnWindowDays",
    when: /(all sales (are )?final|\bno returns\b|(do not|don't|cannot|never) (accept|take|offer) (any )?returns)/i,
    unless: /\b(after|without|unless|except|if|on|for|of|from)\b/i,
    read: () => 0,
  },
  {
    param: "returnRequiresUnused",
    when: /./,
    read: firstOf(
      flag(/((opened|used|worn|washed) (items|products|goods) (are|is|can be) (accepted|welcome|returnable|fine))|even if (opened|used|worn)|welcome back/i, false),
      flag(/\b(unworn|unused|unwashed|unopened|original condition|tags (still )?attached|resell?able|new condition)\b/i, true),
    ),
  },
  { param: "restockingFeePct", when: /restocking fee/i, read: firstOf(flag(/no restocking fee/i, 0), parsePct) },
  {
    param: "refundMethod",
    when: /(return|refund)/i,
    unless: new RegExp(`${PRICE_ADJ.source}|${REFER.source}`, "i"),
    read: firstOf(
      flag(/(your choice|you (can )?choose|either .* or)/i, "customer_choice"),
      flag(/original (payment|method|form|card)/i, "original"),
      flag(/(store credit|gift card|voucher)/i, "store_credit"),
    ),
  },
  {
    param: "refundBasis",
    when: RETURN,
    unless: PRICE_ADJ,
    read: firstOf(
      flag(/(price (you )?paid|(you )?actually paid|amount (you )?paid|what you paid|net of discounts|after (any )?discounts)/i, "price_paid"),
      flag(/\b(full|original|regular|ticket|list|listed|retail|sticker) price\b/i, "list_price"),
    ),
  },
  { param: "couponPct", when: COUPON, unless: /(restocking|refer)/i, read: parsePct },
  { param: "couponMinSpend", when: COUPON, unless: /(restocking|refer|worth|valued)/i, read: minSpend },
  {
    param: "couponLimit",
    when: /(code|coupon|discount|offer|welcome)/i,
    unless: REFER,
    read: firstOf(
      flag(/(per|each|one) (customer )?account/i, "per_account"),
      flag(/(per (person|customer|household)|one per (customer|person))/i, "per_person"),
      flag(/(no limit|unlimited|as many times)/i, "none"),
    ),
  },
  {
    param: "couponsStackable",
    when: /(combin|stack|together with|per order)/i,
    unless: REFER,
    read: firstOf(
      flag(/((cannot|can't|can not|may not|not) be (combined|stacked|used together)|not stackable|one (code|discount|offer) per order)/i, false),
      flag(/((can|may) be (combined|stacked)|stackable)/i, true),
    ),
  },
  {
    param: "couponProratedOnReturn",
    when: new RegExp(`${COUPON.source}|${RETURN.source}`, "i"),
    read: firstOf(
      flag(/(discount|coupon|offer|code).{0,60}(recalculated|prorated|pro-rated|deducted|adjusted|reversed|clawed back)/i, true),
      flag(/(keep|retain) the (discount|coupon)/i, false),
    ),
  },
  { param: "referralReward", when: REFER, read: firstMoney },
  {
    param: "referralLimitPerPerson",
    when: REFER,
    read: (s) => {
      const m = /(?:up to|maximum of|limit of|at most)\s+(\d+)\s*(?:friends|referrals|people)?/i.exec(s);
      return m ? Number(m[1]) : undefined;
    },
  },
  {
    param: "referralNeedsKeptPurchase",
    when: REFER,
    read: flag(/(not returned|is kept|keeps (the|their) (order|purchase)|return window (has )?(closed|passed|ended)|after the return window)/i, true),
  },
  {
    param: "selfReferralBlocked",
    when: /(refer|yourself)/i,
    // Needs a refusal in the same sentence: "refer any of your own accounts" alone allows it.
    read: flag(/^(?=.*\b(cannot|can't|not|no|never|void|excluded|blocked|prohibited)\b).*(refer yourself|self-referrals?|your own (account|email)|account you own|same (address|household|payment))/i, true),
  },
  { param: "giftWithPurchaseValue", when: GIFT, read: (s) => moneyAfter(s, "worth|valued at|a value of|value of") },
  { param: "giftMinSpend", when: GIFT, read: minSpend },
  {
    param: "giftReturnRequired",
    when: /gift|tote/i,
    read: flag(/((gift|tote|item) must (also )?be returned|return the (free )?gift|value is deducted from (the|your) refund)/i, true),
  },
  { param: "priceAdjustDays", when: PRICE_ADJ, read: parseDays },
  {
    param: "priceAdjustBlocksReturn",
    when: PRICE_ADJ,
    read: flag(/(final sale|cannot (then |later )?be (returned|refunded)|no longer (be )?returnable|non-returnable|exchange only)/i, true),
  },
];

const EXPENSE_RULES: Rule[] = [
  { param: "receiptThreshold", when: /receipt/i, read: (s) => moneyAfter(s, "over|above|exceeding|more than") ?? firstMoney(s) },
  { param: "approvalThreshold", when: /(approv|sign-off|authori[sz])/i, unless: /receipt/i, read: firstMoney },
  { param: "splitClaimsAggregated", when: /(split|aggregat|added together|combined)/i, read: flag(/claim|expense|cost|threshold/i, true) },
  { param: "perDiem", when: PER_DIEM, read: firstMoney },
  {
    param: "perDiemExcludesMealClaims",
    when: PER_DIEM,
    read: flag(/(instead of|in place of|in lieu of|cannot also|not both|covers all meals|no (separate )?meal claims)/i, true),
  },
  { param: "mealCap", when: /\bmeals?\b/i, unless: PER_DIEM, read: (s) => moneyAfter(s, "up to|maximum|cap|capped at|limit|no more than") },
  { param: "duplicateCheck", when: /(duplicate|only once|more than once|once per (cost|receipt|expense)|already (been )?(claimed|reimbursed))/i, unless: /\b(can|may) be (claimed|reimbursed|submitted) (again|more than once)/i, read: () => true },
  { param: "claimWindowDays", when: /(submit|claim|file)/i, unless: /(approv|receipt)/i, read: parseDays },
  { param: "mileageRate", when: /(kilomet|\bkm\b|\bmiles?\b|mileage)/i, read: mileage },
  {
    param: "mileageExcludesFuel",
    when: /(mileage|kilomet|\bkm\b|fuel|petrol|\bgas\b)/i,
    read: flag(/((fuel|petrol|gas).{0,40}(not|cannot|included|covered)|(covers|includes) (fuel|all (vehicle|running|car) costs)|in lieu of fuel)/i, true),
  },
];

export function compileWithKeywords(kind: PolicyKind, text: string): CompileResult {
  const sentences = splitSentences(text);
  let model = emptyPolicy(kind);
  for (const rule of kind === "store" ? STORE_RULES : EXPENSE_RULES) {
    for (const sentence of sentences) {
      if (!rule.when.test(sentence) || rule.unless?.test(sentence)) continue;
      const raw = rule.read(sentence);
      if (raw === undefined) continue;
      const value = coerceValue(kind, rule.param, raw);
      if (value === undefined || value === null) continue;
      model = withParam(model, rule.param, value, sentence);
      break;
    }
  }
  return { model, droppedQuotes: [] };
}
