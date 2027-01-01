// One swap through the real page against the public testnets: BNB Smart Chain testnet with the deployed
// contract, and Zcash testnet. The Worker runs locally with `wrangler dev`, as a judge's own copy would.
//   node hackathon/test/public-ui.mjs
// Keys come from .zr-proof/keys.json, written by `npm run proof -- keys`, and are never printed.
// The browser profile is kept between runs, so an interrupted run continues the same swap.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { openBrowser } from './browser.mjs';
import { cpuProxy, report } from '../scripts/cpu.mjs';
import { until, sleep } from '../scripts/localnet.mjs';
import { Bsc } from '../lib/bsc.js';
import { unhex } from '../lib/bytes.js';

const root = fileURLToPath(new URL('../..', import.meta.url)), OUT = process.env.OUT || '/tmp/zr-public-ui', AMOUNT = process.env.AMOUNT || '0.0001';
const dir = root + '/.zr-proof', keys = JSON.parse(fs.readFileSync(dir + '/keys.json')), vault = JSON.parse(fs.readFileSync(dir + '/vault.json')).address;
fs.mkdirSync(OUT, { recursive: true });
const chain = new Bsc('https://bsc-testnet-rpc.publicnode.com', vault);
const w = spawn('npx', ['wrangler', 'dev', '--config', 'hackathon/wrangler.toml', '--port', '8794', '--inspector-port', '9332', '--persist-to', dir + '/ui-state'], { cwd: root, detached: true, stdio: 'ignore', env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false', CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false' } });
const stop = () => { try { process.kill(-w.pid, 'SIGTERM'); } catch {} };
// The counterparty's keys reach the Worker through a file that git ignores, not through the command line.
fs.writeFileSync(root + '/hackathon/.dev.vars', `MAKER_BSC_KEY=${keys.MAKER_BSC_KEY}\nMAKER_ZEC_KEY=${keys.MAKER_ZEC_KEY}\n`, { mode: 0o600 });
let cpu, ctx;
try {
  await until(async () => (await fetch('http://localhost:8794/api/private/config')).ok, 'Worker', 90000);
  cpu = await cpuProxy({ target: 'http://localhost:8794', inspector: 9332, port: 8795 });
  const b = await openBrowser({ OUT, key: unhex(keys.USER_BSC_KEY), chain, name: 'Demo wallet', profile: dir + '/ui-profile' });
  ({ ctx } = b); const { page, problems, sent, shot, press, title, wallet, user } = b;
  const before = await chain.balance(user);

  await page.goto(cpu.url + '/private'); await page.waitForSelector('#pv-go'); await shot('01-start');
  if (!await page.inputValue('#pv-addr')) { await press('#pv-test'); await page.waitForFunction(() => document.querySelector('#pv-addr')?.value.startsWith('utest1')); }
  const ua = await page.inputValue('#pv-addr'); await shot('02-shielded-address');
  if (await page.$('#pv-go') && /Connect/.test(await page.textContent('#pv-go'))) { await press('#pv-go'); await page.waitForSelector('[data-i]'); await shot('03-choose-wallet'); await press('[data-i="0"]'); }
  await page.waitForFunction(() => /^Lock/.test(document.querySelector('#pv-go')?.textContent));
  await press(`[data-a="${AMOUNT}"]`); await page.waitForTimeout(400); await shot('04-ready');
  assert.equal(wallet.chainId, '0x61');
  await press('#pv-go'); await title('ZEC locked for you', 420000); await page.waitForTimeout(1500); await shot('05-bnb-locked');
  await page.reload(); // a closed tab must not lose the swap
  await title('Shield it', 420000); await page.waitForTimeout(6000); await shot('06-proving');
  await title('Shielded', 600000); await page.waitForTimeout(800); await shot('07-shielded');
  assert.match(await page.textContent('.pv-card'), /Found and decrypted/);
  const [file] = await Promise.all([page.waitForEvent('download'), press('#pv-rec')]); await file.saveAs(path.join(OUT, 'receipt.json'));
  assert.deepEqual(sent.filter(x => x.includes(ua) || x.includes(ua.slice(7, 60))), [], 'the Zcash address left the browser');

  await page.goto(cpu.url + '/private/verify'); await page.setInputFiles('#pv-file', path.join(OUT, 'receipt.json')); await page.waitForSelector('.pv-sum'); await page.waitForTimeout(600);
  await shot('08-receipt-verified', { fullPage: true });
  assert.match(await page.textContent('.pv-sum'), /^Verified/); assert.equal(await page.locator('.pv-checks .ok').count(), 5);
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto(cpu.url + '/private'); await page.waitForSelector('#pv-go'); await page.waitForTimeout(600); await shot('09-mobile', { fullPage: true });
  assert.deepEqual(problems, []);
  const r = JSON.parse(fs.readFileSync(path.join(OUT, 'receipt.json')));
  console.log('PASS', JSON.stringify({ vault, user, paid: Number(before - await chain.balance(user)) / 1e18, bnbLock: r.bnbLockTx, zecLock: r.zecLockTx, zecClaim: r.zecClaimTx, bnbClaim: r.bnbClaimTx }));
  fs.writeFileSync(path.join(OUT, 'cpu.md'), report(cpu.log) + '\n'); console.log(report(cpu.log));
} catch (e) { console.error(e); process.exitCode = 1; }
await ctx?.close(); cpu?.stop(); stop(); fs.rmSync(root + '/hackathon/.dev.vars', { force: true }); await sleep(500); process.exit();
