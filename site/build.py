#!/usr/bin/env python3
"""Builds Crit's site into a folder: the static files as they are, plus PRIVACY.md and TERMS.md as pages.

    python3 site/build.py _site

Reads only the Markdown those two files use: headings, paragraphs, lists, tables, links, bold and code.
"""
import html
import re
import shutil
import sys
from pathlib import Path

SITE = Path(__file__).parent
ROOT = SITE.parent
PAGES = {"privacy.html": "PRIVACY.md", "terms.html": "TERMS.md"}
# Links between the repository's files, as the site serves them.
LINKS = {
    "PRIVACY.md": "privacy.html",
    "TERMS.md": "terms.html",
    "SECURITY.md": "https://github.com/aledecicco/crit/blob/main/SECURITY.md",
    "LICENSE": "https://github.com/aledecicco/crit/blob/main/LICENSE",
}
NOTICE = (
    "Crit isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially "
    "involved in producing or managing Riot Games properties. Riot Games, and all associated properties are "
    "trademarks or registered trademarks of Riot Games, Inc."
)


def inline(text: str) -> str:
    text = html.escape(text, quote=False)
    text = re.sub(r"`([^`]+)`", r"<code>\1</code>", text)
    text = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", text)
    text = re.sub(r"\*([^*]+)\*", r"<em>\1</em>", text)
    return re.sub(r"\[([^\]]+)\]\(([^)]+)\)", lambda m: f'<a href="{LINKS.get(m[2], m[2])}">{m[1]}</a>', text)


def cells(line: str) -> list[str]:
    return [c.strip() for c in line.strip().strip("|").split("|")]


def body(markdown: str) -> str:
    out: list[str] = []
    lines = [line for line in markdown.splitlines() if line.strip() != NOTICE]
    i = 0
    while i < len(lines):
        line = lines[i]
        if not line.strip():
            i += 1
        elif line.startswith("#"):
            level = len(line) - len(line.lstrip("#"))
            out.append(f"<h{level}>{inline(line[level:].strip())}</h{level}>")
            i += 1
        elif line.startswith("|"):
            rows = []
            while i < len(lines) and lines[i].startswith("|"):
                rows.append(cells(lines[i]))
                i += 1
            head, rest = rows[0], rows[2:]
            out.append("<table>")
            if any(head):
                out.append("<tr>" + "".join(f"<th>{inline(c)}</th>" for c in head) + "</tr>")
            out += ["<tr>" + "".join(f"<td>{inline(c)}</td>" for c in row) + "</tr>" for row in rest]
            out.append("</table>")
        elif re.match(r"(-|\d+\.) ", line):
            tag = "ul" if line.startswith("-") else "ol"
            out.append(f"<{tag}>")
            while i < len(lines) and re.match(r"(-|\d+\.) ", lines[i]):
                out.append(f"<li>{inline(re.sub(r'^(-|\d+\.) ', '', lines[i]))}</li>")
                i += 1
            out.append(f"</{tag}>")
        else:
            out.append(f"<p>{inline(line)}</p>")
            i += 1
    return "\n".join(out)


def page(title: str, content: str) -> str:
    return f"""<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>{title} · Crit</title>
    <link rel="icon" href="favicon.ico" sizes="48x48" />
    <link rel="icon" href="favicon.svg" type="image/svg+xml" />
    <link rel="apple-touch-icon" href="apple-touch-icon.png" />
    <link rel="stylesheet" href="styles.css" />
  </head>
  <body>
    <header class="bug">
      <a class="brand" href="./"><img src="logo.svg" alt="Crit" /></a>
      <nav aria-label="Site">
        <a href="privacy.html">Privacy</a>
        <a href="terms.html">Terms</a>
        <a href="https://github.com/aledecicco/crit">Source</a>
      </nav>
    </header>
    <main class="doc wrap">
{content}
    </main>
    <footer>
      <div class="wrap">
        <p>{NOTICE}</p>
      </div>
    </footer>
  </body>
</html>
"""


def main() -> None:
    out = Path(sys.argv[1] if len(sys.argv) > 1 else "_site")
    if out.exists():
        shutil.rmtree(out)
    shutil.copytree(SITE, out, ignore=shutil.ignore_patterns("build.py", "__pycache__"))
    for name, source in PAGES.items():
        markdown = (ROOT / source).read_text()
        title = markdown.splitlines()[0].lstrip("# ").strip()
        (out / name).write_text(page(title, body(markdown)))


if __name__ == "__main__":
    main()
