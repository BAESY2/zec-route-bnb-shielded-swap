// A recorded browser with a minimal EIP-6963 wallet that signs with a given testnet key.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { addressOf, signTx } from '../lib/bsc.js';

export async function openBrowser({ OUT, key, chain, gasPrice, name, profile }) {
  const size = { width: 1280, height: 860 }, user = addressOf(key), launch = { executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] };
  const context = { viewport: size, acceptDownloads: true, recordVideo: { dir: OUT + '/video', size } };
  // With a profile folder, an interrupted swap is still in the browser's storage on the next start.
  const ctx = profile ? await chromium.launchPersistentContext(profile, { ...launch, ...context }) : await (await chromium.launch(launch)).newContext(context);
  if (fs.existsSync('/exec-daemon/cursor-pointer.js')) await ctx.addInitScript({ path: '/exec-daemon/cursor-pointer.js' });
  const wallet = { chainId: '0x1' }; // another chain on purpose: the page has to switch it
  await ctx.exposeFunction('__wallet', async ({ method, params }) => {
    if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [user];
    if (method === 'eth_chainId') return wallet.chainId;
    if (method === 'wallet_switchEthereumChain') { wallet.chainId = params[0].chainId; return null; }
    if (method === 'eth_sendTransaction') {
      const t = params[0], tx = signTx({ key, nonce: Number(await chain.rpc('eth_getTransactionCount', user, 'latest')), gasPrice: gasPrice || BigInt(await chain.rpc('eth_gasPrice')), gas: 100000, to: t.to, value: BigInt(t.value || 0), data: t.data });
      return chain.rpc('eth_sendRawTransaction', tx.hex);
    }
    throw new Error('unsupported ' + method);
  });
  await ctx.addInitScript(name => {
    const provider = { request: a => window.__wallet(a), on() {} };
    const say = () => dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info: { uuid: 'e2e', name, icon: '', rdns: 'test' }, provider }) }));
    addEventListener('eip6963:requestProvider', say); say();
  }, name);
  const page = await ctx.newPage(), problems = [], sent = [];
  page.on('pageerror', e => problems.push(e.message)); page.on('console', m => m.type() === 'error' && problems.push(m.text()));
  page.on('request', r => sent.push(r.url() + ' ' + (r.postDataBuffer()?.toString('latin1') || '')));
  return { ctx, page, problems, sent, wallet, user,
    shot: (n, o) => page.screenshot({ path: path.join(OUT, n + '.png'), ...o }),
    press: async s => { const l = page.locator(s); await l.hover(); await page.waitForTimeout(700); await l.click(); },
    title: (t, ms = 90000) => page.waitForFunction(t => [...document.querySelectorAll('.pv-steps li.cur b, .pv-card h2')].some(e => e.textContent === t), t, { timeout: ms }) };
}
