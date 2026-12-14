# The support chat assistant

The automated replies in the store chat («الدعم الآلي») come from two layers:

1. **Claude** (`src/lib/support/understand.server.ts` + `claude.server.ts`) reads
   the shop's facts and the customer's message and returns a structured hint:
   intent, a reply in the customer's language (Arabic, English, Soranî Kurdish
   in Arabic script, Turkish), the products and help article it means, and
   whether a person is needed.
2. **The scripted engine** (`src/lib/support/engine.ts`) uses Claude's reply only
   when it passes `generatedReplyIsSafe()` (no refund or discount promise, no
   request for a secret, no price that is not in the catalogue, an order, the
   member's wallet or the delivery fees). Otherwise, and whenever there is no
   hint, it answers from its own rules.

## Switching it on and off

| Setting | Where | Effect |
|---|---|---|
| `ANTHROPIC_API_KEY` | Worker secret: `bunx wrangler secret put ANTHROPIC_API_KEY` | Without it nothing is sent to Claude and every reply is scripted. Delete the secret to switch the AI off. |
| `ANTHROPIC_MODEL` | `vars` in `wrangler.jsonc` | Default `claude-haiku-5-5` (the cheapest model, $0.10 / $0.50 per million input / output tokens for prompts up to 100K tokens). |

## What is sent, and what never is

- A message that looks like a password, card number, CVV or code is **not sent
  at all**; the conversation history is sent with such values replaced by `•••`.
- Only the sanitised support context (`src/lib/support-context.server.ts`):
  public catalogue fields, the member's own orders and wallet, the shop's
  settings. Never cost, supplier, admin or other members' data.
- The current message once (the stored copy is dropped from the history).

## Cost and limits

- The prompt has two parts. The **shop part** (instructions, payment and
  top-up methods, delivery fees, policies, help articles; about 2–3K tokens)
  is the same bytes for every customer and carries the cache breakpoint, so it
  is billed at the cache-read rate after the first message in any 5 minutes.
  The **customer part** (name, orders, wallet, matched products, last six
  turns, the message) comes after it and is never cached.
- Effort `low`, `max_tokens` 1500 (room for a little thinking plus a
  few-sentence JSON reply), structured outputs with a JSON schema.
- 8 seconds for the whole call, one SDK retry at most. After a failure the
  isolate stays scripted for 30 seconds (10 minutes after a rejected key or
  request). A refusal or a reply cut off at `max_tokens` is not used.
- One log line per call, counts only:
  `[support/claude] model=… stop=… ms=… in=… out=… cache_read=… cache_write=…`.
  If `cache_read` stays 0 across messages a few seconds apart, something in
  the shop part changed per request.
