# Demo video script

A screen recording of one swap, about 2 minutes after cutting the waits. Use it on its own, or as the screen track of the pitch in `PITCH_SCRIPT.md`. Record at 1280 × 800 or larger.

Before recording:
- Deploy the demo (`DEPLOY.md`, step 5) and open its `/private` page. If you record a local copy instead, keep the caption "local Worker, public testnets" on screen.
- Have a BNB Chain wallet with at least 0.0006 tBNB on BNB Smart Chain testnet. Hide other tabs, seed phrases and recovery words.

| Time | Screen | Say |
|---|---|---|
| 0:00 | The `/private` page | "This page swaps testnet BNB for ZEC that arrives in the shielded pool." |
| 0:10 | Press **Create a test address**, or paste a `utest1` address | "The address is made in this browser. It is never sent to the site." |
| 0:20 | Choose 0.0001, connect the wallet | "The wallet switches itself to BNB Smart Chain testnet." |
| 0:30 | Press **Lock**, approve in the wallet | "One approval. The BNB is locked in the contract under the hash of a secret only this browser knows." |
| 0:45 | Step 2 turns green. Open **View on Zcash** | "The counterparty locked ZEC under the same hash. Anyone can see the lock, but not who will receive the coins." |
| 1:00 | The proof progress bar | "The browser is building the zero-knowledge proof. This takes about half a minute." |
| 1:20 | **Shielded**, with the amount found in the test address | "The ZEC is in the shielded pool. The explorer shows that coins entered the pool, not where they went." |
| 1:35 | Open **View on BscScan** for the release | "Revealing the secret paid the counterparty. The same hash appears in both BNB Chain transactions." |
| 1:45 | **Save receipt**, open **Check a receipt**, load the file | "A receipt opens this one payment. Five checks, read from both chains by this browser." |
| 2:00 | The demo URL | "Testnet only, and not audited." |

Cut the waits for block confirmations and caption them "waiting for blocks, sped up". Do not say "anonymous" or "untraceable": the paying wallet, the amount and the link between the two locks are public.
