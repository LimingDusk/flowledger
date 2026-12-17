"""Verify the parts, then zip the signed file list and the launcher only."""
from pathlib import Path
import gzip
import hashlib
import json
import zipfile
import os
import shutil
import subprocess

base = Path("dist")
root = base / "app"
manifest = root / "flowledger-win-x64.json"
meta = json.loads(manifest.read_text(encoding="utf-8"))
release = "v" + meta["version"]
folder = Path("artifacts") / release
bundle = folder / ("FlowLedger-" + release + "-Windows-x64.zip")
names = ["README.txt", "FlowLedger.exe", "FlowLedger.exe.config",
         "app/" + manifest.name, "app/" + manifest.name + ".sig"]
signed = (folder / (manifest.name + ".sig")).read_bytes() + manifest.read_bytes()
if (folder / "flowledger-win-x64.feed").read_bytes() != signed:
    raise ValueError("Signed feed differs from embedded manifest")
expected = {"flowledger-win-x64.feed", manifest.name, manifest.name + ".sig", bundle.name, "SHA256SUMS.txt"}
for part in meta["files"]:
    expected.add("part-" + part["sha256"] + ".gz")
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
# Build the installer exclusively from the signed portable package. Its
# uninstaller carries hashes of the shipped files, not a second payload.
maintenance = Path("stage/maintenance")
inventory = "".join(hashlib.sha256((base / name).read_bytes()).hexdigest() + " " + name + "\n" for name in names)
(maintenance / "inventory.txt").write_text(inventory, encoding="ascii")
setup = folder / "FlowLedger-Setup.exe"
expected.add(setup.name)
compiler = shutil.which("makensis")
if not compiler:
    compiler = next((str(Path(os.environ[key]) / "NSIS/makensis.exe")
                     for key in ("ProgramFiles(x86)", "ProgramFiles")
                     if key in os.environ and (Path(os.environ[key]) / "NSIS/makensis.exe").exists()), None)
if not compiler:
    raise RuntimeError("Install NSIS 3 and make makensis available on PATH.")
flag = "/" if os.name == "nt" else "-"
subprocess.run([compiler, flag+"NOCD", flag+"V3", flag+"INPUTCHARSET", "UTF8",
                flag+"DVERSION="+meta["version"], "windows/installer/FlowLedger.nsi"], check=True)
if setup.read_bytes()[:2] != b"MZ":
    raise ValueError("Windows installer missing")
checksum = "".join(hashlib.sha256(f.read_bytes()).hexdigest() + "  " + f.name + "\n" for f in [bundle,setup])
(folder / "SHA256SUMS.txt").write_text(checksum, encoding="utf-8")
if {f.name for f in folder.iterdir()} != expected:
    raise ValueError("Unlisted or missing release assets. Build in a fresh directory before publishing.")
print(checksum)
