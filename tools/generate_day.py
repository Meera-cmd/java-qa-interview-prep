#!/usr/bin/env python3
"""
generate_day.py - scaffold a new day (one 15-minute set, or one combined 1-hour set) in the question bank.

  python3 tools/generate_day.py --list                         # topics, how many days each has, today's day
  python3 tools/generate_day.py --topic selenium               # add the next day for a topic (4 question stubs)
  python3 tools/generate_day.py --topic api --questions 5 --title "Contract testing and auth"
  python3 tools/generate_day.py --topic combined --title "Mock interview E: fintech lead"   # 12 stubs with SECTION:
  python3 tools/generate_day.py --topic git --build            # scaffold, then run build_bank.py --check

The new day is written to content/parts/<topic>/NN.md (the next free file number). Every stub contains TODO
markers, and build_bank.py refuses to publish a set that still has a TODO in Q/A/E, so a half-written day can't
go live by accident. Fill in the questions (see the format notes at the top of tools/build_bank.py), then run:

  python3 tools/build_bank.py            # rebuild data/catalog.json, data/sets/*.json and the new set's PDF
  node tools/verify_java.js <set-id>     # compile + run any runnable Java (needs JDK 17 on PATH)

Adding days changes the rotation length for that topic (day index = days since start_date in IST, modulo the
number of days), so the set shown "today" can shift; that's expected.
"""
import argparse, datetime, json, re, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PARTS = ROOT / "content" / "parts"
TIERS = ["easy", "moderate", "difficult", "tricky"]
SECTIONS = ["java", "selenium", "frameworks", "testng", "bdd", "manual", "lead", "ai", "jenkins", "git", "jira", "docker", "webauto", "api"]


def topic_text(topic):
    return "\n".join(f.read_text(encoding="utf-8") for f in sorted((PARTS / topic).glob("*.md")))


def day_numbers(topic):
    return [int(m) for m in re.findall(r"^=== day (\d+)", topic_text(topic), re.M)]


def stub(tier, qtype, section=None):
    lines = [f"--- {tier} {qtype} | TODO topic title"]
    if section: lines.append(f"SECTION: {section}")
    lines += ["Q:", "TODO: the question, phrased as an interviewer would ask it.",
              "A:", "TODO: the concise interview answer (what to say in 2-3 minutes).",
              "E:", "TODO: the detailed, topic-wise explanation."]
    if qtype == "coding":
        lines += ["CX: TODO time/space complexity", "```java", "// TODO: most efficient solution with inline comments", "```",
                  "```harness", "// TODO (optional): a public class with main() that tests the solution and prints ALL TESTS PASSED", "```"]
    if qtype == "locator":
        lines += ["TARGET: TODO css selector that matches exactly the expected element(s)", "LOC: TODO model XPath", "LOC: TODO model CSS",
                  "```html", "<!-- TODO: the HTML snippet under test -->", "```"]
    lines.append("SRC: TODO source URL(s), comma separated")
    return "\n".join(lines)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--topic"); ap.add_argument("--title", default="TODO set title")
    ap.add_argument("--questions", type=int); ap.add_argument("--list", action="store_true"); ap.add_argument("--build", action="store_true")
    a = ap.parse_args()
    topics = sorted(d.name for d in PARTS.iterdir() if d.is_dir())
    if a.list or not a.topic:
        cat = json.loads((ROOT / "data" / "catalog.json").read_text())
        off = (datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=5, minutes=30))).date() - datetime.date.fromisoformat(cat["start_date"])).days
        for t in topics:
            n = len(day_numbers(t))
            today = (off // 2) % n + 1 if t == "combined" else off % n + 1
            print(f"{t:12s} {n:3d} day(s)   today/next: day {today}")
        if not a.topic: return
    if a.topic not in topics: sys.exit(f"Unknown topic {a.topic!r}. Choose one of: {', '.join(topics)}")
    combined = a.topic == "combined"
    count = a.questions or (12 if combined else 4)
    if not (10 <= count <= 16 if combined else 3 <= count <= 6): sys.exit("Topic sets need 3-6 questions; combined sets need 10-16.")
    day = max(day_numbers(a.topic) or [0]) + 1
    tiers = (["easy"] * 3 + ["moderate"] * 5 + ["difficult"] * 3 + ["tricky"] * 3)[:count] if combined else \
            (["easy", "moderate", "difficult", "tricky", "moderate", "difficult"])[:count]
    tiers = sorted(tiers, key=TIERS.index)
    types = ["theory", "coding" if a.topic in ("java", "selenium", "api", "testng") else "scenario", "scenario", "theory", "scenario", "coding"]
    if a.topic == "selenium": types[3] = "locator"
    body = [f"=== day {day} | {a.title}"]
    for i, t in enumerate(tiers):
        sec = SECTIONS[i % len(SECTIONS)] if combined else None
        body.append(stub(t, ["theory", "scenario", "coding", "theory"][i % 4] if combined else types[i % len(types)], sec))
    files = sorted((PARTS / a.topic).glob("*.md"))
    nxt = (max(int(f.stem) for f in files if f.stem.isdigit()) + 1) if files else 0
    out = PARTS / a.topic / f"{nxt:02d}.md"
    out.write_text("\n" + "\n\n".join(body) + "\n", encoding="utf-8")
    print(f"Wrote {out.relative_to(ROOT)}: day {day} of {a.topic} with {count} question stubs. Fill in every TODO, then run python3 tools/build_bank.py")
    if a.build:
        r = subprocess.run([sys.executable, str(ROOT / "tools" / "build_bank.py"), "--check"])
        if r.returncode: print("(build --check reports the TODOs above until you fill them in)")


if __name__ == "__main__":
    main()
