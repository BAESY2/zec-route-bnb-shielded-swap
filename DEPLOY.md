# Deploy and reproduce

Everything here is testnet only. Run all commands from the repository root unless a step says otherwise.

> **Always pass `--config hackathon/wrangler.toml`.** Without it, wrangler reads the root `wrangler.toml`, which is production zecroute.com.

## 0. Tools

- Node.js 24, and `npm ci`
- [Foundry](https://getfoundry.sh) for the contract
- For the local demo and tests only: [Zebra 8.0.1](https://github.com/ZcashFoundation/zebra/releases/tag/v8.0.1). The release has Linux binaries; on other systems build it from source
- Rust is **not** needed. The compiled prover is committed. `hackathon/scripts/build-prover.sh` rebuilds it

```bash
npm ci
(cd contracts && forge build)
```

## 1. Try it locally, with no faucet

This starts a private BNB Chain and a private Zcash network with real consensus rules, deploys the contract and serves the demo.

```bash
ZEBRAD=/path/to/zebrad ANVIL=$(which anvil) npm run demo
```

Open the printed URL. The command also prints the RPC URL and a public test key to import into a wallet. These transactions do not appear on public explorers.

## 2. Keys and faucets

```bash
AMOUNT=0.0001 npm run proof -- keys
```

This creates throwaway keys in `.zr-proof/keys.json` (ignored by git, readable only by you) and shows each address with what it still needs.

| Address | Needs | Where from |
|---|---|---|
| User, pays BNB | The amount plus fees: about 0.0004 tBNB for `AMOUNT=0.0001` with a new contract, at 0.1 gwei | [BNB Chain faucet](https://www.bnbchain.org/en/testnet-faucet), or [OpenFaucet](https://openfaucet.org/bnb-testnet), which asks for a few minutes of browser proof of work. On OpenFaucet, press **Claim** twice: the second press confirms. It was out of BNB on 2026-12-31 |
| Counterparty, pays ZEC | Twice the BNB amount, plus 0.0004 TAZ for fees | [Valar testnet faucet](https://faucet.testnet.valargroup.dev/) or [zecfaucet](https://testnet.zecfaucet.com) |
| Counterparty, BNB fees | About 0.000075 tBNB | The script sends it from the user address |

To use your own keys, set `USER_BSC_KEY`, `MAKER_BSC_KEY` and `MAKER_ZEC_KEY` in the environment (32-byte hex). They take priority over the file.

## 3. Produce the proof transactions

```bash
AMOUNT=0.0001 npm run proof -- run
```

This was done on 2026-12-31 and the hashes are in `SUBMISSION.md`. It used 0.00029 of 0.0005 tBNB: 0.000106 to create the contract, 0.0001 for the swap, 0.000075 to the counterparty for gas, and the rest in fees. To reuse that contract and skip the creation cost, set `VAULT_ADDRESS=0x46e756657cbd5cac1d7bc2d3c0e46e589a055d61`.


It deploys the contract if there is none, completes one swap on the public testnets, checks the receipt against both chains, and prints a table for `SUBMISSION.md`. The table is also saved to `.zr-proof/proof.md`. If it is interrupted, run it again and it continues.

Options: `AMOUNT` for the swap amount (0.005 if unset), `VAULT_ADDRESS=0x…` for an existing contract, `ZEC_ADDRESS=utest1…` to deliver to your own wallet, `BSC_RPC` and `ZEC_LWD` for other nodes.

If test BNB is not available, `npm run proof -- zcash` runs only the Zcash half: it locks ZEC, claims it shielded and reads the secret back. It needs only the TAZ. No BNB is locked, so present it as half of the proof.

What each transaction is and what makes it:

| # | Transaction | Signed by | Made by |
|---|---|---|---|
| 0 | Contract creation, BNB Chain | User key | `deployVault` in `hackathon/scripts/localnet.mjs`, or step 4 |
| 1 | Gas for the counterparty, BNB Chain, first run only | User key | A plain transfer of about 0.000075 tBNB in `proof.mjs` |
| 2 | BNB locked | User key | `lock(...)` on the contract. Call data from `lockData` in `hackathon/lib/bsc.js` |
| 3 | ZEC locked, Zcash v5 | Counterparty Zcash key | `Maker.bnb_locked` in `hackathon/lib/maker.js`, after 3 BNB Chain confirmations |
| 4 | ZEC shielded, Zcash v6 | One-time claim key and a zero-knowledge proof | `spendHtlc` in `zcash-prover/src/lib.rs`, after 2 Zcash confirmations |
| 5 | BNB released | Counterparty BNB key | `claim(...)` on the contract, using the secret read from transaction 4 |

Every run makes a new secret, so the hashes differ each time. To confirm an existing set, open the receipt on `/private/verify`.

## 4. Deploy the contract yourself (optional)

Not needed: `0x46e756657cbd5cac1d7bc2d3c0e46e589a055d61` is live on BNB Smart Chain testnet, verified, and has no owner, so anyone can use it. To deploy your own copy:

```bash
export BSC_TESTNET_RPC_URL=https://bsc-testnet-rpc.publicnode.com
read -rs DEPLOYER_KEY && export DEPLOYER_KEY    # paste the key; it is not echoed
cd contracts
forge script script/Deploy.s.sol --rpc-url $BSC_TESTNET_RPC_URL --private-key $DEPLOYER_KEY --broadcast
forge verify-contract <VAULT_ADDRESS> src/ShieldedSwapVault.sol:ShieldedSwapVault --chain 97 --verifier sourcify
cd ..
```

The script refuses to run on a mainnet. To show the source on BscScan as well, use `--verifier etherscan --etherscan-api-key <key>`.

## 5. Build and deploy the demo Worker

Its name is `zecroute-hackathon` and it has its own D1 and KV. It shares nothing with production.

Build the browser files from the repository root. This writes `hackathon/public/private/app.js`, `verify.js` and `prover-worker.js`. The prover itself is already committed.

```bash
npm ci
node hackathon/build.mjs
```

Check the files QA will compare, from the same commit:

```bash
sha256sum hackathon/public/private/app.js hackathon/public/private/verify.js hackathon/public/private/prover-worker.js hackathon/public/private/prover.js hackathon/public/private/prover_bg.wasm hackathon/ui/private.css
```

`/private.css` is served from `hackathon/ui/private.css`, which the Worker bundles. It is not copied into `hackathon/public`.

```bash
npx wrangler login
npx wrangler d1 create zecroute-hackathon --config hackathon/wrangler.toml
npx wrangler kv namespace create SHIELD --config hackathon/wrangler.toml
```

If wrangler offers to edit the configuration for you, decline. In `hackathon/wrangler.toml`, set:

- `database_id` to the D1 id
- `id` under `kv_namespaces` to the KV id
- `VAULT_ADDRESS` only if you deployed your own contract; it already names the live one

Then deploy and add the counterparty's keys. Tables are created on first use. `wrangler deploy` runs `node hackathon/build.mjs` again because `hackathon/wrangler.toml` names that build command. Always pass `--config hackathon/wrangler.toml`.

```bash
node hackathon/build.mjs
npx wrangler deploy --config hackathon/wrangler.toml
node -p "JSON.parse(require('fs').readFileSync('.zr-proof/keys.json')).MAKER_BSC_KEY" | npx wrangler secret put MAKER_BSC_KEY --config hackathon/wrangler.toml
node -p "JSON.parse(require('fs').readFileSync('.zr-proof/keys.json')).MAKER_ZEC_KEY" | npx wrangler secret put MAKER_ZEC_KEY --config hackathon/wrangler.toml
```

The demo offers 0.0001, 0.0002 and 0.0005 tBNB, so a judge with one faucet payment can try it. Keep the counterparty's Zcash address funded: a swap uses twice the BNB amount in TAZ, plus a small fee. Do not run `npm run proof -- run` with the same keys while the Worker is handling a swap, because both would try to spend the same coins.

### Check it

```bash
URL=https://zecroute-hackathon.<your-subdomain>.workers.dev
curl -s $URL/api/private/config                                        # chainId 97 and your contract
curl -s -o /dev/null -w '%{http_code}\n' $URL/private                  # 200
curl -sI $URL/ | grep -i x-robots-tag                                  # noindex, nofollow
curl -s $URL/ | grep -i 'rel="canonical"'                              # no output
curl -s -o /dev/null -w '%{http_code}\n' -X POST $URL/api/v1/swap      # 403, real swaps are off
curl -s -o /dev/null -w '%{http_code}\n' https://zecroute.com/private  # not 200, production has no such page
curl -sI https://zecroute.com/ | grep -i x-robots-tag                  # production is unchanged
```

Then complete one swap in a browser and check its receipt on `/private/verify`.

### Settings worth knowing

- **Regional access.** The demo has no regional block. Production keeps its own.
- **Feature flag.** `PRIVATE_ROUTE = "off"` removes the private pages and API from this Worker.
- **Search engines.** Every response from this Worker sends `X-Robots-Tag: noindex, nofollow`. HTML pages also carry that robots meta tag, and canonical links to zecroute.com are removed. `robots.txt` disallows the whole host. Production zecroute.com is a different Worker and is not changed.
- **Unattended swaps.** An open page moves its own swap forward. `GET /api/private/config` only returns the prepared config. To finish swaps with nobody present, uncomment `[triggers]`. That uses one of the account's cron slots.
- **CPU limit.** See below.
- **Logs.** `npx wrangler tail --config hackathon/wrangler.toml`
- **Remove it.** `npx wrangler delete --config hackathon/wrangler.toml`, then delete the D1 database and KV namespace.

### CPU time

The free plan allows 10 ms of CPU per request and 1 second at start-up. Waiting on the network or on D1 does not count. Measured locally with `wrangler dev --config hackathon/wrangler.toml`, one request at a time, with a V8 profile of each request and the waiting functions left out:

| Request | Highest CPU ms |
|---|---|
| `GET /private`, `GET /private/verify` | 0.0, 2.8 |
| `GET /api/private/config` | returns a string prepared at startup |
| `POST /api/private/orders` (quote) | 9.4 |
| Poll while BNB confirms | 7.3 |
| Poll that builds and signs the Zcash lock | 6.1 |
| Poll that finds the revealed secret | 6.9 |
| Poll that signs and sends the BNB claim | 9.7 |
| Start-up, `wrangler check startup` | 6.5 active, limit 1,000 |

The figures move by a few milliseconds from run to run. A later run, on the same machine while a browser was busy, measured 10.1, 10.4 and 11.3 ms on three requests, so some requests may pass 10 ms.

The proof itself runs in the browser, and so does the receipt check, so neither uses Worker CPU. These are local figures on this machine's processor. Cloudflare's own figure appears in the dashboard after deployment. If it shows "exceeded CPU", the paid plan raises the limit. A stopped request loses nothing; the next poll continues the swap.

## 6. Tests


```bash
npm run test:contracts
ZEBRAD=/path/to/zebrad ANVIL=$(which anvil) npm run test:js
ZEBRAD=/path/to/zebrad ANVIL=$(which anvil) CHROME=$(which google-chrome) OUT=/tmp/e2e npm run test:e2e
```

The last command completes a swap in a real browser and saves screenshots, a video and the receipt in `OUT`.

To repeat the browser swap on the public testnets, with the keys from step 2 and the live contract:

```bash
CHROME=$(which google-chrome) OUT=/tmp/public-ui node hackathon/test/public-ui.mjs
```

It needs about 0.00011 tBNB in the user address and saves screenshots, a video, the receipt and the CPU table in `OUT`.

## 7. Publish the code for judges

The track asks for a GitHub repository, and judges must be able to read it.

- The root `wrangler.toml` and `README.md` name production resource ids (D1, KV, Worker version). They are not credentials, but decide whether to publish them.
- Publishing also publishes the source of the live site.
- Keys live only in `.zr-proof/` and `hackathon/.dev.vars`. Both are ignored by git. Before each push, every key and swap seed was searched for in the full history and in every tracked file, and none was found.
- Keep the history and the tag, because `SUBMISSION.md` refers to them:

```bash
git remote add github git@github.com:<you>/<repo>.git
git push github main pre-hackathon-baseline
```

Merge the pull request with a merge commit, not a squash. A squash would hide the commit ranges.

## If something stops

| What you see | Meaning | What to do |
|---|---|---|
| "The demo is not configured yet" | A secret or `VAULT_ADDRESS` is missing | Finish step 5 |
| "Waiting for the counterparty to have confirmed testnet ZEC" | Its Zcash address is empty or its change is unconfirmed | Fund it, or wait for a block |
| "too late" | The BNB arrived long after the quote | Take the BNB back when the three-hour lock ends |
| ZEC never claimed | The counterparty takes its ZEC back after about 75 minutes | The user takes the BNB back when the lock ends |
