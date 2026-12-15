#!/usr/bin/env python3
"""把 module/ 打包成 KernelSU / Magisk 可安装的 zip。"""
from pathlib import Path
import re
import sys
import zipfile

ROOT = Path(__file__).resolve().parent.parent
MODULE = ROOT / "module"
DIST = ROOT / "dist"


def main() -> int:
    prop = (MODULE / "module.prop").read_text(encoding="utf-8")
    version = re.search(r"^version=(.+)$", prop, re.M)
    ident = re.search(r"^id=(.+)$", prop, re.M)
    if not version or not ident:
        print("module.prop 缺少 id 或 version", file=sys.stderr)
        return 1
    DIST.mkdir(exist_ok=True)
    out = DIST / f"{ident.group(1).strip()}-v{version.group(1).strip()}.zip"
    out.unlink(missing_ok=True)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for path in sorted(MODULE.iterdir()):
            if not path.is_file() or path.name.startswith("."):
                continue
            info = zipfile.ZipInfo(path.name, date_time=(1980, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = (0o755 if path.suffix == ".sh" else 0o644) << 16
            z.writestr(info, path.read_bytes())
    print(out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
