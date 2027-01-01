# Video pitch script

Target: 2 minutes 40 seconds, about 370 spoken words. Record the screen at 1280 × 800 or larger on the deployed demo, with a wallet that already holds testnet BNB.

Record one real swap from start to finish first. Waiting for blocks takes several minutes, so cut the waits and show a caption such as "waiting for blocks, sped up".

---

**0:00 to 0:20 · The problem**
*Screen: a BNB wallet's page on the testnet explorer.*

> Anyone who knows your BNB address can see what you hold and everyone you pay. Zcash fixes that with shielded payments. But moving from BNB to ZEC usually means giving a service your Zcash address, and getting the coins at a transparent one.

**0:20 to 0:40 · What we built, and what existed before**
*Screen: zecroute.com, then the demo's `/private` page.*

> ZEC Route is an existing app. It went live on December 6th, before this hackathon, as a swap site that delivers to transparent addresses. For the hackathon I built something new, as an individual developer: a private route from BNB to shielded ZEC, and the BNB Chain contract that settles it.

**0:40 to 1:05 · Start a swap**
*Screen: get a shielded address in the browser, choose an amount, connect the wallet, approve.*

> I pick an amount and a shielded address. That address stays in this browser. The contract only gets a salted commitment to it. I approve one transaction, and my test BNB is locked under the hash of a secret that only my browser knows.

**1:05 to 1:40 · Shield it**
*Screen: ZEC lock appears, proof is built, "shielded" state.*

> The counterparty sees the lock and locks ZEC on Zcash under the same hash. My browser checks that on chain. Then it builds a zero-knowledge proof, right here, and moves the ZEC straight into the shielded pool. Doing that reveals the secret, and the secret pays the counterparty on BNB Chain. Either both sides complete, or both can take their money back.

**1:40 to 2:00 · Prove it**
*Screen: BscScan claim, Zcash explorer, then the receipt page showing five passes.*

> Here are the transactions. On Zcash you can see that coins entered the shielded pool, but not where they went. If I need to prove this payment, I share a receipt. It opens this one payment and nothing else, and anyone can check it against both chains.

**2:00 to 2:20 · Why it matters for BNB Chain**
*Screen: architecture diagram from `SUBMISSION.md`.*

> BNB users get native, shielded ZEC. No wrapped token and no custodian. The contract has no owner, no fee and no upgrade key, so any wallet or app on BNB Chain can use it with its own counterparty.

**2:20 to 2:40 · Where it stands**
*Screen: test output, then the demo URL and repository URL.*

> This runs on testnets today. It has not been audited, the demo has one counterparty, and our live site has no completed swaps yet, so we are showing working infrastructure, not usage. Next come an audit, more counterparties, and the way back from shielded ZEC to BNB. Try it at the link below.

---

## Before you publish

- Say the "existing app" line in full. The rules require pre-existing work to be disclosed.
- Do not mention users, volume or partners.
- Do not say "anonymous" or "untraceable". The paying wallet, the amount and the link between the two locks are public.
- Mention Noir Wallet only if you tested the swap with the real extension.
- Hide seed phrases, recovery files and other tabs.
- If a take uses the local demo, show the caption "local test networks". Local transactions do not appear on public explorers.
