"""Fail on missing, unfinished or mismatched PAK project skills."""
from pathlib import Path
import re
import yaml

ROOT = Path(__file__).resolve().parents[1]
SKILLS = ROOT / ".agents/skills"
EXPECTED = {"pak-" + slug for slug in ("architecture", "database-safety", "pm-validation",
            "oee-validation", "workflow", "ui-review", "performance", "release")}


def check(condition, message):
    if not condition:
        raise ValueError(message)


def validate():
    for name in sorted(EXPECTED):
        directory = SKILLS / name
        raw = (directory / "SKILL.md").read_text(encoding="utf-8")
        first, header, body = raw.split("---", 2)
        meta = yaml.safe_load(header)
        interface = yaml.safe_load((directory / "agents/openai.yaml").read_text(encoding="utf-8"))["interface"]
        check(not first and name == meta["name"] and len(meta["description"]) >= 60, name)
        check(len(body) > 400 and "TODO" not in raw and "qa/" in body, name)
        check(25 <= len(interface["short_description"]) <= 64, name + " short description")
        check("$" + name in interface["default_prompt"] and interface["display_name"], name)
        for ref in re.findall(r"(?<![\w/])qa/[\w-]+\.py", body):
            check((ROOT / ref).is_file(), name + " unknown tool " + ref)
        for test in re.findall(r"\btest_[a-z0-9_]+", body):
            check((ROOT / "backend/tests" / (test + ".py")).is_file(), name + " unknown test " + test)
    print(f"{len(EXPECTED)} PAK skill contracts verified.")


if __name__ == "__main__":
    validate()
