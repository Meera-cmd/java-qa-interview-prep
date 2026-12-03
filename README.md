# QA Lead Interview Prep (Java + automation topics)

Mock interviews for a **7-10 year Lead Automation Tester**: daily 15-minute sets for 14 topics, a 1-hour combined
interview every alternate day, interviews generated from your resume, and Gemini AI evaluation. The original
12-question Java session still arrives every morning at 7:00 AM IST.

**Live app:** https://meera-cmd.github.io/java-qa-interview-prep/

## Features
- **Topics (14):** Core Java, Selenium with Java (coding, scenario, tricky and theory questions, plus HTML-snippet
  locator questions), Automation Frameworks & Design Patterns, TestNG, BDD & Cucumber, Manual Testing, Lead-level
  Scenarios, AI in Automation Testing, Jenkins & CI/CD, Git, Jira & Test Management, Docker & Kubernetes, Web Automation
  Scenarios, API Testing (Postman & RestAssured).
- **Daily 15-minute sets:** each topic has a set for every day, with 4-5 questions mixing easy, moderate, difficult and
  tricky tiers. Every question has an interview answer and a detailed explanation; coding questions also have an
  efficient, commented solution. The day rotates automatically in IST: day index = days since `start_date`, modulo the
  number of days in the topic.
- **Combined 1-hour interview:** 12 questions across all topics with a 60-minute timer. It's scheduled every
  alternate day, starting 3 Dec 2026 (3, 5, 7 Dec ...). The Combined page shows the next two weeks, and any combined
  set can be taken as practice on any day.
- **Resume interview:** upload a PDF, DOCX or TXT resume. The text is extracted in the browser (pdf.js or mammoth,
  loaded from cdnjs), and the app detects skills and years of experience and pre-selects focus topics.
  - *Generate with Gemini AI* sends the text once to the `generate-interview` Edge Function, which returns a tailored
    interview (JSON output, at most 5 per user per day). The resume text is **not stored**; only the detected skills,
    years and focus topics are saved with the interview, in your own RLS-protected row.
  - *Build from question bank* creates an interview from the bank for the same topics, so it works even without a
    Gemini key.
- **Evaluate with AI** works on every interview type, per question or for the whole interview. Gemini scores each
  answer with feedback, gives an overall rating out of 5, a selection probability and topics to improve (the
  `evaluate-interview` Edge Function, 20 per user per day).
- **Locator tester:** for HTML-based Selenium questions you type an XPath or CSS selector, and the app evaluates it
  against the snippet and tells you whether it selects exactly the target element(s).
- **In-browser Java 17 runner** on the public [Judge0 CE](https://ce.judge0.com) (language 91). *Run tests* compiles
  your code with the question's test harness. Selenium, RestAssured and similar code is display-only, because Judge0
  has no browsers or extra libraries.
- **History:** every interview, filterable by topic, interview type and status, with a rating trend chart.
- **PDFs:** every set has a pre-rendered PDF (`pdf/sets/<set-id>.pdf`) and every Java session has one
  (`pdf/session-NN.pdf`). Resume interviews get a generated questions PDF, and every finished interview has a
  downloadable report PDF.
- Mobile friendly (the Android app is a WebView of the live site, so it picks up changes without a rebuild).

## What is in this public repo
Only the shared question bank (`content/`, `data/`, `pdf/`), the static app, SQL migrations and Edge Function source.
**No personal answers, scores, ratings or resumes are ever committed.** Those live in Supabase behind row-level
security. The only key in the repo is the public *publishable* key in `js/config.js`. The Gemini key is an Edge
Function secret.

## Layout
```
index.html  css/  js/config.js (public Supabase URL + publishable key)  js/data.js (data layer)
js/runner.js (Judge0 runner)  js/app.js (UI, hash routes: #/ #/topics #/topic/:id #/set/:id #/combined #/resume #/history ...)
content/parts/<topic>/*.md       human-written question bank (source of truth for topics + combined sets)
data/catalog.json                topics, days, schedule rules (generated)
data/sets/<set-id>.json          one 15-minute or 1-hour set (generated)
pdf/sets/<set-id>.pdf            set PDFs (generated, headless Chrome)
data/sessions.json  data/session-NN.json  pdf/session-NN.pdf    daily Java sessions (publish_session.py)
tools/build_bank.py              compile content/ -> data/ + pdf/
tools/generate_day.py            scaffold a new day for a topic (or a new combined set)
tools/verify_java.js             compile + run every runnable Java question locally (JDK 17)
schema.sql  supabase/migrations_*.sql  supabase/functions/{evaluate-interview,generate-interview}/index.ts
```

## Adding new days
```
python3 tools/generate_day.py --list                                  # day counts and today's day per topic
python3 tools/generate_day.py --topic selenium --title "Shadow DOM and waits"   # writes content/parts/selenium/NN.md
#   ...fill in every TODO (question, interview answer, explanation, solution, sources)...
python3 tools/build_bank.py                                           # rebuild JSON + the new PDF (refuses TODOs)
node tools/verify_java.js selenium-08                                 # check any runnable Java on JDK 17
git add -A && git commit -m "selenium: day 8" && git push             # GitHub Pages redeploys in ~1 minute
```
For a combined set use `--topic combined` (12 stubs, each with a `SECTION:`). The content format is documented at the
top of `tools/build_bank.py`. Topic sets need 3-6 questions and combined sets need 10-16; duplicate questions are rejected.

## Publishing a daily Java session
```
python3 publish_session.py /home/box/interview-prep/session-02 --date 2026-12-04
```
It converts `questions.json` into `data/session-02.json`, updates `data/sessions.json`, renders `pdf/session-02.pdf`,
then commits and pushes.

## Supabase
- Tables: `attempts`, `answers`, `ai_evaluations`, `ai_generations` (all RLS, owner-only). Migrations:
  `schema.sql`, `supabase/migrations_ai_evaluations.sql`, `supabase/migrations_v2_topics.sql` (adds `interview_type`,
  `topic`, `set_id`, `questions`, `time_limit_minutes` and `resume_profile` to `attempts`, plus the `ai_generations`
  usage log).
- Edge Functions (both `verify_jwt = true`): `evaluate-interview` (Gemini scoring, 20/day/user) and `generate-interview`
  (resume to interview, 5/day/user). Without the `GEMINI_API_KEY` secret both return `503 {"error":"not_configured"}`
  and the app shows a clear message. The resume flow then offers *Build from question bank*.
- Turn on Gemini: Supabase dashboard → Edge Functions → Secrets → add `GEMINI_API_KEY` (optional: `GEMINI_MODEL`).
