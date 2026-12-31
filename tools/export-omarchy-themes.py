#!/usr/bin/env python3
"""Local Omarchy layer: Gallery's built-in themes, made from the Omarchy themes on this computer.

Each Omarchy theme (Omarchy's own in /usr/share/omarchy/themes, then the user's in ~/.config/omarchy/themes, which win
on the same name) becomes a gallery-theme file entry: its background, foreground and accent (and a light theme's
lighter background), its mode, and a 400 x 225 preview cut from its first wallpaper (or its preview.png). Written to
web/static/themes: index.json with every theme, and one .webp preview each. Run again after adding themes, then
rebuild the web (local-build.sh).

    tools/export-omarchy-themes.py
"""

import json
import re
import subprocess
from pathlib import Path

from PIL import Image, ImageOps

ROOTS = [Path("/usr/share/omarchy/themes"), Path.home() / ".config/omarchy/themes"]
OUT = Path(__file__).resolve().parent.parent / "web/static/themes"
HEX = re.compile(r"^#[0-9a-fA-F]{6}$")
THEME_ID = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
CONTROL = re.compile(r"[\x00-\x1f\x7f]")
WORDS = {"dnd": "D&D", "rlyeh": "R'lyeh"}


def palette(folder: Path) -> dict:
    out = subprocess.run(
        ["omarchy-theme-color", "--file", str(folder / "colors.toml"), "--all"],
        capture_output=True, text=True, check=True,
    ).stdout
    return dict(line.split("\t", 1) for line in out.splitlines() if "\t" in line)


def normalize_id(raw: str) -> str:
    cleaned = re.sub(r"[^a-z0-9]+", "-", raw.lower()).strip("-")[:64].rstrip("-")
    return cleaned if THEME_ID.match(cleaned) else ""


def title(name: str, fallback: str) -> str:
    label = " ".join(WORDS.get(w, w.capitalize()) for w in re.split(r"[-_]+", name) if w)
    label = CONTROL.sub("", label).strip()[:60].rstrip()
    return label or fallback[:60]


def preview(folder: Path, target: Path) -> bool:
    bg_dir = folder / "backgrounds"
    images = (
        sorted(p for p in bg_dir.glob("*") if p.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp"))
        if bg_dir.is_dir()
        else []
    )
    source = images[0] if images else folder / "preview.png"
    if not source.is_file():
        return False
    try:
        with Image.open(source) as image:
            image.draft("RGB", (800, 450))
            ImageOps.fit(image.convert("RGB"), (400, 225), Image.Resampling.LANCZOS).save(target, "WEBP", quality=72)
        return True
    except (OSError, Image.DecompressionBombError) as exc:
        print(f"skip preview for {folder.name} ({source.name}): {exc}")
        target.unlink(missing_ok=True)
        return False


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    folders = {}
    for root in ROOTS:
        for folder in sorted(root.glob("*")) if root.is_dir() else []:
            if (folder / "colors.toml").is_file():
                folders[folder.name] = folder
    themes = []
    seen_ids: set[str] = set()
    exported_webps: set[str] = set()
    for name, folder in sorted(folders.items()):
        theme_id = normalize_id(name)
        if not theme_id:
            print(f"skip {name}: invalid theme id")
            continue
        if theme_id in seen_ids:
            print(f"skip {name}: duplicate theme id {theme_id}")
            continue
        try:
            p = palette(folder)
        except subprocess.CalledProcessError:
            print(f"skip {name}: no palette")
            continue
        accent = p.get("accent") or p.get("blue")
        if not all(HEX.match(p.get(k) or "") for k in ("background", "foreground")) or not HEX.match(accent or ""):
            print(f"skip {name}: incomplete palette")
            continue
        seen_ids.add(theme_id)
        mode = "light" if (folder / "light.mode").exists() or p.get("mode", p.get("theme_type")) == "light" else "dark"
        theme = {
            "format": "gallery-theme",
            "version": 1,
            "id": theme_id,
            "name": title(name, theme_id),
            "author": "Omarchy" if folder.parent == ROOTS[0] else "",
            "mode": mode,
            "palette": {"background": p["background"].lower(), "foreground": p["foreground"].lower(), "accent": accent.lower()},
        }
        if mode == "light" and HEX.match(p.get("lighter_background") or ""):
            theme["palette"]["lighterBackground"] = p["lighter_background"].lower()
        if not theme["author"]:
            del theme["author"]
        webp_name = f"{theme_id}.webp"
        if preview(folder, OUT / webp_name):
            theme["preview"] = f"/themes/{webp_name}"
            exported_webps.add(webp_name)
        themes.append(theme)
    (OUT / "index.json").write_text(json.dumps(themes, indent=1) + "\n")
    pruned = 0
    if folders:
        for stale in OUT.glob("*.webp"):
            if stale.name not in exported_webps:
                stale.unlink()
                pruned += 1
    suffix = f" (pruned {pruned} stale .webp)" if pruned else ""
    print(f"{len(themes)} themes written to {OUT}{suffix}")


if __name__ == "__main__":
    main()
