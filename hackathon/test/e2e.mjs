// Drives the page in a real browser through a complete swap and checks the result on both chains.
//   OUT=dir node hackathon/test/e2e.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { openBrowser } from './browser.mjs';
import { cpuProxy, report } from '../scripts/cpu.mjs';
import { demo } from '../scripts/demo.mjs';
import { ANVIL_KEYS } from '../scripts/localnet.mjs';
import { Bsc, addressOf } from '../lib/bsc.js';
import { unhex } from '../lib/bytes.js';

const OUT = process.env.OUT || '/tmp/zr-e2e'; fs.mkdirSync(OUT, { recursive: true });
const d = await demo({ port: 8791, inspector: 9331, quiet: !process.env.VERBOSE }), key = unhex(ANVIL_KEYS[1]), user = addressOf(key), chain = new Bsc(d.net.bscUrl, d.vault);
const cpu = await cpuProxy({ target: d.url, inspector: 9331, port: 8793 });
const { ctx, page, problems, sent, shot, press, title, wallet } = await openBrowser({ OUT, key, chain, gasPrice: 2n * 10n ** 9n, name: 'Local test wallet' });

try {
  await page.goto(cpu.url + '/private'); await page.waitForSelector('#pv-go'); await shot('01-start');
  await press('#pv-test'); await page.waitForFunction(() => document.querySelector('#pv-addr')?.value.startsWith('utest1')); const ua = await page.inputValue('#pv-addr'); await shot('02-shielded-address');
  await press('#pv-go'); await page.waitForSelector('[data-i]'); await shot('03-choose-wallet');
  await press('[data-i="0"]'); await page.waitForFunction(() => /^Lock/.test(document.querySelector('#pv-go')?.textContent)); await shot('04-ready');
  assert.equal(wallet.chainId, '0x61');
  await press('#pv-go'); await title('ZEC locked for you'); await page.waitForTimeout(1200); await shot('05-bnb-locked');
  await page.reload(); // a closed tab must not lose the swap
  await title('Shield it'); await page.waitForTimeout(5000); await shot('06-proving');
  await title('Shielded', 120000); await page.waitForTimeout(500); await shot('07-shielded');
  assert.match(await page.textContent('.pv-card'), /Found and decrypted/);
  const [file] = await Promise.all([page.waitForEvent('download'), press('#pv-rec')]); await file.saveAs(path.join(OUT, 'receipt.json'));
  const leaks = sent.filter(x => x.includes(ua) || x.includes(ua.slice(7, 60)));
  assert.deepEqual(leaks, [], 'the Zcash address left the browser');

  await page.goto(cpu.url + '/private/verify'); await page.setInputFiles('#pv-file', path.join(OUT, 'receipt.json')); await page.waitForSelector('.pv-sum'); await page.waitForTimeout(400); await page.screenshot({ path: path.join(OUT, '08-receipt-verified.png'), fullPage: true });
  assert.match(await page.textContent('.pv-sum'), /^Verified/); assert.equal(await page.locator('.pv-checks .ok').count(), 5);
  const r = JSON.parse(fs.readFileSync(path.join(OUT, 'receipt.json')));
  const forged = { ...r, terms: { ...r.terms, amount: '1' } };
  await page.fill('#pv-in', JSON.stringify(forged)); await press('#pv-go'); await page.waitForFunction(() => /does not check out/.test(document.querySelector('.pv-sum')?.textContent));
  await page.waitForTimeout(1000);

  // The other ending: no ZEC comes, so the BNB goes back.
  await page.route('**/api/private/orders/*', async r => { const x = await r.fetch(); await r.fulfill({ response: x, json: { ...await x.json(), status: 'too_late', zecTimelock: null, zecTxid: null, note: 'The BNB arrived too late for a safe swap.' } }); });
  await page.goto(cpu.url + '/private'); await page.waitForSelector('#pv-go'); await press('#pv-test'); await page.waitForFunction(() => document.querySelector('#pv-addr')?.value.startsWith('utest1'));
  await press('#pv-go'); await press('[data-i="0"]'); await page.waitForFunction(() => /^Lock/.test(document.querySelector('#pv-go')?.textContent));
  const held = await chain.balance(d.vault); await press('#pv-go'); await page.waitForSelector('#pv-ref'); await shot('09-stopped');
  assert.ok(await page.isDisabled('#pv-ref')); assert.equal(await chain.balance(d.vault) - held, 10n ** 14n, 'the BNB is in the contract');
  await chain.rpc('evm_increaseTime', 3 * 3600 + 5); await d.net.mineBsc(); await page.clock.setSystemTime(Date.now() + 3 * 3600e3 + 9000); await page.reload();
  await page.waitForFunction(() => document.querySelector('#pv-ref')?.disabled === false); await press('#pv-ref'); await page.waitForFunction(() => /BNB returned/.test(document.querySelector('.pv-card h2')?.textContent), null, { timeout: 20000 }); await shot('10-refunded');
  assert.equal(await chain.balance(d.vault), held, 'the BNB left the contract');
  await page.setViewportSize({ width: 390, height: 844 }); await press('#pv-new'); await page.waitForTimeout(400); await page.screenshot({ path: path.join(OUT, '11-mobile.png'), fullPage: true });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
  assert.deepEqual(problems, []);
  console.log('PASS', JSON.stringify({ vault: d.vault, bnbLock: r.bnbLockTx, zecLock: r.zecLockTx, zecClaim: r.zecClaimTx, bnbClaim: r.bnbClaimTx }));
} catch (e) { await shot('failure').catch(() => {}); console.log('PROBLEMS', problems); console.error(e); process.exitCode = 1; }
await ctx.close(); await ctx.browser()?.close(); console.log(report(cpu.log)); cpu.stop(); d.stop(); setTimeout(() => process.exit(), 500);
