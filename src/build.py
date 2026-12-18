"""Build a portable offline workbench. No samples, downloads or model runtime."""
import math
from pathlib import Path

SRC = Path(__file__).resolve().parent
OUT = SRC.parent / "index.html"


def build():
    def source(name):
        return (SRC / name).read_text(encoding="utf-8")

    waveform = ['<svg aria-hidden="true" viewBox="0 0 225 90">']
    for i in range(45):
        level = (.5 + .5 * math.cos((i - 22) / 23 * math.pi)) * (
            .62 + .24 * math.sin(i * 1.9) + .16 * math.cos(i * .6)
        )
        height = max(4, int(85 * level))
        waveform.append(
            f'<rect x="{i*5}" y="{(90-height)/2:.2f}" width="3" height="{height:.2f}" '
            f'rx="1.5" opacity="{.4+level*.6:.2f}"/>'
        )
    waveform.append("</svg>")
    scripts = ("core", "demo", "app", "review", "storage", "connections", "actions", "keys")
    js = "\n".join(source(name + ".js") for name in scripts)
    if "</script" in js.lower():
        raise ValueError("An inline script contains a closing tag")
    html = source("page.html").replace("__CSS__", source("style.css"))
    html = html.replace("__WAVE__", "".join(waveform)).replace("__JS__", js)
    OUT.write_bytes(html.encode("utf-8"))


if __name__ == "__main__":
    build()
    print(OUT.name, OUT.stat().st_size, "bytes")
