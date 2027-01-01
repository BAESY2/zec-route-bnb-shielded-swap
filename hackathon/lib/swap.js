// What a swap is made of. Everything the user needs to finish or undo it derives from one seed that
// never leaves their device.
import { sha256 } from '@noble/hashes/sha2.js';
import { hex, unhex, concat, utf8 } from './bytes.js';
import { htlcScript, hash160, pubkey, addressOfScript } from './zcash.js';
import { commitTo, commitToZcash, swapId } from './bsc.js';

export const LIMITS = {
  bnbLock: 3 * 3600,   // the user can take BNB back after this
  zecLock: 3600,       // the maker can take ZEC back after this, counted from when it locks
  margin: 75 * 60,     // minimum gap between the two, so the maker can always use a revealed secret
  zecRefundGrace: 900, // Zcash compares time locks with the median of recent block times, which trails the clock
  claimCutoff: 20 * 60 // do not reveal the secret with less than this left on the ZEC lock
};

export function userKeys(seedHex) {
  const seed = unhex(seedHex); if (seed.length !== 32) throw new Error('Bad recovery seed');
  const d = label => sha256(concat(utf8('ZecRoute/private/v1/' + label), seed));
  const secret = d('secret'), claimKey = d('zcash-claim');
  return { secret, claimKey, hashlock: '0x' + hex(sha256(secret)), claimHash: hex(hash160(pubkey(claimKey))), refundSalt: '0x' + hex(d('refund-salt')), deliverySalt: '0x' + hex(d('delivery-salt')), ovk: hex(d('disclosure')) };
}
export const userCommitments = (keys, bnbAddress, zcashAddress) => ({ hashlock: keys.hashlock, claimHash: keys.claimHash, refundCommit: commitTo(bnbAddress, keys.refundSalt), deliveryCommit: commitToZcash(zcashAddress, keys.deliverySalt) });

export const redeemScript = o => htlcScript({ hashlock: unhex(o.terms.hashlock), claimHash: unhex(o.claimHash), refundHash: unhex(o.makerHash), timelock: o.zecTimelock });
export const htlcAddress = o => addressOfScript(redeemScript(o));

/** Refuse a quote that is not exactly what was asked for, before any BNB moves. */
export function checkQuote(asked, order, now = Date.now() / 1000) {
  const t = order.terms;
  for (const k of ['hashlock', 'refundCommit', 'deliveryCommit']) if (t[k] !== asked[k]) throw new Error('The quote changed your ' + k);
  if (order.claimHash !== asked.claimHash) throw new Error('The quote changed your Zcash claim key');
  if (t.amount !== asked.amount) throw new Error('The quote changed the amount');
  if (order.swapId !== swapId(order.vault, t)) throw new Error('The swap id does not match its terms');
  if (t.timelock - now > LIMITS.bnbLock + 120 || t.timelock - now < LIMITS.bnbLock - 900) throw new Error('The quote has expired. Start again');
}

/** The user's own check that the ZEC is really there, from chain data, before the secret is revealed. */
export async function checkZecLock(lwd, order, confirmations, now = Date.now() / 1000) {
  if (order.zecTimelock - now < LIMITS.claimCutoff) throw Object.assign(new Error('Too little time is left to claim safely. Your BNB will be refundable instead'), { late: true });
  if (order.zecTimelock > order.terms.timelock) throw new Error('The ZEC lock outlasts the BNB lock');
  const redeem = redeemScript(order), [coins, tip] = [await lwd.utxos(addressOfScript(redeem)), await lwd.info()];
  const coin = coins.find(c => c.value >= order.zecValue && c.height > 0 && tip.height - c.height + 1 >= confirmations);
  return coin ? { coin, redeem, tip } : null;
}
