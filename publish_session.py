#!/usr/bin/env python3
"""
publish_session.py - publish one session folder from /home/box/interview-prep into the
PUBLIC question-bank app (GitHub Pages).

  python3 publish_session.py /home/box/interview-prep/session-02 [--date YYYY-MM-DD] [--no-push]

What it does
  1. Reads <session>/questions.json (+ optional meta.json {"date": "...", "title": "..."}).
  2. Writes data/session-NN.json (question bank only) and updates data/sessions.json.
  3. Generates starter code for coding questions (model solution with method bodies stubbed out).
  4. Renders pdf/session-NN.pdf (questions, interview answers, explanations, commented
     solutions, summary) with headless Chrome.
  5. git add / commit / push to origin main (unless --no-push).

PRIVACY: this repo is public. The script NEVER copies answers.md / results.json or any
candidate answers, scores, ratings or analyses. Personal data belongs in the per-user
Supabase backend (see schema.sql), never in this repo.
"""
import argparse, datetime, html, json, os, re, subprocess, sys, tempfile, pathlib

ROOT = pathlib.Path(__file__).resolve().parent
TIERS = ["easy", "moderate", "difficult", "tricky"]
TYPES = ["coding", "theory", "scenario"]
# Only these keys are ever published (whitelist => personal fields can never leak).
Q_KEYS = ["id", "type", "topic", "question", "interview_answer", "explanation",
          "solution_code", "complexity", "test_harness", "sources", "files", "run"]


# ---------------------------------------------------------------- starter code
def strip_comments(src):
    """Remove // and /* */ comments but keep string/char literals intact."""
    out, i, n = [], 0, len(src)
    while i < n:
        c = src[i]
        if src.startswith("//", i):
            while i < n and src[i] != "\n": i += 1
        elif src.startswith("/*", i):
            j = src.find("*/", i + 2); i = n if j < 0 else j + 2
        elif c in "\"'":
            if src.startswith('"""', i):
                j = src.find('"""', i + 3); j = n if j < 0 else j + 3
                out.append(src[i:j]); i = j; continue
            j = i + 1
            while j < n and src[j] != c:
                j += 2 if src[j] == "\\" else 1
            out.append(src[i:j + 1]); i = j + 1
        else:
            out.append(c); i += 1
    return re.sub(r"\n\s*\n+", "\n\n", "".join(out))


def make_starter(solution):
    """Model solution -> skeleton: every method/constructor body at class depth 1 becomes a TODO."""
    src = strip_comments(solution)
    out, depth, i, n = [], 0, 0, len(src)
    header_start = 0          # index in `out` text where the current declaration header began
    buf = ""
    while i < n:
        c = src[i]
        if c in "\"'":      # copy literals verbatim
            j = i + 1
            while j < n and src[j] != c:
                j += 2 if src[j] == "\\" else 1
            buf += src[i:j + 1]; i = j + 1; continue
        if c == "{":
            header = buf[header_start:]
            is_type = re.search(r"\b(class|interface|enum|record)\b", header)
            is_method = depth == 1 and "(" in header and "=" not in header and not is_type \
                and not re.search(r"\b(new|->)\b", header)
            if is_method:
                # skip the body (brace matching, literal aware)
                d, j = 1, i + 1
                while j < n and d:
                    if src[j] in "\"'":
                        q = src[j]; j += 1
                        while j < n and src[j] != q:
                            j += 2 if src[j] == "\\" else 1
                    elif src[j] == "{": d += 1
                    elif src[j] == "}": d -= 1
                    j += 1
                ind = "    " * (depth + 1)
                ret_void = re.search(r"\bvoid\b", header.split("(")[0]) is not None
                ctor = not re.search(r"\b[\w<>\[\],? ]+\s+\w+\s*\($", header.split("(")[0] + "(") \
                    or len(header.split("(")[0].split()) <= 2 and not ret_void
                body = "{\n" + ind + "// TODO: your implementation\n"
                if not ret_void:
                    body += ind + 'throw new UnsupportedOperationException("TODO");\n'
                body += "    " * depth + "}"
                buf += body; i = j; header_start = len(buf); continue
            depth += 1; buf += c; i += 1; header_start = len(buf); continue
        if c == "}":
            depth -= 1; buf += c; i += 1; header_start = len(buf); continue
        if c == ";":
            buf += c; i += 1; header_start = len(buf); continue
        buf += c; i += 1
    return ("// Starter skeleton - implement the TODOs, keep the class name and signatures.\n"
            "// Click 'Run tests' to compile and run against the hidden harness.\n" + buf.strip() + "\n")


# ---------------------------------------------------------------- helpers
def topic_tags(topic):
    """Coarse filter category = first segment of the topic (before ',' ';' or ':'), parentheses removed."""
    t = re.sub(r"\([^)]*\)", "", topic or "").strip()
    first = re.split(r"[,:;]", t)[0].strip(" .-")
    return [first[0].upper() + first[1:]] if first else ["General"]


def main_classes(run):
    return re.findall(r"java\s+(?:-\S+\s+)*([A-Z]\w*)", run or "")


def jvm_args(run):
    m = re.search(r"java\s+((?:-\S+\s+)+)[A-Z]", run or "")
    return m.group(1).split() if m else []


def build_session(folder, date_override=None):
    folder = pathlib.Path(folder)
    m = re.search(r"session-(\d+)", folder.name)
    if not m: sys.exit("folder must be named session-NN")
    num = m.group(1).zfill(2)
    qs = json.loads((folder / "questions.json").read_text())
    meta = {}
    if (folder / "meta.json").exists():
        meta = json.loads((folder / "meta.json").read_text())
    date = date_override or meta.get("date") or datetime.date.fromtimestamp(
        (folder / "questions.json").stat().st_mtime).isoformat()
    out_qs = []
    for q in qs:
        o = {k: q.get(k) for k in Q_KEYS}
        o["tier"] = (q.get("difficulty_tier") or q.get("difficulty") or "moderate").lower()
        o["key"] = f"{num}-{q['id']}"            # globally unique question key across sessions
        o["topic_tags"] = [q["topic_category"]] if q.get("topic_category") else topic_tags(q.get("topic"))
        o["main_classes"] = main_classes(q.get("run"))
        o["jvm_args"] = jvm_args(q.get("run"))
        o["starter_code"] = make_starter(q["solution_code"]) if q.get("type") == "coding" and q.get("test_harness") else None
        out_qs.append(o)
    count = lambda field, vals: {v: sum(1 for q in out_qs if q[field] == v) for v in vals}
    session = {
        "id": num, "number": int(num), "date": date,
        "title": meta.get("title") or f"Session {int(num)} - Java for QA Automation (10+ yrs)",
        "question_count": len(out_qs), "tiers": count("tier", TIERS), "types": count("type", TYPES),
        "topics": sorted({t for q in out_qs for t in q["topic_tags"]}),
        "pdf": f"pdf/session-{num}.pdf", "data": f"data/session-{num}.json",
    }
    return session, out_qs


# ---------------------------------------------------------------- PDF
def render_pdf(session, qs, pdf_path):
    from pygments import highlight
    from pygments.lexers import JavaLexer
    from pygments.formatters import HtmlFormatter
    fmt = HtmlFormatter(style="friendly", noclasses=False)
    e = lambda s: html.escape(s or "")
    para = lambda s: "".join(f"<p>{e(p)}</p>" for p in re.split(r"\n\s*\n", s or "") if p.strip())
    by_tier = {t: [q for q in qs if q["tier"] == t] for t in TIERS}
    topics = ", ".join(session["topics"])
    rows = "".join(f"<tr><td>Q{q['id']}</td><td>{e(q['tier'].title())}</td><td>{e(q['type'].title())}</td><td>{e(q['topic'])}</td></tr>" for q in qs)
    summary = f"""
    <h2>Summary</h2>
    <p>This session has <b>{len(qs)} Java questions</b> pitched at a 10-year QA automation / SDET profile:
    {', '.join(f"{v} {k}" for k, v in session['tiers'].items() if v)} by difficulty and
    {', '.join(f"{v} {k}" for k, v in session['types'].items() if v)} by type.
    Topics covered: {e(topics)}.</p>
    <p>How to use it: answer each question aloud or in writing within about 5 minutes, then compare with the
    <i>interview answer</i>, which is the concise version to say in an interview. Read the <i>explanation</i> to
    understand the topic. For coding questions, write your own solution before you read the commented
    model solution. Your answers, scores and ratings are kept in your private account in the app,
    never in this public document.</p>
    <table class="idx"><tr><th>#</th><th>Tier</th><th>Type</th><th>Topic</th></tr>{rows}</table>"""
    body = []
    for t in TIERS:
        if not by_tier[t]: continue
        body.append(f'<h2 class="tier">{t.title()} questions</h2>')
        for q in by_tier[t]:
            src = "".join(f'<li><a href="{e(s)}">{e(s)}</a></li>' for s in (q.get("sources") or []))
            code = highlight(q["solution_code"] or "", JavaLexer(), fmt)
            harness = highlight(q["test_harness"], JavaLexer(), fmt) if q.get("test_harness") else ""
            body.append(f"""<section class="q">
              <h3>Q{q['id']}. <span class="b {q['tier']}">{q['tier']}</span> <span class="b t">{q['type']}</span></h3>
              <div class="topic">{e(q['topic'])}</div>
              <div class="question">{para(q['question'])}</div>
              <h4>Interview answer</h4>{para(q['interview_answer'])}
              <h4>Detailed explanation</h4>{para(q['explanation'])}
              <h4>{'Solution' if q['type']=='coding' else 'Runnable demo'} (with inline comments)</h4>{code}
              {f"<p><b>Complexity:</b> {e(q['complexity'])}</p>" if q.get('complexity') else ''}
              {f"<h4>Test harness</h4>{harness}" if harness else ''}
              {f"<h4>Sources</h4><ul class='src'>{src}</ul>" if src else ''}
            </section>""")
    doc = f"""<!doctype html><html><head><meta charset="utf-8"><title>{e(session['title'])}</title>
    <style>
      @page {{ size: A4; margin: 16mm 14mm; }}
      body {{ font-family: 'DejaVu Sans', Arial, sans-serif; font-size: 10.5pt; color:#1c2333; line-height:1.45 }}
      h1 {{ font-size: 20pt; margin:0 0 4px; color:#0b3d91 }} .sub {{ color:#555; margin-bottom:14px }}
      h2 {{ color:#0b3d91; border-bottom:2px solid #0b3d91; padding-bottom:3px; margin-top:22px }}
      h2.tier {{ page-break-before: always }}
      h3 {{ margin:16px 0 2px; font-size:13pt }} h4 {{ margin:10px 0 3px; color:#0b3d91; font-size:10.5pt }}
      .topic {{ color:#666; font-style:italic; margin-bottom:6px }}
      .question {{ background:#eef3fb; border-left:4px solid #0b3d91; padding:6px 10px }}
      .b {{ font-size:8.5pt; padding:1px 7px; border-radius:9px; color:#fff; text-transform:uppercase; vertical-align:middle }}
      .easy{{background:#2e7d32}} .moderate{{background:#1565c0}} .difficult{{background:#ef6c00}} .tricky{{background:#c62828}} .t{{background:#555}}
      .highlight pre {{ font-family:'DejaVu Sans Mono', monospace; font-size:8.3pt; background:#f7f7f9; border:1px solid #ddd;
                        padding:8px; white-space:pre-wrap; word-break:break-word; border-radius:4px }}
      .q {{ page-break-inside: auto; border-bottom:1px dashed #bbb; padding-bottom:10px }}
      table.idx {{ border-collapse:collapse; width:100%; font-size:9.5pt }} .idx td,.idx th {{ border:1px solid #ccc; padding:3px 6px; text-align:left }}
      ul.src {{ font-size:8.5pt; word-break:break-all }} a {{ color:#0b3d91 }}
      {fmt.get_style_defs('.highlight')}
    </style></head><body>
    <h1>{e(session['title'])}</h1>
    <div class="sub">Java-only mock interview question bank &middot; {e(session['date'])} &middot; {len(qs)} questions</div>
    {summary}{''.join(body)}</body></html>"""
    with tempfile.NamedTemporaryFile("w", suffix=".html", delete=False, encoding="utf-8") as f:
        f.write(doc); tmp = f.name
    chrome = next((c for c in ["google-chrome", "chromium", "chromium-browser"] if subprocess.call(["which", c], stdout=subprocess.DEVNULL) == 0), None)
    if not chrome: sys.exit("headless Chrome not found")
    subprocess.run([chrome, "--headless=new", "--no-sandbox", "--disable-gpu", "--no-pdf-header-footer",
                    f"--print-to-pdf={pdf_path}", "file://" + tmp], check=True,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=180)
    os.unlink(tmp)


# ---------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("folder"); ap.add_argument("--date"); ap.add_argument("--no-push", action="store_true")
    ap.add_argument("--no-pdf", action="store_true")
    a = ap.parse_args()
    session, qs = build_session(a.folder, a.date)
    (ROOT / "data").mkdir(exist_ok=True); (ROOT / "pdf").mkdir(exist_ok=True)
    (ROOT / session["data"]).write_text(json.dumps({**session, "questions": qs}, indent=1, ensure_ascii=False))
    idx_path = ROOT / "data" / "sessions.json"
    idx = json.loads(idx_path.read_text()) if idx_path.exists() else {"sessions": []}
    idx["sessions"] = sorted([s for s in idx["sessions"] if s["id"] != session["id"]] + [session], key=lambda s: s["number"])
    idx["updated"] = datetime.datetime.now().astimezone().isoformat(timespec="seconds")
    idx["total_questions"] = sum(s["question_count"] for s in idx["sessions"])
    idx_path.write_text(json.dumps(idx, indent=1, ensure_ascii=False))
    if not a.no_pdf:
        render_pdf(session, qs, str(ROOT / session["pdf"]))
    print(f"session {session['id']}: {len(qs)} questions -> {session['data']}, {session['pdf']}")
    if not a.no_push:
        g = lambda *c: subprocess.run(["git", "-C", str(ROOT), *c], check=True)
        g("add", "-A", "data", "pdf")
        if subprocess.run(["git", "-C", str(ROOT), "diff", "--cached", "--quiet"]).returncode:
            g("commit", "-q", "-m", f"Publish question bank session {session['id']} ({session['date']})")
            g("push", "-q", "origin", "main")
            print("pushed")
        else:
            print("nothing changed")


if __name__ == "__main__":
    main()
