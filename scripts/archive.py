"""Verify the parts, then zip the signed file list and the launcher only."""
from pathlib import Path
import gzip
import hashlib
import json
import zipfile

base = Path("dist")
root = base / "app"
manifest = root / "flowledger-win-x64.json"
meta = json.loads(manifest.read_text(encoding="utf-8"))
release = "v" + meta["version"]
folder = Path("artifacts") / release
bundle = folder / ("FlowLedger-" + release + "-Windows-x64.zip")
names = ["README.txt", "FlowLedger.exe", "FlowLedger.exe.config",
         "app/" + manifest.name, "app/" + manifest.name + ".sig"]
for part in meta["files"]:
    data = (root / part["file"]).read_bytes()
    sha = hashlib.sha256(data).hexdigest()
    if sha != part["sha256"] or len(data) != part["bytes"]:
        raise ValueError("Mismatched part")
    if gzip.decompress((folder / ("part-" + sha + ".gz")).read_bytes()) != data:
        raise ValueError("Compressed update mismatch")
    names.append("app/" + part["file"])
with zipfile.ZipFile(bundle, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for name in names:
        z.write(base / name, "FlowLedger/" + name)
with zipfile.ZipFile(bundle) as z:
    if z.testzip() is not None:
        raise ValueError("Damaged zip file")
checksum = hashlib.sha256(bundle.read_bytes()).hexdigest() + "  " + bundle.name
(folder / "SHA256SUMS.txt").write_text(checksum + "\n", encoding="utf-8")
print(checksum)

