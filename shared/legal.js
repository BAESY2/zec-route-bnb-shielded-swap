import { layout } from './pages.js';
// Canonical legal suite (source: /workspace/legal/*.md, version 2026-12-11), rendered to HTML by legal_build.py.
import LD from './legal-docs.json';
export const LEGAL_ORDER = ['/terms', '/privacy', '/aup', '/compliance', '/risk', '/non-custodial', '/referral-terms', '/oss/maintainer-agreement', '/restricted-jurisdictions', '/cookies'];
const SHORT = { '/terms': 'Terms', '/privacy': 'Privacy', '/aup': 'Acceptable use', '/compliance': 'Compliance', '/risk': 'Risk disclosure', '/non-custodial': 'Non-custodial', '/referral-terms': 'Referral terms', '/oss/maintainer-agreement': 'Maintainer agreement', '/restricted-jurisdictions': 'Restricted jurisdictions', '/cookies': 'Cookies' };
export const LEGAL_FOOTER = [['/terms', 'Terms'], ['/privacy', 'Privacy'], ['/aup', 'Acceptable use'], ['/compliance', 'Compliance'], ['/risk', 'Risk disclosure'], ['/non-custodial', 'Non-custodial'], ['/restricted-jurisdictions', 'Restricted jurisdictions'], ['/cookies', 'Cookies'], ['/legal', 'All legal documents']];
export const legalDocExists = p => !!LD.docs[p];
export function legalDoc(cfg, p) {
  const d = LD.docs[p]; if (!d) return null;
  const nav = '<nav class="zx-legalnav" aria-label="Legal documents">' + LEGAL_ORDER.map(u => '<a href="' + u + '"' + (u === p ? ' aria-current="page"' : '') + '>' + SHORT[u] + '</a>').join('') + '</nav>';
  return layout(cfg, { title: d.title + ' | ' + cfg.name, desc: d.title + ' (version ' + LD.version + ') for ' + cfg.name + ' and the ZecRoute platform. Non-custodial; Republic of Korea law; KCAB International arbitration, Seoul.', path: p, body: '<div class="zx-legal">' + nav + '<article class="zx-doc zx-legaldoc">' + d.html + '</article>' + nav + '</div>' });
}
export function legalIndex(cfg) {
  const items = LEGAL_ORDER.map((u, i) => '<li><a href="' + u + '"><b>' + LD.docs[u].title + '</b></a><br><span class="zx-small">' + u + '</span></li>').join('');
  return layout(cfg, { title: 'Legal documents | ' + cfg.name, desc: 'All legal and policy documents for the ZecRoute platform: terms, privacy, acceptable use, compliance, risk, non-custodial, referral, maintainer, restricted jurisdictions, cookies.', path: '/legal',
    body: '<article class="zx-doc"><h1>Legal documents</h1><p class="zx-small">Version ' + LD.version + '. These documents apply to zecroute.com, zecpocket.com and the ZecRoute platform services. Governing law: Republic of Korea. Disputes: KCAB International arbitration seated in Seoul.</p><ol class="zx-legalidx">' + items + '</ol><p class="zx-small">Contact: <a href="mailto:legal@zecroute.com">legal@zecroute.com</a> · Privacy: <a href="mailto:privacy@zecroute.com">privacy@zecroute.com</a> · Abuse: <a href="mailto:abuse@zecroute.com">abuse@zecroute.com</a> · Security: <a href="mailto:security@zecroute.com">security@zecroute.com</a></p></article>' });
}
