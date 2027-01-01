import CSS from './ui/private.css';
export { CSS };
const NAV = [['/private', 'Private swap'], ['/private/verify', 'Check a receipt'], ['/', 'ZEC Route']];

const shell = ({ title, desc, path, body, view }) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${title}</title><meta name="description" content="${desc}"><meta name="robots" content="noindex, nofollow"><meta name="theme-color" content="#0b0d12"><link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/ui.css"><link rel="stylesheet" href="/private.css"></head>
<body class="zx-page"><header class="zx-hd"><div class="zx-wrap zx-hdi"><a class="zx-brand" href="/private"><img class="zx-logo" src="/favicon.svg" alt="" width="32" height="32">ZEC Route <span class="zx-badge run">Testnet</span></a>
<input type="checkbox" id="zx-mt" class="zx-navtg" aria-label="Menu"><label for="zx-mt" class="zx-burger"><i></i></label><nav class="zx-nav" aria-label="Main">${NAV.map(([h, t]) => `<a href="${h}"${h === path ? ' aria-current="page"' : ''}>${t}</a>`).join('')}</nav></div></header>
<main class="zx-wrap">${body}</main>
<footer class="zx-ft"><div class="zx-wrap"><p>Testnet demo built for the BNB Chain Privacy Hackathon. It uses BNB Smart Chain testnet and Zcash testnet only, and testnet coins have no value. Unaudited. Not affiliated with BNB Chain, Shielded Labs, the Zcash Foundation or Noir Wallet.</p></div></footer>
<script type="module" src="/private/${view}.js"></script></body></html>`;

export const page = () => shell({
  title: 'Private swap: BNB to shielded ZEC | ZEC Route', desc: 'Swap testnet BNB for ZEC that arrives in the Zcash shielded pool.', path: '/private', view: 'app',
  body: `<section class="zx-hero2 pv-hero"><div class="zx-hcopy"><h1>BNB in.<br>Shielded ZEC out.</h1>
<p class="zx-lead">Swap BNB for ZEC that arrives directly in the Zcash shielded pool. Your Zcash address stays in this browser: we never receive it, and neither chain shows it.</p>
<ul class="zx-pills"><li>No custodian</li><li>No account</li><li>Refunded automatically if the swap doesn't finish</li></ul></div>
<div class="zx-hswap"><div id="pv" class="zx" aria-live="polite"><div class="zx-card pv-card"><p class="zx-small">Loading…</p><noscript><p>This page needs JavaScript: your browser builds the Zcash proof.</p></noscript></div></div><div id="pv-list"></div></div></section>
<section class="pv-sec"><h2>One secret opens both locks</h2><ol class="pv-flow">
<li><b>You lock BNB</b><span>A contract on BNB Chain holds it under the hash of a secret only your browser knows.</span></li>
<li><b>ZEC is locked for you</b><span>The counterparty locks ZEC on Zcash under the same hash. Your browser checks it on chain.</span></li>
<li><b>Your browser shields it</b><span>It builds a zero-knowledge proof and moves the ZEC into the shielded pool. This reveals the secret.</span></li>
<li><b>The counterparty is paid</b><span>The revealed secret releases the BNB. If ZEC never arrives, you take your BNB back.</span></li></ol></section>
<section class="pv-sec"><h2>What others can see</h2><div class="pv-vis"><div class="zx-info"><h3>Hidden</h3><ul><li>Your Zcash address, from the public, from us and from the counterparty</li><li>What you do with the ZEC afterwards</li><li>Your balance and other payments</li></ul></div>
<div class="zx-info"><h3>Visible</h3><ul><li>The BNB wallet that paid, the amount and the time</li><li>That this BNB lock and this ZEC lock are one swap, because they share a hash</li><li>That the ZEC went into the shielded pool, but not to whom</li></ul></div></div>
<p class="zx-small">Everyone picks from the same few amounts, which makes single swaps harder to tell apart. The Zcash node your browser talks to can see your IP address.</p></section>
<section class="zx-info pv-sec"><h2>Questions</h2>
<details><summary>What if the counterparty disappears?</summary><p>If it never locks ZEC, your browser never reveals the secret and nobody can take your BNB. After three hours you can take it back from this page, or from any other tool using your recovery file.</p></details>
<details><summary>What if I close the page?</summary><p>Open it again in the same browser and the swap continues. Once ZEC is locked for you, come back within 40 minutes. After that the page stops claiming and waits for your BNB refund.</p></details>
<details><summary>Can I prove where the money went?</summary><p>Yes, if you choose to. Each finished swap has a receipt that reveals that one payment and nothing else. Anyone you give it to can check it against both chains on the <a href="/private/verify">receipt page</a>.</p></details>
<details><summary>Where do I get testnet coins?</summary><p>Test BNB comes from the <a href="https://www.bnbchain.org/en/testnet-faucet" target="_blank" rel="noopener">BNB Chain faucet</a>. You do not need test ZEC; the swap delivers it.</p></details></section>`
});

export const verifyPage = () => shell({
  title: 'Check a receipt | ZEC Route', desc: 'Check a private swap receipt against BNB Chain and Zcash.', path: '/private/verify', view: 'verify',
  body: `<section class="pv-verify"><h1>Check a receipt</h1><p class="zx-lead">A receipt opens one shielded payment. This page checks it against both chains from your browser and sends it nowhere.</p>
<div class="zx-card pv-card"><label class="zx-lbl" for="pv-in">Receipt</label><textarea id="pv-in" class="pv-ta" rows="7" spellcheck="false" placeholder="Paste the receipt text or choose the file"></textarea>
<div class="pv-actions"><label class="zx-btn" tabindex="0">Choose file<input id="pv-file" type="file" accept=".json,application/json" hidden></label><button id="pv-go" class="zx-cta zx-cta-sm">Check receipt</button></div><div id="pv-out" aria-live="polite"></div></div></section>`
});
