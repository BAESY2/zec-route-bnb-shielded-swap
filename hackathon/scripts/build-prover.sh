#!/usr/bin/env bash
# Rebuilds the WASM prover. Only needed when zcash-prover/ changes; the output is committed.
# Needs rustup and wasm-bindgen-cli 0.2.132.
set -euo pipefail
cd "$(dirname "$0")/../../zcash-prover"
cargo build --release --locked --target wasm32-unknown-unknown
wasm-bindgen --target web --no-typescript --out-dir ../hackathon/public/private --out-name prover target/wasm32-unknown-unknown/release/zcash_prover.wasm
cd ../hackathon/public/private && sha256sum prover_bg.wasm prover.js
