# Requirements: BNB Privacy Hackathon, ZEC track

Read on 2026-12-31. Check the pages again before submitting; the ZEC prize allocation was still pending.

Sources:
- [HackQuest event page](https://www.hackquest.io/hackathons/BNB-Privacy-Hackathon)
- [BNB Chain announcement](https://www.bnbchain.org/en/blog/introducing-the-bnb-chain-privacy-hackathon-with-65-000-in-base-prizes)
- [BNB Chain event terms](https://www.bnbchain.org/en/event-terms)
- [HackQuest terms of service](https://www.hackquest.io/terms-of-service)

## The track

**Shielded Labs × NoirWallet: Bringing ZEC to BNB Chain.** $10,000 in total, allocation pending.

Challenge, quoted: "Build a practical ZEC integration for BNB Chain, such as private or cross-chain payments, swaps, ZEC-backed lending or wallet funding. New apps and existing apps with new ZEC functionality are welcome."

What qualifies, quoted: "Show at least one verifiable end-to-end flow with a meaningful connection to BNB Chain. Native ZEC and the NoirWallet Zcash Wallet Adapter are encouraged. Compatible alternatives are welcome."

## Dates

| Event | Time |
|---|---|
| Submissions close | 2027-01-15 23:59 UTC |
| Judging ends | 2027-01-22 23:59 UTC |

HackQuest showed "Jan 15, 2027 18:59" in our browser, which is probably a time zone conversion. Submit before 18:59 UTC to be safe under either reading.

## Deliverables

| Required | By | Where it is | State |
|---|---|---|---|
| Project codebase | HackQuest | This repository | Built. **It must be readable by judges**, and the track asks for a GitHub repository |
| App website | HackQuest | `zecroute-hackathon.<your-subdomain>.workers.dev/private` | Ready to deploy, see `DEPLOY.md` |
| X post introducing the product | HackQuest | Draft in `X_POST.md` | To post |
| Video pitch | HackQuest | Script in `PITCH_SCRIPT.md` | To record |
| Accessible demo or reproducible run instructions | Track | Demo Worker, and `npm run demo` on one machine | Built |
| GitHub repository with setup and integration instructions | Track | `README.md`, `DEPLOY.md`, `SUBMISSION.md` | Written |
| Verifiable evidence of the ZEC flow, such as transaction hashes | Track | `SUBMISSION.md`, "Proof transactions" | Done on both public testnets |
| Short explanation of problem, ZEC use case and value to BNB Chain, highlighting new functionality | Track | `SUBMISSION.md` | Written |

HackQuest sets no video length for this track. Other tracks ask for up to three minutes, so the script stays under three.

## Judging criteria

The page gives no weights.

| Criterion | What the page asks for | How this entry answers |
|---|---|---|
| Functionality | "Demonstrate a complete, verifiable ZEC-related flow." | Lock BNB, lock ZEC, shield ZEC, release BNB. A receipt is checked against both chains |
| ZEC adoption | "Show how the integration expands the practical utility of ZEC for users." | A BNB holder ends up with native ZEC in the shielded pool, not a wrapped token or a transparent balance |
| BNB Chain value | "Explain the assets, liquidity, users or practical application value it brings to BNB Chain." | A route from BNB to native shielded ZEC settled by a contract on BNB Chain, reusable by any app |
| User experience | "Make the flow easy and secure to complete." | One BNB transaction to approve. Reload-safe, with a recovery file and a refund |
| Adoption potential | "Explain who would use the product and why it could last beyond the hackathon." | It extends a site that is already live. See the limits in `SUBMISSION.md` |

## Eligibility

### Is an individual developer based in Korea barred?

**No such rule was found.** Neither event page, nor the BNB Chain event terms, nor the HackQuest terms names South Korea or lists excluded countries for this event. This is a reading of public pages, not legal advice or confirmation from the organisers.

What does apply:
- Participants must be 18 or older, have legal capacity, hold the rights to the project and follow the laws that apply to them.
- The organisers keep discretion over participation and prizes, and winners may have to accept further terms.
- Prizes may be subject to identity and sanctions checks. Taxes are the winner's responsibility.
- The BNB Chain terms are governed by Singapore law.
- BNB Chain's separate [Tokenized Stocks hackathon](https://www.bnbchain.org/en/hackathons/tokenized-stocks) did exclude some countries. Korea was not on that list, but it shows that rules differ by event.

Before relying on a prize, ask the organisers in writing: "Is an individual developer resident in the Republic of Korea eligible for the ZEC track prize, and what checks apply to payment?"

### The site's own Korea policy is a separate matter

- Production zecroute.com answers visitors from Korea with HTTP 451, and its Terms (section 6.1) exclude people and entities in Korea from using the swap service. **Neither was changed.** A test asserts that the production bundle still returns 451.
- The hackathon Worker has no regional block, so judges can open it anywhere. It moves only testnet coins and refuses every request that would start a real swap.
- A judge may ask why an individual developer based in Korea runs a service closed to Korea. The site explains this on `/restricted-jurisdictions` as operator policy because of Korean virtual-asset rules. Whether operating it from Korea raises obligations is a question for a Korean lawyer; the hackathon pages do not address it.

### Pre-existing work

The track welcomes existing apps with new ZEC functionality and asks entrants to highlight what is new. HackQuest's terms make undisclosed pre-existing work a reason for disqualification. `SUBMISSION.md` lists both parts with commit ranges.

## Constraints we set ourselves

- No traction claims. Production has 0 completed swaps.
- Testnets only, and no private keys in the repository.
- Production code, routes and bindings stay untouched.
