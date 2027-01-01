// BNB Chain wallets announce themselves over EIP-6963; Noir Wallet also offers a Zcash address.
import { getNoirWallet } from '@noir-wallet/sdk';
const CHAIN = '0x61', found = new Map();
addEventListener('eip6963:announceProvider', e => { const { info, provider } = e.detail || {}; if (info?.uuid && provider) found.set(info.uuid, { name: info.name, icon: info.icon, provider }); });
dispatchEvent(new Event('eip6963:requestProvider'));
export function bnbWallets() {
  dispatchEvent(new Event('eip6963:requestProvider'));
  return found.size ? [...found.values()] : window.ethereum ? [{ name: 'Browser wallet', provider: window.ethereum }] : [];
}
export async function connect(w, rpc) {
  const [address] = await w.provider.request({ method: 'eth_requestAccounts' });
  await toTestnet(w.provider, rpc);
  return address.toLowerCase();
}
export async function toTestnet(p, rpc) {
  if (await p.request({ method: 'eth_chainId' }) === CHAIN) return;
  try { await p.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: CHAIN }] }); }
  catch (e) {
    if (e.code === 4001) throw e;
    await p.request({ method: 'wallet_addEthereumChain', params: [{ chainId: CHAIN, chainName: 'BNB Smart Chain Testnet', nativeCurrency: { name: 'tBNB', symbol: 'tBNB', decimals: 18 }, rpcUrls: [rpc], blockExplorerUrls: ['https://testnet.bscscan.com'] }] });
  }
  if (await p.request({ method: 'eth_chainId' }) !== CHAIN) throw new Error('Switch your wallet to BNB Smart Chain Testnet to continue');
}
export const noir = () => getNoirWallet();
export async function noirAddress() {
  const w = noir(); if (!w) throw new Error('Noir Wallet is not installed in this browser');
  const a = await w.zcash.connect();
  if (!a?.shielded) throw new Error('Noir Wallet did not share a shielded address');
  if (!a.shielded.startsWith('utest1')) throw new Error('Noir Wallet is on mainnet. Turn on Testnet Mode in its settings, then try again');
  return a.shielded;
}
export const said = e => e?.code === 4001 || /user (rejected|denied)/i.test(e?.message || '') ? 'You declined the request in your wallet. Nothing was sent.' : e?.message || String(e);
