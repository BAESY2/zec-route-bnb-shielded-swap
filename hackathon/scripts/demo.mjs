// The whole demo on one machine, no faucet needed: private BNB Chain, private Zcash, contract, Worker.
//   ZEBRAD=/path/zebrad ANVIL=/path/anvil node hackathon/scripts/demo.mjs
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { start, deployVault, ANVIL_KEYS, until, sleep } from './localnet.mjs';
import { hex, random } from '../lib/bytes.js';

export async function demo({ port = 8787, inspector = 9229, zecEvery = 8000, vars = {}, quiet = false } = {}) {
  const makerZecKey = random(32), net = await start({ makerZecKey });
  const vault = await deployVault(net.bscUrl);
  const v = { VAULT_ADDRESS: vault, BSC_RPC: net.bscUrl, ZEC_LWD: net.lwdUrl, BSC_EXPLORER: '', ZEC_EXPLORER: '', MAKER_BSC_KEY: ANVIL_KEYS[2], MAKER_ZEC_KEY: hex(makerZecKey), ...vars };
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const w = spawn('npx', ['wrangler', 'dev', '--config', 'hackathon/wrangler.toml', '--port', String(port), '--inspector-port', String(inspector), '--persist-to', net.dir + '/state', ...Object.entries(v).flatMap(([k, x]) => ['--var', k + ':' + x])], { cwd: root, stdio: quiet ? 'ignore' : 'inherit', detached: true, env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' } });
  const url = 'http://localhost:' + port;
  let live = true;
  const mine = async (fn, ms) => { while (live) { await sleep(ms); await fn().catch(e => live && console.log('mine', e.message)); } };
  mine(() => net.mineZec(), zecEvery); mine(() => net.mineBsc(), 1500);
  const stop = () => { live = false; try { process.kill(-w.pid, 'SIGTERM'); } catch {} net.stop(); };
  try { await until(async () => (await fetch(url + '/api/private/config')).ok, 'Worker', 60000); } catch (e) { stop(); throw e; }
  return { url, vault, net, stop };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const d = await demo({ port: +(process.env.PORT || 8787) });
  console.log(`\nReady: ${d.url}/private\nContract: ${d.vault}\nAdd ${d.net.bscUrl} (chain id 97) to a wallet and import this public anvil test key to pay with:\n0x${ANVIL_KEYS[1]}\nCtrl+C stops everything.\n`);
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { d.stop(); process.exit(); });
}
