# AI Session Log — Bot Design & Escalation Thresholds
**Tool:** Claude Code (claude-sonnet-4-6)  
**Date:** April 2026  
**Session:** Bot design — conservative vs. liberal answering strategies

> Lightly edited for clarity. This log captures why the support bot is intentionally conservative around payments, contracts, and judgment calls.

---

## Context

The support bot section required a decision on when the bot should answer vs. escalate to a human. The default AI behavior — answer everything and append disclaimers to uncertain answers — is wrong for creator financial operations. This exchange covers the disagreement and the outcome.

---

## Exchange — Answering vs. Escalating

**Me:**
> Design the bot's escalation logic. When does it answer, when does it hand off?

**Claude (initial suggestion):**
> The bot should attempt to answer all queries, with confidence-based language adjustment. High confidence: direct answer. Medium confidence: answer with hedge ("based on the information I have..."). Low confidence: answer with strong disclaimer and offer to escalate.

> For payment disputes, it can attempt an answer based on the payment record and append "please contact support if this doesn't match your records."

**Me:**
> No. A wrong financial answer is worse than an honest "I'm not sure, let me get a human." Creator trust depends on this. What's the failure mode if the bot gives a wrong payment figure with a disclaimer?

**Claude:**
> The creator acts on the wrong number. Even with the disclaimer, people anchor on the first answer they see. For payment disputes, a wrong answer with a soft disclaimer can trigger more disputes, not fewer.

**Me:**
> Right. So the rule for payment disputes — and anything involving money, legal language, or contract terms — is: if the bot can't cite the specific source record (payment_id, contract_id, campaign_id), it escalates immediately. No hedged answer. No disclaimer. Just: "I'm connecting you with someone who can check this directly."

**Claude (updated design):**
> That's the correct framing. Here's the threshold model:
>
> - **≥ 0.85 confidence AND citation available:** Answer directly, cite source record
> - **0.65–0.85 confidence:** Answer with soft qualifier ("based on your contract dated X..."), show citation
> - **< 0.65 confidence:** Escalate to human, no answer attempt
> - **Payment disputes / legal / contract language:** Escalate regardless of confidence — the downside of being wrong is too high

**Me:**
> Add a fourth trigger: any query where the bot would need to make a judgment call the creator will hold 8x accountable for. "Will I be paid?" is a judgment call. "When was my last payment sent?" is a lookup.

**Claude:**
> Good distinction. Lookup queries (factual, sourceable from DB) → answer if confidence is high. Judgment queries (predictive, evaluative, financial commitment) → always escalate. Add this as its own escalation trigger.

**Outcome:** The final bot design uses explicit escalation triggers: low confidence, missing citation, payment disputes, legal/contract language, and judgment calls. The bot answers only when it can cite a `source_id` or KB chunk ID.

---

## Why This Matters Architecturally

The conservative bot design has a second-order benefit: it makes the AI usage *auditable*. Every bot response includes the source citations it used. Every escalation is logged with the `bot_message_id` that triggered it. This means:

1. You can measure bot accuracy (% of answers that a human later contradicted)
2. You can improve the KB based on escalation clustering
3. You can show creators exactly why a decision was made

This is the difference between a bot that *reduces* support load and one that *shifts* it (from immediate to delayed complaints about bot errors).

---

*These logs are lightly edited excerpts from the Claude Code session that produced this submission.*
