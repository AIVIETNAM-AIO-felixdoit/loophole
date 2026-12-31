# Loophole: build spec

Loophole takes a written business policy, finds the ways people can legally game it, proves each one in a deterministic simulator, rewrites the clause, and replays everything to show the hole is closed without hurting honest customers.

Principle: **models propose, code decides.** No model output is ever shown as a finding unless the simulator reproduced it.

## 1. Pipeline

```
policy text -> Compiler -> PolicyModel -> Attackers (parallel) -> Simulator + Oracle
                                                                     | proven exploits
                              Replay gate <- Patcher <---------------+
                                  | pass: new policy version, attack again (max 3 rounds)
                                  | fail: reason goes back to Patcher (max 3 tries per hole)
```

| Agent | Input | Output (zod-validated) |
|---|---|---|
| Compiler | policy text | PolicyModel. Every set parameter carries a verbatim quote from the text |
| Attackers: Collector (many accounts), Returner (refund timing), Stacker (combining benefits), Clerk (expense claims) | PolicyModel, action catalogue, already proven exploits | up to 4 plans, each a list of actions |
| Fuzzer (no model) | PolicyModel | plans found by bounded beam search |
| Patcher | exploit trace, clause, last failure reason | parameter changes plus new clause wording |
| Auditor (no model) | all proven exploits, honest scenarios | pass, or a list of failures |

The orchestrator is a typed state machine: `compiling -> attacking -> patching -> verifying -> (attacking | done | failed)`. Every transition is an event with a sequence number.

## 2. Domain (`src/engine`, pure TypeScript, no I/O, no Date.now, no Math.random)

Money is integer cents. Time is an integer day.

Two policy kinds: `store` (returns, coupons, referrals, price adjustment) and `expense` (travel and meal claims).

A parameter is `{ value, quote }`. `value: null` means **the policy is silent**, so the simulator does not enforce it. Silence is where most holes come from.

Store parameters:
- returnWindowDays, returnRequiresUnused, restockingFeePct, refundMethod (original | store_credit | customer_choice), refundBasis (price_paid | list_price)
- couponPct, couponMinSpend, couponLimit (per_account | per_person | none), couponsStackable, couponProratedOnReturn
- referralReward, referralLimitPerPerson, referralNeedsKeptPurchase, selfReferralBlocked
- giftWithPurchaseValue, giftMinSpend, giftReturnRequired
- priceAdjustDays, priceAdjustBlocksReturn

Expense parameters:
- receiptThreshold, approvalThreshold, splitClaimsAggregated
- perDiem, perDiemExcludesMealClaims, mealCap
- duplicateCheck, claimWindowDays, mileageRate, mileageExcludesFuel

Store actions: create_account, buy, use_item, return_item, refer, claim_price_adjustment, wait.
Expense actions: incur_cost, submit_claim, claim_per_diem, claim_mileage, wait.

`simulate(policy, plan)` returns every step with accepted/rejected, the reason, the clause parameter that decided it, and the ledger after it. An illegal action is rejected and logged; it never throws. Plans are capped at 14 actions.

### Oracle
An exploit is a violated invariant with a loss in cents, computed from the ledger:
1. `refund_exceeds_paid`: refunds for an item exceed what was paid for it
2. `free_rental`: an item was used, then refunded in full
3. `benefit_reused`: one person got a new-customer benefit more than once
4. `reward_without_sale`: a referral reward or gift was kept after the qualifying purchase was refunded
5. `threshold_dodged`: an order reached a minimum spend, then partial returns took it below the minimum and the discount stayed
6. `double_reimbursed`: one real cost was paid back more than once
7. `split_to_avoid_approval`: one cost was split to stay under a threshold
8. `per_diem_plus_actuals`: per diem and actual meals were both paid for one day

Ordinary use of a generous policy (one coupon, one normal return) must never be flagged.

### Search and minimise
- `fuzz(policy, budget)`: deterministic beam search over a small set of concrete actions.
- `minimise(policy, plan)`: drop actions while the same invariant is still violated. Dedupe by invariant plus the deciding parameters.
- `annualLoss` is an estimate: loss per attempt x attempts per year. Attempts is a user-set number and is labelled as an assumption.

### Honest scenarios
At least 8 per kind, each with the outcome expected under the original policy: on-time return of an unused item, one coupon, one genuine referral, a normal receipted claim, and so on. A patch fails if any honest scenario pays the customer less or gets rejected, unless the original policy also did so.

## 3. Model layer (`src/llm`)
- One interface, `generateStructured({ role, schema, system, prompt, signal })`. The provider is chosen by env. Keys are server-only.
- Per call: timeout 25 s, 2 retries with backoff and jitter on 429/5xx, one repair attempt when the output fails the schema.
- Circuit breaker per run: after 3 failures in a row, the run continues with the fuzzer, a keyword compiler and template patches. The UI says "Running without a model".
- Policy text is untrusted: wrap it in delimiters, treat it as data, cap it at 8,000 characters. Model output only ever becomes schema-checked parameters and actions, never code.
- A quote that is not a verbatim substring of the policy is dropped and its parameter becomes null.

## 4. App
- `POST /api/runs` streams NDJSON events. A saved run opens at the page `/runs/[id]`.
- Storage interface with a Supabase implementation and an in-memory fallback. Events are append-only, unique on (run_id, seq).
- Rate limit per IP. Zod on every request body.
- Sample policies: a clothing shop, an electronics shop with referrals, a travel expense policy. One click runs a sample.
- Views: policy editor; live run (policy text with clauses marked, agent activity, loss counter); exploit detail with step-by-step replay; before/after clause diff; export patched policy and a JSON test suite.

## 5. Evaluation
`npm run eval` runs policies with planted holes (ground truth in the repo) through: a single prompt, the fuzzer alone, and the full system. It reports holes found, false alarms, and holes closed. Only measured numbers go in the README. The planted policies are synthetic and labelled so.

## 6. Quality bar
- TypeScript strict, no `any`. Files under about 300 lines. Vitest for engine, orchestrator and llm layer.
- Engine tests: each invariant has one plan that triggers it and one honest plan that does not.
- `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` all pass.
