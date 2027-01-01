import { $, api, esc, prove } from './common.js';
import { checkReceipt } from './receipt.js';

const input = $('#pv-in'), out = $('#pv-out'), go = $('#pv-go');
$('#pv-file').onchange = async e => { const f = e.target.files[0]; if (f) { input.value = await f.text(); go.click(); } };
go.onclick = async () => {
  out.innerHTML = ''; let receipt;
  try { receipt = JSON.parse(input.value); } catch { out.innerHTML = '<p class="zx-err">That is not a receipt. Paste the whole file, including the first and last bracket.</p>'; return; }
  go.disabled = true; go.classList.add('loading');
  const list = document.createElement('ul'); list.className = 'pv-checks'; out.append(list);
  try {
    let all = true, value;
    for await (const c of checkReceipt(receipt, await api('config'), prove)) { all &&= c.ok; value = c.value ?? value; list.insertAdjacentHTML('beforeend', `<li class="${c.ok ? 'ok' : 'bad'}"><b>${esc(c.title)}</b><span>${esc(c.detail)}</span></li>`); }
    list.insertAdjacentHTML('beforebegin', `<p class="pv-sum">${all ? `Verified. ${value / 1e8} TAZ reached the address on this receipt.` : 'This receipt does not check out.'}</p>`);
  } catch (e) { out.insertAdjacentHTML('beforeend', `<p class="zx-err">${esc(e.message)}</p>`); }
  go.disabled = false; go.classList.remove('loading');
};
