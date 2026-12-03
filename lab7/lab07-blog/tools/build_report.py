"""Збирає docs/report.md з docs/report_template.md.

Маркери в шаблоні:
  {{code:lab06/04_crud_read.js}}         — увесь файл як блок коду
  {{code:lab06/02_insert_data.js#1-40}}  — лише рядки 1–40
Мова підсвічування визначається за розширенням файлу.
Запуск:  python tools/build_report.py
"""
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
LANG = {".js": "javascript", ".sql": "sql", ".sh": "bash", ".ps1": "powershell", ".yml": "yaml", ".py": "python",
        ".html": "html", ".css": "css"}


def code_block(match):
    path, _, rng = match.group(1).partition("#")
    file = ROOT / path
    lines = file.read_text(encoding="utf-8").rstrip().splitlines()
    if rng:
        start, end = (int(x) for x in rng.split("-"))
        lines = lines[start - 1:end]
    return "```" + LANG.get(file.suffix, "") + "\n" + "\n".join(lines) + "\n```"


template = (ROOT / "docs" / "report_template.md").read_text(encoding="utf-8")
report = re.sub(r"\{\{code:([^}]+)\}\}", code_block, template)
(ROOT / "docs" / "report.md").write_text(report, encoding="utf-8")
print("docs/report.md:", len(report.splitlines()), "рядків")
