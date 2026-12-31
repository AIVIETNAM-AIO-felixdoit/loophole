<p align="center">
  <img src="docs/banner.jpg" alt="Loophole: a store policy made of cheese, full of holes, with a mouse pulling a gold coin out of one of them" width="100%">
</p>

# Loophole

**Loophole helps shops and finance teams find out how their refund, promotion or expense policy can be gamed, proves each trick in a simulator, and rewrites the wording until the trick stops working.**

![The app during a run: the Patcher rewrites a clause, the Auditor checks it, and pink tape covers the sentence that had a hole](docs/demo.gif)

[![Live demo](https://img.shields.io/badge/demo-loophole--policy.vercel.app-f6b8c6)](https://loophole-policy.vercel.app)
[![Demo video](https://img.shields.io/badge/video-2%20min%2036%20s-c4122f?logo=youtube&logoColor=white)](https://youtu.be/9uTuXJQhVxM)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs)](https://nextjs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Supabase](https://img.shields.io/badge/Supabase-Postgres-3fcf8e?logo=supabase&logoColor=white)](https://supabase.com)
[![License: MIT](https://img.shields.io/badge/license-MIT-1b2a80)](LICENSE)

- **[Live demo](https://loophole-policy.vercel.app)**: runs in the browser, no account; paste your own policy or start from one of three samples
- **[Demo video](https://youtu.be/9uTuXJQhVxM)** (2 min 36 s)
- **[A finished run](https://loophole-policy.vercel.app/runs/e46b8028-7596-4004-938e-61fdbbdf20ad)**: what the agents found and changed, saved with every step
- Built from scratch during the **Zyrelyx Global AI Hackathon** (Devpost, December 1 to 31, 2026), solo entry

## The problem

A clothing shop writes: "You can return any item within 30 days of delivery for a full refund of the original price." A customer buys a $160 jacket, wears it to a party and sends it back. They get $160. Nothing in the policy says the item has to be unused, so the shop has no wording to refuse it with.

The same policy gives 15% off orders of $80 or more, a free tote above $150, and a refund of the difference if a price drops. Each rule is reasonable alone. Together they let one customer get back more than they paid.

Whoever writes these policies usually finds the holes from the losses. Asking a chatbot to review the text gives a list of things that might be wrong, with no way to tell which are real, and no check that the suggested wording fixes anything or leaves ordinary customers alone.

## What it does

Paste a policy, or pick a sample, and press **Find the loopholes**. A run takes about 40 seconds on the samples. The agents' work appears live: ideas tried, ideas turned down, holes punched through the sentence at fault, and pink tape where the new wording goes.

| Agents at work | A proven loophole | The fixed policy |
| --- | --- | --- |
| ![Routing slip listing the compiler, four attackers, simulator, patcher and auditor with their counts](docs/screenshot-agents.png) | ![Yellow receipt listing each step of a trick and the money lost](docs/screenshot-proof.png) | ![Policy text with the new clauses highlighted in pink](docs/screenshot-fixed.png) |

1. The Compiler reads the policy into typed rules. Every rule it reads must quote the policy word for word.
2. Attackers propose ways to game those rules, side by side: the Collector opens extra accounts, the Returner plays with refund timing, the Stacker combines offers, and for expense policies the Clerk files claims. The Fuzzer searches action sequences without a model.
3. The Simulator plays each idea step by step and counts the money. An idea with no loss is turned down.
4. The Patcher rewrites the clause at fault. A separate model call then reads only the new clause and must arrive at the same rule.
5. The Auditor replays the trick and its variants on the new rules, searches the fixed rules for tricks that did not work before, and checks nine honest customers or employees who must end up no worse off and no better off than they should.
6. The attackers go again on the fixed policy, for up to three rounds.
7. Copy the fixed policy, share the saved run, or download the tricks as a test file for the next time the policy changes.

The yearly loss on screen is the loss per attempt times a number of attempts you type in. Treat it as an illustration: the attempts are your assumption, and the loss per attempt depends on the prices in the trick the agents chose, so it changes between runs of the same policy.

## How it works

Models propose, code decides. No model can mark a loophole as real or as closed.

```mermaid
flowchart TD
  P[Policy text] --> C[Compiler: typed rules with quotes]
  C --> A[Collector, Returner, Stacker or Clerk]
  C --> F[Fuzzer, no model]
  A -->|plans| S[Simulator and loss rules]
  F -->|plans| S
  S -->|proven loopholes| R[Patcher: new wording]
  R --> I[Read-back of the new clause alone]
  I --> D[Auditor: replay, variants, new search, honest customers]
  D -->|fails, up to 3 tries| R
  D -->|round passed| A
  D --> O[Fixed policy and replay tests]
```

The simulator knows eight kinds of loss, for example a refund larger than what was paid, a used item refunded in full, an expense paid twice, or a claim split to stay under the approval limit.

- [`src/engine`](src/engine): simulator, loss rules, fuzzer, honest customers and auditor, all plain TypeScript with no model
- [`src/orchestrator/run.ts`](src/orchestrator/run.ts): the pipeline as an event stream, with a checked [state machine](src/orchestrator/machine.ts) for its phases
- [`src/orchestrator/agents`](src/orchestrator/agents): the compiler, attacker and patcher prompts, with their outputs validated by Zod
- [`src/llm/generate.ts`](src/llm/generate.ts): timeouts, retries with backoff, and the circuit breaker
- [`src/storage`](src/storage): the append-only event log in Supabase; a saved run is rebuilt by replaying its events
- [`src/components`](src/components): the interface

### When something goes wrong

Each model request has 25 seconds and two retries, and an answer that fails validation is asked for once more. After three failures in a row the breaker opens, and the run continues without a model: a keyword reader compiles the policy, the Fuzzer attacks, and tested templates supply the wording. The page says when this happens. Text with no readable rules is refused instead of attacked. A whole run stops after 240 seconds and reports what it has, with unfinished holes listed as open.

Policy text is untrusted. It goes into prompts between markers with a random code that the text cannot contain, and model output can only change the few rules allowed for that loophole. The API allows 10 runs an hour per address, counted on each server instance, and stops using the model after about 120 runs an hour across all instances. Tables have row level security with no public policies, and the keys stay on the server. Pasted text is saved with the run and readable by anyone who has its link, which the page says before you start.

## What is real and what is simulated

| Part | Status |
| --- | --- |
| Agents, simulator, fixes, saved runs, replay command | Working, on live model calls |
| Customers and employees | Simulated. No real accounts, orders or claims are used |
| The three sample policies and the 24 evaluation policies | Written for this project. The companies do not exist |
| Yearly loss | Loss per attempt from the simulator, times the attempts you enter |

## Results

The test set is 12 synthetic policies with 21 planted loopholes; three of them are tight policies with nothing to find. They were written separately from the 12 development policies. All model calls used `muse-ember-1.1`. We ran the set three times, and each cell shows the three runs in order, out of 21 for found and closed.

| | Found | False alarms | Closed |
| --- | --- | --- | --- |
| One prompt to the same model | 18, 18, 16 | 3, 3, 3 | does not fix |
| Fuzzer alone, given correct rules | 21, 21, 21 | 2, 2, 0 | does not fix |
| Loophole, from the policy text | 21, 21, 21 | 2, 2, 2 | 17, 21, 21 |

**The first run is the fairest one for closing.** It closed only 17. We fixed the causes using the development policies and ran again. The two false alarms are both on one policy that accepts no returns. After the second run a code review found a simulator bug that still allowed a return on the same day, and the third run is after that fix. By then we had seen the test set, so the later numbers show the current state and are not a blind test.

The two alarms stayed in the third run because the Compiler had left "no returns" out instead of recording zero days. That is fixed too. We checked it on three new no-return policies, which gave no alarms, and did not run the test set a fourth time.

All three files are in the repository: [first](eval/results.first-run.json), [second](eval/results.second-run.json), [third](eval/results.json). The demo video shows the first two runs.

The Fuzzer row starts from rules written by hand, so it shows that the search itself misses nothing on this set. The models are what make it work from ordinary text, and they write the fixes.

```bash
npm run eval                          # test set, needs a model key
EVAL_SET=development npm run eval     # development set
```

`npm test` runs 345 tests without a network connection. They cover the simulator, each loss rule, the honest customers, the auditor, provider failures, prompt fencing, rate limits, storage and the interface state. All pass.

## Run it locally

Requires Node.js 22.13 or newer.

```bash
git clone https://github.com/AIVIETNAM-AIO-felixdoit/loophole.git
cd loophole
npm ci
cp .env.example .env.local   # optional, see below
npm run dev
```

Open http://localhost:3000. With no keys at all it still runs, using the keyword reader, the Fuzzer and the templates.

| Variable | Default | Meaning |
| --- | --- | --- |
| `META_API_KEY` | none | Meta Model API key, used first when set |
| `META_MODEL` | `muse-spark-1.3` | The live demo uses `muse-ember-1.1` |
| `META_REASONING_EFFORT` | `low` | `minimal`, `low`, `medium`, `high` or `xhigh` |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | none | Saves runs. Without them runs stay in memory. Run [`0001_runs.sql`](supabase/migrations/0001_runs.sql) once in the SQL editor |

Anthropic and any OpenAI-compatible endpoint also work; see [`.env.example`](.env.example).

To guard a policy after a run, download the tests and replay them. The command exits with 1 if any trick still works, so it can run in CI. Reading a new text is best done with a model key set; without one the keyword reader is used, which understands less.

```bash
npm run replay -- loophole-tests-<run>.json                  # the fixed rules in the file
npm run replay -- loophole-tests-<run>.json new-policy.txt   # a later version of the text
```

## Bugs we fixed

**Holes marked closed that were not.** An early version replayed only the exact trick it had found. A fix that blocked that trick by accident counted as closed, and a small variation still worked. The Auditor now also replays variants and runs a new search on the fixed rules.

**A fix in the rules that the wording did not say.** The Patcher could change the right rule and write a sentence that never mentioned it, and the replay passed because it used the rule. Now a separate call reads the new clause alone, and the fix is rejected unless that reading contains the change. If that call fails, a tested template is used instead.

**Fixes that gave money away.** The Auditor first checked only that honest customers did not lose anything, so it would accept a fix that raised a referral bonus to $100,000. It now also rejects a fix that leaves them better off than before.

Smaller fixes: patches that dropped unrelated terms, a restocking fee counted as harm to the shop, and saved links shown for runs that were not stored. Each has a regression test in [`src/engine`](src/engine) or [`src/orchestrator`](src/orchestrator).

## Limitations

- **Only eight kinds of loss.** A trick outside them, such as reselling or chargebacks, is not found. "No loopholes found" means none of these eight.
- **The evaluation is small and synthetic.** No real company has tested it, and we make no claim about money saved.
- **The Compiler can misread a sentence.** It must quote the policy, but a real quote can still support a wrong reading. The rules it read are shown so a person can check them.
- **The new wording is not legal advice.** Someone responsible for the policy should read it before publishing.
- **English only**, up to 8,000 characters per policy.

## What's next

1. Try it with a few real shops and compare the tricks it finds with their past refund cases.
2. Let a user correct a misread rule before the attackers start.
3. Add warranty and subscription policies, each with its own loss rules.
4. A GitHub Action that runs the replay when a policy file changes.

## Third-party components

[Next.js](https://nextjs.org), [React](https://react.dev), [Tailwind CSS](https://tailwindcss.com), [Motion](https://motion.dev), [Zod](https://zod.dev), [supabase-js](https://github.com/supabase/supabase-js) and [Vitest](https://vitest.dev) are MIT licensed. [TypeScript](https://www.typescriptlang.org) is Apache 2.0. The [Archivo](https://fonts.google.com/specimen/Archivo) typeface uses the SIL Open Font License. The project started from the `create-next-app` template. Agents call Meta's Muse Ember through the [Meta Model API](https://dev.meta.ai), and the demo is hosted on Vercel and Supabase.

Loophole is released under the [MIT license](LICENSE).
