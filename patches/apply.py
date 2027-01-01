#!/usr/bin/env python3
"""Apply the 2026-12-23 and 2026-12-26 production hotfixes to a built bundle."""
from pathlib import Path
import hashlib, json, sys

root = Path(__file__).resolve().parent.parent
data = json.loads((root / "patches/live-hotfixes.json").read_text())
src = root / "dist/zecroute.js"
dst = root / "dist/zecroute-current.js"
text = src.read_text()
base_hash = hashlib.sha256(text.encode()).hexdigest()
for i, change in enumerate(data["changes"], 1):
    count = text.count(change["find"])
    if count != 1:
        sys.exit(f"Hotfix {i}: expected one match, found {count}. Port the hotfixes to the modular source before deploying.")
    text = text.replace(change["find"], change["replace"], 1)
live_hash = hashlib.sha256(text.encode()).hexdigest()
dst.write_text(text)
if base_hash == data["baseSha256"] and live_hash != data["liveSha256"]:
    sys.exit("Result does not match the verified live bundle.")
print(f"Wrote {dst.relative_to(root)}; matches verified live bundle: {live_hash == data['liveSha256']}")
