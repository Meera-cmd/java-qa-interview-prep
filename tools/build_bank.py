#!/usr/bin/env python3
"""
build_bank.py - compile the human-written question bank in content/*.md into the static JSON the app reads.

  python3 tools/build_bank.py                 # rebuild data/catalog.json + data/sets/*.json (+ PDFs that changed)
  python3 tools/build_bank.py --no-pdf        # JSON only (fast)
  python3 tools/build_bank.py --pdf-all       # re-render every PDF
  python3 tools/build_bank.py --check         # parse + validate only, write nothing

Content format (one file per topic, content/<topic-id>.md; combined 1-hour sets live in content/combined.md):

  # id: selenium
  # name: Selenium with Java
  # icon: 🌐
  # blurb: Locators, waits, coding, tricky behaviour ...
  # order: 2

  === day 1                       <- one 15-minute set (or, in combined.md, one 1-hour set)
  --- easy theory | Waits         <- tier (easy|moderate|difficult|tricky)  type (theory|scenario|coding|locator)  | topic
  SECTION: selenium               <- (combined.md only) which topic section the question belongs to
  Q:
  question text (blank line = new paragraph)
  ```html                         <- locator questions: the HTML snippet shown to the candidate
  ...
  ```
  TARGET: css selector that matches exactly the element(s) the candidate must locate (locator questions)
  A:
  interview answer (what to say in the interview)
  E:
  topic-wise detailed explanation
  ```java                         <- solution / demo code (```code:gherkin, ```code:groovy, ```code:yaml ... for other languages)
  ...
  ```
  ```harness                      <- Java test harness (prints ALL TESTS PASSED) => question runs on Judge0
  ...
  ```
  CX: complexity
  SRC: url, url

A `java` code block plus a `harness` block makes a coding question runnable in the browser (Judge0, Java 17);
a `java` block with a `public static void main` and no harness becomes a runnable demo. Other code is display-only.
Question keys are "<set_id>:<n>", e.g. "selenium-03:2"; the set file is data/sets/<set_id>.json.
"""
import argparse, datetime, hashlib, html, json, os, re, subprocess, sys, tempfile, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from publish_session import make_starter  # noqa: E402  (reuse the starter-skeleton generator)

TIERS = ["easy", "moderate", "difficult", "tricky"]
TYPES = ["coding", "theory", "scenario", "locator"]
START_DATE = "2026-12-03"           # day 1 of the rotation (Asia/Calcutta)
FIELD = re.compile(r"^(Q|A|E|CX|SRC|TARGET|SECTION|MAIN|TITLE|LOC):\s*(.*)$")


def read_source(path):
    """content/<topic>.md, or a folder content/parts/<topic>/ whose *.md files are concatenated in name order."""
    if path.is_dir():
        return "\n".join(f.read_text(encoding="utf-8") for f in sorted(path.glob("*.md")))
    return path.read_text(encoding="utf-8")


def sources():
    files = {p.stem: p for p in (ROOT / "content").glob("*.md")}
    for d in (ROOT / "content" / "parts").glob("*") if (ROOT / "content" / "parts").exists() else []:
        if d.is_dir(): files[d.name] = d
    return [files[k] for k in sorted(files)]


def parse_file(path):
    meta, days, cur_day, cur_q, field, fence, fence_buf = {}, [], None, None, None, None, []
    for raw in read_source(path).splitlines():
        line = raw.rstrip("\n")
        if fence is not None:                       # inside ``` block: verbatim
            if line.strip() == "```":
                cur_q.setdefault("_blocks", []).append((fence, "\n".join(fence_buf).rstrip() + "\n"))
                fence, fence_buf = None, []
            else:
                fence_buf.append(line)
            continue
        m = re.match(r"^#\s*(\w+):\s*(.*)$", line)
        if m and cur_day is None:
            meta[m.group(1)] = m.group(2).strip(); continue
        m = re.match(r"^===\s*day\s+(\d+)\s*(?:\|\s*(.*))?$", line, re.I)
        if m:
            cur_day = {"day": int(m.group(1)), "title": (m.group(2) or "").strip(), "questions": []}
            days.append(cur_day); cur_q = None; continue
        m = re.match(r"^---\s*(\w+)\s+(\w+)\s*\|\s*(.+)$", line)
        if m:
            cur_q = {"tier": m.group(1).lower(), "type": m.group(2).lower(), "topic": m.group(3).strip(), "Q": [], "A": [], "E": []}
            cur_day["questions"].append(cur_q); field = None; continue
        if cur_q is None:
            continue
        m = re.match(r"^```\s*([\w:+-]+)?\s*$", line)
        if m and m.group(1):                         # labelled fence => code block (java/html/harness/code:x)
            fence = m.group(1); fence_buf = []; continue
        if m and field:                              # unlabelled fence => stays inline in Q/A/E text
            inline = [line]
            continue_inline = True
            cur_q[field].append(line); cur_q["_inline"] = not cur_q.get("_inline", False); continue
        if cur_q.get("_inline") and field:
            cur_q[field].append(line); continue
        m = FIELD.match(line)
        if m:
            k, v = m.group(1), m.group(2)
            if k == "LOC":
                cur_q.setdefault("LOC", []).append(v.strip()); field = None; continue
            if k in ("Q", "A", "E"):
                field = k
                if v: cur_q[k].append(v)
            else:
                cur_q[k] = v.strip(); field = None
            continue
        if field:
            cur_q[field].append(line)
    return meta, days


def clean(lines):
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()


def main_class_of(src):
    m = re.search(r"(?:class|record|enum)\s+(\w+)[^{]*\{(?:(?!\n(?:public\s+)?(?:final\s+)?class\s).)*?public\s+static\s+void\s+main\s*\(", src or "", re.S)
    if m: return m.group(1)
    for m in re.finditer(r"^(?:public\s+)?(?:final\s+)?class\s+(\w+)", src or "", re.M):
        body = src[m.end():]
        nxt = re.search(r"^(?:public\s+)?(?:final\s+)?class\s+\w+", body, re.M)
        if "static void main" in (body[:nxt.start()] if nxt else body): return m.group(1)
    return None


def build_question(q, set_id, n, topic_id, errors):
    where = f"{set_id} Q{n}"
    if q["tier"] not in TIERS: errors.append(f"{where}: bad tier {q['tier']}")
    if q["type"] not in TYPES: errors.append(f"{where}: bad type {q['type']}")
    for k in ("Q", "A", "E"):
        if not clean(q[k]): errors.append(f"{where}: missing {k}")
        elif "TODO" in clean(q[k]): errors.append(f"{where}: {k} still contains a TODO placeholder (from generate_day.py)")
    blocks = q.get("_blocks", [])
    html_snip = next((b for t, b in blocks if t == "html"), None)
    harness = next((b for t, b in blocks if t == "harness"), None)
    code_t, code = next(((t, b) for t, b in blocks if t not in ("html", "harness")), (None, None))
    lang = None
    if code_t:
        lang = code_t.split(":", 1)[1] if code_t.startswith("code:") else code_t
    o = {
        "key": f"{set_id}:{n}", "id": n, "tier": q["tier"], "type": q["type"], "topic": q["topic"],
        "section": q.get("SECTION") or topic_id,
        "topic_tags": [re.split(r"[:;]", q["topic"])[0].strip()],
        "question": clean(q["Q"]), "interview_answer": clean(q["A"]), "explanation": clean(q["E"]),
        "solution_code": code, "code_lang": lang, "complexity": q.get("CX"),
        "sources": [s.strip() for s in q.get("SRC", "").split(",") if s.strip()],
    }
    if html_snip is not None:
        o["html"] = html_snip; o["target"] = q.get("TARGET"); o["model_locators"] = q.get("LOC", [])
        if not o["target"]: errors.append(f"{where}: locator question without TARGET")
    if q["type"] == "locator" and html_snip is None: errors.append(f"{where}: locator question without html block")
    runnable = False
    if lang == "java" and harness:
        o["test_harness"] = harness
        mc = q.get("MAIN") or main_class_of(harness)
        if not mc: errors.append(f"{where}: harness has no main class")
        o["main_classes"] = [mc] if mc else []
        o["starter_code"] = make_starter(code) if q["type"] == "coding" else None
        runnable = True
    elif lang == "java" and code and "static void main" in code:
        mc = q.get("MAIN") or main_class_of(code)
        o["main_classes"] = [mc] if mc else []
        o["test_harness"] = None; o["starter_code"] = None
        runnable = bool(mc)
    else:
        o["test_harness"] = None; o["main_classes"] = []; o["starter_code"] = None
    o["runnable"] = runnable
    o["jvm_args"] = []
    if q["type"] == "coding" and lang == "java" and not runnable:
        o["run_note"] = "Display-only: needs a real browser/driver or library that Judge0 does not provide."
    return o


def summarize(qs):
    return {
        "question_count": len(qs),
        "tiers": {t: sum(1 for q in qs if q["tier"] == t) for t in TIERS},
        "types": {t: sum(1 for q in qs if q["type"] == t) for t in TYPES},
        "topics": sorted({q["topic_tags"][0] for q in qs}),
    }


def render_pdf(s, pdf_path):
    from pygments import highlight
    from pygments.lexers import get_lexer_by_name, TextLexer
    from pygments.formatters import HtmlFormatter
    fmt = HtmlFormatter(style="friendly")
    e = lambda x: html.escape(x or "")
    def hl(code, lang):
        try: lx = get_lexer_by_name(lang or "text")
        except Exception: lx = TextLexer()
        return highlight(code or "", lx, fmt)
    inl = lambda t: re.sub(r"\*\*([^*\n]+)\*\*", r"<b>\1</b>", re.sub(r"`([^`\n]+)`", r"<code>\1</code>", e(t)))
    def text_block(x):
        return "".join(f"<p>{inl(p).replace(chr(10), '<br>')}</p>" for p in re.split(r"\n\s*\n", x or "") if p.strip())
    def para(x):
        parts = re.split(r"```(\w*)\n([\s\S]*?)```", x or "")
        out = []
        for i in range(0, len(parts), 3):
            out.append(text_block(parts[i]))
            if i + 2 < len(parts): out.append(hl(parts[i + 2].rstrip("\n"), parts[i + 1] or "text"))
        return "".join(out)
    qs = s["questions"]
    rows = "".join(f"<tr><td>Q{q['id']}</td><td>{e(q['tier'].title())}</td><td>{e(q['type'].title())}</td><td>{e(q['topic'])}</td></tr>" for q in qs)
    body = []
    for q in qs:
        src = "".join(f'<li><a href="{e(x)}">{e(x)}</a></li>' for x in q.get("sources") or [])
        body.append(f"""<section class="q"><h3>Q{q['id']}. <span class="b {q['tier']}">{q['tier']}</span> <span class="b t">{q['type']}</span></h3>
          <div class="topic">{e(q['topic'])}</div><div class="question">{para(q['question'])}
          {('<h4>HTML snippet</h4>' + hl(q['html'], 'html')) if q.get('html') else ''}</div>
          <h4>Interview answer</h4>{para(q['interview_answer'])}
          <h4>Detailed explanation</h4>{para(q['explanation'])}
          {f"<h4>{'Solution' if q['type']=='coding' else 'Code'} (with inline comments)</h4>{hl(q['solution_code'], q.get('code_lang'))}" if q.get('solution_code') else ''}
          {f"<p><b>Complexity:</b> {e(q['complexity'])}</p>" if q.get('complexity') else ''}
          {f"<h4>Test harness</h4>{hl(q['test_harness'], 'java')}" if q.get('test_harness') else ''}
          {f"<h4>Sources</h4><ul class='src'>{src}</ul>" if src else ''}</section>""")
    tiers = ", ".join(f"{v} {k}" for k, v in s["tiers"].items() if v)
    types = ", ".join(f"{v} {k}" for k, v in s["types"].items() if v)
    summary = f"""<h2>Summary</h2><p>A <b>{s['minutes']}-minute</b> mock interview with <b>{len(qs)} questions</b> pitched at a
      7-10 year Lead Automation Tester / SDET profile: {tiers} by difficulty; {types} by type. Topics: {e(', '.join(s['topics']))}.</p>
      <p>How to use it: answer each question aloud or in writing in about {max(2, s['minutes'] // max(1, len(qs)))} minutes, then compare with the
      <i>interview answer</i> (the concise version to say) and read the <i>explanation</i> to understand the topic. Your own answers and
      ratings stay in your private account in the app, never in this public document.</p>
      <table class="idx"><tr><th>#</th><th>Tier</th><th>Type</th><th>Topic</th></tr>{rows}</table>"""
    doc = f"""<!doctype html><html><head><meta charset="utf-8"><title>{e(s['title'])}</title><style>
      @page {{ size: A4; margin: 16mm 14mm; }}
      body {{ font-family: 'DejaVu Sans', Arial, sans-serif; font-size: 10.5pt; color:#1c2333; line-height:1.45 }}
      p code {{ background:#eef1f6; padding:0 3px; border-radius:3px; font-size:.9em; font-family:'DejaVu Sans Mono', monospace }}
      h1 {{ font-size: 19pt; margin:0 0 4px; color:#0b3d91 }} .sub {{ color:#555; margin-bottom:14px }}
      h2 {{ color:#0b3d91; border-bottom:2px solid #0b3d91; padding-bottom:3px; margin-top:22px }}
      h3 {{ margin:16px 0 2px; font-size:13pt }} h4 {{ margin:10px 0 3px; color:#0b3d91; font-size:10.5pt }}
      .topic {{ color:#666; font-style:italic; margin-bottom:6px }}
      .question {{ background:#eef3fb; border-left:4px solid #0b3d91; padding:6px 10px }}
      .b {{ font-size:8.5pt; padding:1px 7px; border-radius:9px; color:#fff; text-transform:uppercase; vertical-align:middle }}
      .easy{{background:#2e7d32}} .moderate{{background:#1565c0}} .difficult{{background:#ef6c00}} .tricky{{background:#c62828}} .t{{background:#555}}
      .highlight pre {{ font-family:'DejaVu Sans Mono', monospace; font-size:8.3pt; background:#f7f7f9; border:1px solid #ddd; padding:8px; white-space:pre-wrap; word-break:break-word; border-radius:4px }}
      .q {{ border-bottom:1px dashed #bbb; padding-bottom:10px }}
      table.idx {{ border-collapse:collapse; width:100%; font-size:9.5pt }} .idx td,.idx th {{ border:1px solid #ccc; padding:3px 6px; text-align:left }}
      ul.src {{ font-size:8.5pt; word-break:break-all }} a {{ color:#0b3d91 }}
      {fmt.get_style_defs('.highlight')}</style></head><body>
      <h1>{e(s['title'])}</h1><div class="sub">{e(s['label'])} &middot; {len(qs)} questions &middot; {s['minutes']} minutes</div>
      {summary}{''.join(body)}</body></html>"""
    with tempfile.NamedTemporaryFile("w", suffix=".html", delete=False, encoding="utf-8") as f:
        f.write(doc); tmp = f.name
    subprocess.run(["google-chrome", "--headless=new", "--no-sandbox", "--disable-gpu", "--no-pdf-header-footer",
                    f"--print-to-pdf={pdf_path}", "file://" + tmp], check=True,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=180)
    os.unlink(tmp)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-pdf", action="store_true"); ap.add_argument("--pdf-all", action="store_true")
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    errors, topics, combined, sets = [], [], [], []
    seen_q = {}
    for path in sources():
        meta, days = parse_file(path)
        tid = meta.get("id") or path.stem if path.is_file() else meta.get("id") or path.name
        is_comb = tid == "combined"
        entry = {"id": tid, "name": meta.get("name", tid), "icon": meta.get("icon", "📘"), "blurb": meta.get("blurb", ""),
                 "order": int(meta.get("order", 99)), "minutes": 60 if is_comb else 15, "days": []}
        for d in sorted(days, key=lambda d: d["day"]):
            set_id = f"{tid}-{d['day']:02d}"
            qs = [build_question(q, set_id, i + 1, tid, errors) for i, q in enumerate(d["questions"])]
            for q in qs:
                sig = re.sub(r"\W+", " ", q["question"].lower())[:140]
                if sig in seen_q: errors.append(f"{q['key']}: duplicate of {seen_q[sig]}")
                seen_q[sig] = q["key"]
            if is_comb and not 10 <= len(qs) <= 16: errors.append(f"{set_id}: combined set has {len(qs)} questions")
            if not is_comb and not 3 <= len(qs) <= 6: errors.append(f"{set_id}: 15-min set has {len(qs)} questions")
            label = f"Combined 1-hour interview #{d['day']}" if is_comb else f"{entry['name']} · Day {d['day']}"
            title = (f"Combined 1-hour interview #{d['day']}" if is_comb else f"{entry['name']} - Day {d['day']}") + (f": {d['title']}" if d["title"] else "")
            s = {"set_id": set_id, "kind": "combined" if is_comb else "topic", "topic": tid, "topic_name": entry["name"],
                 "day": d["day"], "title": title, "label": label, "minutes": entry["minutes"],
                 **summarize(qs), "pdf": f"pdf/sets/{set_id}.pdf", "data": f"data/sets/{set_id}.json", "questions": qs}
            if is_comb: s["sections"] = sorted({q["section"] for q in qs})
            sets.append(s)
            entry["days"].append({k: v for k, v in s.items() if k != "questions"})
        (combined if is_comb else topics).append(entry)
    topics.sort(key=lambda t: t["order"])
    if errors:
        print("\n".join("ERROR " + x for x in errors)); sys.exit(1)
    nq = sum(s["question_count"] for s in sets)
    print(f"{len(topics)} topics, {len(sets)} sets, {nq} questions, "
          f"{sum(1 for s in sets for q in s['questions'] if q['runnable'])} runnable on Judge0")
    if a.check: return
    (ROOT / "data" / "sets").mkdir(parents=True, exist_ok=True); (ROOT / "pdf" / "sets").mkdir(parents=True, exist_ok=True)
    for s in sets:
        p = ROOT / s["data"]; txt = json.dumps(s, indent=1, ensure_ascii=False)
        changed = not p.exists() or p.read_text(encoding="utf-8") != txt
        p.write_text(txt, encoding="utf-8")
        pdf = ROOT / s["pdf"]
        if not a.no_pdf and (a.pdf_all or changed or not pdf.exists()):
            render_pdf(s, str(pdf)); print("pdf", s["pdf"])
    catalog = {
        "version": 2, "start_date": START_DATE, "timezone": "Asia/Calcutta",
        "rules": {"topic_minutes": 15, "combined_minutes": 60, "combined_every_days": 2,
                  "note": "Day index = days since start_date (IST) modulo the number of sets, so every topic always has a set for today. "
                          "Combined interviews run on even day offsets (start_date, +2, +4 ...)."},
        "topics": topics, "combined": combined[0] if combined else None,
        "total_questions": nq, "updated": datetime.datetime.now().astimezone().isoformat(timespec="seconds"),
    }
    (ROOT / "data" / "catalog.json").write_text(json.dumps(catalog, indent=1, ensure_ascii=False), encoding="utf-8")
    print("wrote data/catalog.json")


if __name__ == "__main__":
    main()
