// Selective disclosure: what a receipt holds, and how anyone checks one without trusting this site.
import { sha256 } from '@noble/hashes/sha2.js';
import { hex } from '../lib/bytes.js';
import { Lightwalletd, readTransparent, secretFromClaim } from '../lib/zcash.js';
import { Bsc, commitToZcash, swapId } from '../lib/bsc.js';
import { redeemScript, userKeys } from '../lib/swap.js';

export function makeReceipt(s) {
  const k = userKeys(s.seed), o = s.order;
  return { type: 'zec-route-private-receipt', version: 1, network: 'testnet', vault: o.vault, terms: o.terms, claimHash: o.claimHash, makerHash: o.makerHash, zecTimelock: o.zecTimelock,
    bnbLockTx: s.lockTx, bnbClaimTx: o.bnbTxid || undefined, zecLockTx: o.zecTxid, zecClaimTx: s.claim.txid, address: s.address, addressSalt: k.deliverySalt, disclosureKey: k.ovk };
}

/** Yields {title, ok, detail}. `open(fn, ...args)` calls the prover module. */
export async function* checkReceipt(r, { bscRpc, lwd, vault }, open) {
  if (r?.type !== 'zec-route-private-receipt' || r.version !== 1 || !r.terms) throw new Error('This is not a ZEC Route receipt');
  const id = swapId(r.vault, r.terms), bsc = new Bsc(bscRpc, r.vault), node = new Lightwalletd(lwd);
  const known = r.vault.toLowerCase() === vault.toLowerCase(), status = await bsc.status(id);
  yield { title: 'BNB Chain: the swap completed', ok: known && status === 'claimed', detail: known ? `Vault ${r.vault} reports swap ${id} as ${status}` : 'The receipt names a different contract' };
  yield { title: 'BNB Chain: this Zcash address was committed before any funds moved', ok: known && status === 'claimed' && commitToZcash(r.address, r.addressSalt) === r.terms.deliveryCommit, detail: r.address };
  const tx = await node.tx(r.zecClaimTx), mined = !!tx?.height, redeem = redeemScript(r), secret = tx && secretFromClaim(tx.hex, redeem);
  yield { title: 'Both chains used the same secret', ok: !!secret && '0x' + hex(sha256(secret)) === r.terms.hashlock, detail: 'SHA-256 ' + r.terms.hashlock };
  const plain = tx && readTransparent(tx.hex);
  yield { title: 'Zcash: everything went into the shielded pool', ok: mined && plain.version === 6 && plain.outputs.length === 0, detail: mined ? `Mined in block ${tx.height}` + (plain.outputs.length ? ', with a transparent output' : ' with no transparent output') : 'The transaction is not in a block yet' };
  const [note] = tx ? JSON.parse(await open('openWithOvk', 'test', tx.hex, r.disclosureKey)) : [];
  const same = !!note && await open('shieldedReceiver', 'test', r.address) === note.address;
  yield { title: 'Zcash: the hidden payment went to this address', ok: same, value: same ? note.value : undefined, detail: same ? `${note.value / 1e8} TAZ, opened with the key in this receipt` : 'The key in this receipt does not open a payment to this address' };
}
