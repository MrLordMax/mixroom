"""Packs the extension for the download page: docs/MixRoom.zip and docs/version.json. Copies look.js, which the page uses too."""
import json
import pathlib
import shutil
import zipfile

root = pathlib.Path(__file__).resolve().parent.parent
extension = root / "extension"
docs = root / "docs"

manifest = json.loads((extension / "manifest.json").read_text(encoding="utf8"))
if "homepage_url" not in manifest:
    raise SystemExit("Add homepage_url (the download page) to extension/manifest.json, or nobody will be told about updates.")

with zipfile.ZipFile(docs / "MixRoom.zip", "w", zipfile.ZIP_DEFLATED) as z:
    for path in sorted(extension.rglob("*")):
        if path.is_file():
            z.write(path, pathlib.PurePosixPath("MixRoom", path.relative_to(extension).as_posix()))

shutil.copyfile(extension / "look.js", docs / "look.js")
(docs / "version.json").write_text(json.dumps({"version": manifest["version"]}) + "\n", encoding="utf8")
print("Packed version", manifest["version"])
