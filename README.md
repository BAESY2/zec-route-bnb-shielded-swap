# ZEC Route

This repository holds two things:

1. **The existing swap site, zecroute.com.** Live since 2026-12-06. Described under "The existing site" below.
2. **The BNB Chain Privacy Hackathon entry: a private swap from BNB to shielded ZEC.** New work, in `contracts/`, `zcash-prover/` and `hackathon/`.

Built by an individual developer for the BNB Chain Privacy Hackathon.

## The hackathon entry

Lock testnet BNB in a contract on BNB Chain and receive ZEC directly in the Zcash shielded pool. Both sides are tied to one secret, so either both complete or both can be refunded.

| Read | For |
|---|---|
| [SUBMISSION.md](SUBMISSION.md) | What it is, how it works, what is new and what is not finished |
| [DEPLOY.md](DEPLOY.md) | Running it locally, producing proof transactions, deploying |
| [REQUIREMENTS.md](REQUIREMENTS.md) | Track rules and eligibility |
| [PITCH_SCRIPT.md](PITCH_SCRIPT.md), [DEMO_SCRIPT.md](DEMO_SCRIPT.md), [X_POST.md](X_POST.md) | Video and post drafts |

Quick start, with Node.js 24, Foundry and Zebra 8.0.1:

```bash
npm ci && (cd contracts && forge build)
ZEBRAD=/path/to/zebrad ANVIL=$(which anvil) npm run demo
```

### Use the contract in your own app

`contracts/src/ShieldedSwapVault.sol` is independent of this site. To take BNB for ZEC:

1. The user makes a random 32-byte secret and calls `lock(sha256(secret), claimCommit, refundCommit, deliveryCommit, timelock)` with the BNB. Make the commitments with `commitTo(address, salt)` and `commitToZcash(unifiedAddress, salt)`.
2. The counterparty locks ZEC in the script from `htlcScript` in `hackathon/lib/zcash.js`, with an earlier time lock.
3. The user claims the ZEC with `spendHtlc` from the prover. The counterparty reads the secret with `secretFromClaim` and calls `claim`.

Follow the time limits and the reasons for them in `hackathon/lib/swap.js`. `hackathon/scripts/proof.mjs` is a complete example without a browser. The contract is unaudited.

**Wrangler:** the root `wrangler.toml` is production. For the demo, always pass `--config hackathon/wrangler.toml`.

### Before making this repository public

- No key is committed. Keys are created in `.zr-proof/`, and the local Worker reads them from `hackathon/.dev.vars`. Git ignores both.
- The history was searched for every key and swap seed in use, and none was found.
- The root `wrangler.toml` and the section below name production resource ids. They are not credentials. Publishing also publishes the source of the live site.
- This repository is a sanitized snapshot with a single initial commit. Commit ranges cited in SUBMISSION.md refer to the earlier private repository.
- The disclosureKey values in hackathon/proof/ are redacted. To verify a receipt on /private/verify, create a new testnet receipt.

# The existing site

## Source
- Modular source: /workspace/zec-growth/app, branch zec-renewal, commit 3a44914. /workspace/zcash/site and /workspace/zcash/public-repo are older, smaller versions.
- No dedicated ZEC Route site repository was found under BAESY2 on GitHub. BAESY2/zec-tg-bot is only the Telegram front end.
- live/worker.js is a sanitized copy of the current deployed Worker. The SHA-256 of the script Cloudflare serves is 49ce0ad64fc0bcd57bdf858cc14bf87eccc1d5c379e25cc46e9004e97742ad55. Active version: 64c5cf58-af27-4bcf-b378-530066ff22fb (deployed 2026-12-26 14:38 UTC+7).
- The modular source predates two hotfixes applied directly to the bundle: 2026-12-23 timeout/cache fixes (including stale token-list fallback in KV) and 2026-12-26 fallback for estimated quotes to Bitcoin. These are included in patches/.
- The package contains only the ZEC Route modules and assets, not the separate ZecPocket wallet or the compute, OSS, and Telegram workers.

## What the site does
ZEC Route is a non-custodial swap site between Zcash (ZEC) and BTC, ETH, USDT, USDC, SOL, and other assets, using the NEAR Intents 1Click API at https://1click.chaindefuser.com/v0. The site fee is 0.60% (60 bps), passed as 1Click appFees; referrers receive 40% of that fee. ZEC is delivered and refunded to transparent addresses (t1/t3), and users can shield it afterward in their own wallet. BNB Chain (bsc) is already known: asset lists come dynamically from 1Click, and EVM address validation, the default BNB mapping, and BscScan links exist in the code.

Swap flow (shared/core.js):
1. The Worker loads tokens from GET /tokens and shows an estimate via GET or POST /api/v1/quote, using a dry 1Click POST /quote.
2. The user provides a recipient address and a refund address. POST /api/v1/swap validates both, screens them against sanctions and blocklists, and, on confirmation, applies rate limits and AML checks.
3. A confirmed request makes a real 1Click POST /quote. 1Click returns a one-time deposit address (and optional memo); the swap is saved in D1.
4. The user sends the exact input amount. POST /api/v1/submit can forward the deposit transaction hash to 1Click /deposit/submit.
5. GET /api/v1/status/<id> polls 1Click /status. Output goes to the recipient, or funds return to the refund address if the swap cannot complete. Tracking is at /?swap=<id>, with receipts at /s/<id>.

Pages: / (swap and comparison), /zh/ (Chinese home), /swap and /swap/<pair>, /stablecoins, /assets, /guides and /guides/<guide>, /buy-zec-and-shield, /how-it-works, /verify, /transparency, /referral and /referral/dashboard, /docs and /developers, /request, /pay, /widget, /embed, /status, /security, and /legal plus terms, privacy, and other legal documents. Agents can use the REST API and MCP at /mcp. Address validation for each chain is in shared/addr.js; the browser UI is in shared/ui.js.

## Deployment
- Cloudflare Worker name: zecroute. Custom domains: zecroute.com and www.zecroute.com. Compatibility date: 2026-11-01.
- Included wrangler.toml reflects current Cloudflare settings. The older local deploy/zecroute.toml omitted the two service bindings.
- Bindings:
  - DB: D1 database zec-growth (f07ecbe6-1de4-4b72-829c-c50c89fd4b68), shared with ZecPocket. Schema is created by ensureSchema() in shared/core.js.
  - SHIELD: KV namespace zec-shield (abcb00f1f6c040e4bd4c878d54222454).
  - COMPUTE and OSS: service bindings to zecroute-compute and zecroute-oss, used to forward scheduled jobs.
  - REF_SHARE_PCT: plain variable, "40".
  - Optional environment settings for the existing site: CF_RUM_TOKEN enables Cloudflare Web Analytics; when unset, no analytics script is added. INDEXNOW_KEY enables the IndexNow verification file; when unset, that route is disabled.
  - Secrets, not included: ADMIN_KEY, IP_SALT, CRON_FANOUT_SECRET.
- Cron: every 10 minutes (*/10 * * * *), reconciling swaps, refreshing sanctions data, cleaning old records, and forwarding cron calls.
- Recent deployments used wrangler deploy or the Cloudflare API, copying existing bindings and preserving secrets.
- Build: npm install, then npm run build:current. This writes dist/zecroute-current.js. The resulting bundle differs from the previously deployed one because analytics and IndexNow settings now come from the Worker's environment.
- When changing the modular source, port the hotfixes into it (or adapt patches/), because the hotfix patterns refer to minified code. Deploying a plain node build.mjs output would drop them. Use a separate Worker, D1 database, and KV namespace for development; wrangler.toml points to production.

## Korea notice
The site is not offered in the Republic of Korea. The geo-block page says: "ZEC Route is not offered in your country or region (sanctioned jurisdictions, Russia, Belarus and the Republic of Korea). See the Terms." The footer also says it is unavailable in the Republic of Korea.

zecroute/worker.js lists blocked countries as KR, KP, IR, CU, SY, RU, and BY. Country comes from Cloudflare's request.cf.country. Blocked visitors get HTTP 451 on the main pages; shared/core.js also blocks swap APIs and MCP operations other than get_tokens. Legal pages remain accessible.

/restricted-jurisdictions describes the Korea block as operator policy because of Korea's virtual-asset regulations, naming the Act on Reporting and Using Specified Financial Transaction Information and the Virtual Asset User Protection Act. The Terms (/terms, section 6.1) extend the restriction to anyone located or resident in Korea and any entity organized or operating there, and prohibit circumventing it with VPNs or similar tools. This notice concerns use of the swap service; the code does not address hackathon eligibility.
