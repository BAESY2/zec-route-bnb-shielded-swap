// Runs the prover off the main thread. It has no network code: a request and its answer are all it sees.
import init, * as prover from '/private/prover.js';
const ready = init({ module_or_path: '/private/prover_bg.wasm' });
onmessage = async ({ data: { id, fn, args } }) => {
  try { await ready; postMessage({ id, value: prover[fn](...args) }); }
  catch (e) { postMessage({ id, error: String(e?.message || e) }); }
};
