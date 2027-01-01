# ZEC Route Private: BNB in, shielded ZEC out

**One line:** swap BNB for ZEC that lands directly in the Zcash shielded pool, settled by a contract on BNB Chain with no custodian, while your Zcash address never leaves your browser.

**Track:** Shielded Labs × NoirWallet, Bringing ZEC to BNB Chain

| | |
|---|---|
| Demo | Not deployed yet. `DEPLOY.md` step 5 gives the commands; the address will be `zecroute-hackathon.sbae36175.workers.dev/private` |
| Code | *(public repository URL)* |
| Video | *(URL)* |
| X post | *(URL)* |
| Networks | BNB Smart Chain testnet (97) and Zcash testnet |

## What existed before, and what is new

**ZEC Route (zecroute.com) is a pre-existing app. It launched on 2026-12-06, before this hackathon began on 2026-12-15.** It is a swap site between ZEC and other assets that uses the NEAR Intents 1Click API and delivers ZEC to transparent addresses. We do not submit that part as hackathon work. It has 0 completed swaps so far, so we make no usage claims.

**The hackathon work is the private route from BNB to shielded ZEC, and the BNB Chain contract that settles it.** It was built by an individual developer.

The public repository has a single squashed commit: for publication, the full development history (which also held deployment-only values) was squashed into one commit. The split below is therefore by folder, not by commit.

| | Folders | Contents |
|---|---|---|
| Pre-existing (not submitted) | `live/`, `shared/`, `zecroute/`, `deploy/`, `patches/`, `build.mjs`, root `wrangler.toml` | The zecroute.com source, imported unchanged except that two analytics/IndexNow values now come from environment variables |
| New (hackathon work) | `contracts/`, `zcash-prover/`, `hackathon/` (incl. `/private` page and receipt verification), `package-lock.json`, submission `*.md` | Everything in the table below |

| New work | Where |
|---|---|
| Pinned dependencies | `package-lock.json` |
| `ShieldedSwapVault` contract, 14 tests, deploy script | `contracts/` |
| Zcash lock script, transaction signing, and the prover that claims into the shielded pool from a browser | `zcash-prover/`, `hackathon/lib/zcash.js` |
| Counterparty service, demo Worker, swap page, wallet connection, receipts and their checker | `hackathon/` |
| Failure and refund tests, public testnet proof script | `hackathon/test/`, `hackathon/scripts/proof.mjs` |
| Worker start-up cost | `hackathon/worker.js` |
| Public testnet runs and submission documents | `hackathon/proof/`, `hackathon/scripts/proof.mjs`, `*.md` |
| Smaller demo amounts, a browser run on the public testnets, CPU measurement | `hackathon/` |

Check it yourself: the pre-existing folders above contain only the zecroute.com site; all hackathon code lives in `contracts/`, `zcash-prover/` and `hackathon/`. Libraries we use but did not write include the Zcash Rust crates, `@noble/curves`, `@noble/hashes`, `@noir-wallet/sdk` and forge-std.

## The problem

A BNB address is an open book: anyone who knows it can read its balance and history. Zcash's shielded pool hides both, but getting there from BNB usually means trusting a service with the coins, telling it your Zcash address, and receiving at a transparent address first. Each of those leaves a record that ties the two identities together.

## The ZEC use case

A BNB holder picks an amount, approves one transaction, and ends up with native ZEC in the shielded pool.

1. The browser makes a secret and locks BNB in `ShieldedSwapVault` under its SHA-256 hash.
2. The counterparty sees the lock and locks ZEC on Zcash under the same hash.
3. The browser checks that ZEC lock on chain, builds a zero-knowledge proof locally, and moves the ZEC straight into a shielded note. Doing so reveals the secret.
4. The counterparty uses the revealed secret to collect the BNB.

If step 2 never happens, the secret is never revealed and the user takes the BNB back after three hours. If step 3 never happens, the counterparty takes its ZEC back first, then the user takes the BNB back.

## Value to BNB Chain

- **Native shielded ZEC for BNB users**, with no wrapped token and no bridge holding funds.
- **Settlement on BNB Chain.** The contract decides who gets paid. It has no owner, fee, pause or upgrade path.
- **Reusable.** Any wallet or app can use the contract with its own counterparty. It also accepts swaps in the other direction, although this demo does not build that side.
- **Privacy with proof.** A user can disclose one payment to an accountant or a merchant without opening anything else.

## Architecture

```mermaid
flowchart LR
  subgraph Browser["User's browser"]
    UI["Swap page"]
    Seed["Secret and keys<br/>one seed per swap"]
    Prover["Zcash prover (WASM)"]
  end
  subgraph BNB["BNB Smart Chain testnet"]
    Vault["ShieldedSwapVault<br/>hash lock, salted commitments"]
  end
  subgraph ZEC["Zcash testnet"]
    HTLC["Hash-locked ZEC (P2SH)"]
    Pool["Ironwood shielded pool"]
  end
  Maker["Counterparty<br/>Cloudflare Worker and D1"]
  Check["Receipt check<br/>any browser"]

  Seed --> UI
  UI -- "1 lock BNB" --> Vault
  Vault -. "sees the lock" .-> Maker
  Maker -- "2 lock ZEC, same hash" --> HTLC
  HTLC -. "checked on chain" .-> Prover
  Seed --> Prover
  Prover -- "3 claim with proof, reveals secret" --> Pool
  HTLC --> Pool
  Pool -. "secret is public now" .-> Maker
  Maker -- "4 claim BNB with secret" --> Vault
  UI -. "receipt, only if the user shares it" .-> Check
  Vault -.-> Check
  Pool -.-> Check
```

## Why this design

We compared it with the other ways to meet the track's brief.

| Option | Why not |
|---|---|
| Link BNB to the existing swap site | The site already does this. A third party holds the funds in transit and delivery is transparent |
| Wrapped ZEC on BNB Chain | Needs a custodian or bridge, and the token is as public as any other |
| Only a contract that records commitments | Verifiable on BNB Chain, but no ZEC moves |
| **Hash-locked swap claimed into the shielded pool** | **Chosen.** Both chains enforce the outcome, real native ZEC moves, and the receiving address stays hidden |

Zcash's shielded pool has no hash locks, so the ZEC passes through a transparent script for a few minutes. The claim goes from that script directly to a shielded note, with no transparent address belonging to the user in between.

## Privacy: what is hidden and what is not

| Hidden | Visible |
|---|---|
| The user's Zcash address: from the public, from the counterparty and from us. The contract stores only a salted commitment | The BNB wallet that paid, the amount and the time |
| What the user does with the ZEC afterwards | That the two locks are one swap, because they share a hash |
| The user's Zcash balance and other payments | That the ZEC entered the shielded pool |

More limits:
- The Zcash node the browser uses can see its IP address.
- Fixed amounts make swaps look alike, but on a quiet testnet that gives little cover.
- Moving the ZEC out again soon, in the same amount, could link the two ends.
- Sharing a receipt reveals that payment for good to whoever holds it.

## Safety choices

- **Time locks.** The BNB lock outlasts the ZEC lock by at least 75 minutes, so the counterparty can always use a revealed secret. The browser refuses to reveal it with less than 20 minutes left.
- **Secret length.** The Zcash script accepts only 32-byte secrets. Otherwise a user could claim the ZEC with a secret of another length that the BNB contract can never accept.
- **Checks before paying.** The browser recomputes the quote and the swap id before the wallet opens, and reads the ZEC lock from the chain instead of trusting our server.
- **Recovery.** A swap survives a reload. A downloadable file can finish or refund it elsewhere.
- **No double payment.** The counterparty saves each signed transaction before sending it, so a crash resends the same one.

## How it was tested

- 14 contract tests, including fuzzing and an invariant that the contract always holds exactly what it owes.
- 21 JavaScript tests, including the shielded claim checked by Zebra's real consensus code, with wrong secrets and wrong keys rejected.
- A browser test that completes a swap, reloads in the middle, checks that no request contains the Zcash address, rejects a forged receipt, and takes a refund.
- The same browser test, run against the public testnets through the real page.

The first three run on private local networks. Full swaps also ran on both public testnets, see below. The heaviest Worker requests took 9.4 to 9.7 ms of CPU locally, close to the free plan's 10 ms, and a later run measured up to 11.3 ms; see `DEPLOY.md`. Contract gas in the tests: about 50,000 to lock and at most 87,000 to claim.

## Demo steps

1. Open `/private` and enter a shielded testnet address, or press **Create a test address**.
2. Choose an amount and connect a BNB Chain wallet with testnet BNB. The page switches it to BNB Smart Chain testnet.
3. Approve the transaction, then save the recovery file.
4. Wait for the ZEC lock. The browser then builds the proof and shields the ZEC.
5. Open the transaction links, then download the receipt.
6. Open `/private/verify` and check the receipt. It passes five checks against both chains.

Setup and one-machine instructions are in [DEPLOY.md](DEPLOY.md).

## Proof transactions

### Full swap on both public testnets, 2026-12-31

Contract: [`0x46e756657cbd5cac1d7bc2d3c0e46e589a055d61`](https://testnet.bscscan.com/address/0x46e756657cbd5cac1d7bc2d3c0e46e589a055d61). Its source is [verified on Sourcify](https://repo.sourcify.dev/97/0x46e756657cbd5cac1d7bc2d3c0e46e589a055d61).

| Step | Chain | Block | Transaction |
|---|---|---|---|
| Contract created | BNB Smart Chain testnet | 151766334 | [0xf3af7384aa9d354155c6d18684ea678f048e15becab380a855ff380afaf1292d](https://testnet.bscscan.com/tx/0xf3af7384aa9d354155c6d18684ea678f048e15becab380a855ff380afaf1292d) |
| BNB locked, 0.0001 tBNB | BNB Smart Chain testnet | 151766340 | [0x31e9bc294fd1b7bf6e3dd4980a67734e051da399493649588aca14025254d01d](https://testnet.bscscan.com/tx/0x31e9bc294fd1b7bf6e3dd4980a67734e051da399493649588aca14025254d01d) |
| ZEC locked, 0.0002 TAZ | Zcash testnet | 4808673 | [09ec923dcd24a20557f251d0966925ef013da44a99aa60511a85b8d862cdb0ba](https://testnet.zecblock.com/tx/09ec923dcd24a20557f251d0966925ef013da44a99aa60511a85b8d862cdb0ba) |
| ZEC shielded, 0.00015 TAZ after the network fee | Zcash testnet | 4808679 | [58302934ef51c89c5095a11d16e507f4c1cc3ca903d24c34d1f4cb450788b689](https://testnet.zecblock.com/tx/58302934ef51c89c5095a11d16e507f4c1cc3ca903d24c34d1f4cb450788b689) |
| BNB released | BNB Smart Chain testnet | 151766557 | [0x867a1ff88689c0e3780c181553be689e1d3a94cfb6e5058c317c452f060efbcb](https://testnet.bscscan.com/tx/0x867a1ff88689c0e3780c181553be689e1d3a94cfb6e5058c317c452f060efbcb) |

One secret links the two chains. Its SHA-256 hash is `0x7eeb5bcc9a17e7208de2cf8058a86800d010a3e56ceb2aa517d5582c6d01c32b`, which appears in both the `Locked` and `Claimed` events.

See [`hackathon/proof/testnet-receipt.json`](hackathon/proof/testnet-receipt.json). Its disclosureKey is redacted in this repository, so this copy cannot open the shielded payment. Create a new testnet receipt to run the verification.

We ran both sides of this swap from a script (`AMOUNT=0.0001 npm run proof -- run`), using the same contract, counterparty and prover code as the page. The amount is small because test BNB is scarce.

### The same swap through the web page, 2027-01-01

A headless browser opened the page, created a shielded address, connected a wallet holding the demo funds, and completed a 0.0001 tBNB swap against the same contract and Zcash testnet. The Worker ran locally with `wrangler dev --config hackathon/wrangler.toml`. The receipt passed all five checks.

| Step | Block | Transaction |
|---|---|---|
| BNB locked | 151922684 | [0x67eb191c…b7aa](https://testnet.bscscan.com/tx/0x67eb191c83b2028de8332629deaa49e4eecfb4f64826ba5d0f264a906f80b7aa) |
| ZEC locked | 4811475 | [5c5491c7…00a1](https://testnet.zecblock.com/tx/5c5491c73fa9dddabc7067c072f86ae96037c7e8e2c44546e3a4b6acb1fd00a1) |
| ZEC shielded | 4811479 | [ad48eeed…afba](https://testnet.zecblock.com/tx/ad48eeed18355f4213c16bf0e448c653b3bc83f978a452ab38fffa04b147afba) |
| BNB released | 151922810 | [0x32369f73…156f](https://testnet.bscscan.com/tx/0x32369f737eecd1a211d7728857a168d60b75bf6fdb1a5b30edd67c1c18e5156f) |

Receipt (disclosureKey redacted): [`hackathon/proof/ui-testnet-receipt.json`](hackathon/proof/ui-testnet-receipt.json). Repeat it with `node hackathon/test/public-ui.mjs` ([DEPLOY.md](DEPLOY.md), step 6).

### Earlier run of the Zcash half only

Made before test BNB was available. No BNB was locked for this pair.

| Step | Transaction |
|---|---|
| ZEC locked under a hash | [81c4a7f7a28360bb577eb328163a8fb982726419980127bfd3cb891d8656c12f](https://testnet.zecblock.com/tx/81c4a7f7a28360bb577eb328163a8fb982726419980127bfd3cb891d8656c12f) |
| ZEC claimed into the shielded pool, block 4808622 | [8ce1ce5dd8b0c16b259d32ce2ecd7ef1e060be827a570a9528a8285f05e7525d](https://testnet.zecblock.com/tx/8ce1ce5dd8b0c16b259d32ce2ecd7ef1e060be827a570a9528a8285f05e7525d) |

Reproduce it with `npm run proof -- zcash`.

## Not finished

- The demo Worker is not deployed yet.
- Unaudited, and testnet only.
- One counterparty, run by us, at a fixed test rate. It cannot take a user's BNB without delivering ZEC, but it can decline to trade.
- Noir Wallet is connected through its official SDK, but the swap has not been tested with the real extension.
- Shielded ZEC to BNB is not built.

Next: an audit, open quotes from several counterparties, and the return direction.
