# Java QA Interview Prep

Daily 1-hour **Java-only** mock interviews for an experienced (10+ years) QA automation / SDET profile.
Each session has 12 questions: easy, moderate, difficult and tricky tiers, and coding, theory and scenario types.

**Live app:** https://meera-cmd.github.io/java-qa-interview-prep/

## Features
- Sign in with email and password (Supabase Auth). Each user sees only their own attempts (Postgres RLS).
- Dashboard: your interviews, ratings out of 5, selection probability, a trend chart and topics to improve.
- Question bank: sessions grouped by tier and type, with filters by topic, tier and type. Toggles show the
  interview answer, the detailed explanation and the commented, syntax-highlighted solution with its complexity and sources.
- Practice: a full session, a random 1-hour mix or your own pick, with a 60-minute timer. Typed answers, code,
  test runs and confident/partial/missed marks are autosaved to your account. Finishing gives a tier-weighted
  self-assessment report, which you can download as a PDF.
- In-browser Java 17 runner using the public [Judge0 CE](https://ce.judge0.com) instance (no API key). Run tests
  compiles your code together with the question's test harness.
- Per-session question-bank PDFs in `pdf/`.

## What is in this public repo
Only the shared question bank (`data/`, `pdf/`) and the static app. **No personal answers, scores or ratings are ever
committed.** Those live in Supabase behind row-level security (`schema.sql`).

## Layout
```
index.html  css/  js/config.js (public Supabase URL + publishable key)  js/data.js (data layer)
js/runner.js (Judge0 runner)  js/app.js (UI)
data/sessions.json  data/session-NN.json  pdf/session-NN.pdf
publish_session.py  schema.sql
```

## Publishing a new session
```
python3 publish_session.py /home/box/interview-prep/session-02 --date 2026-12-04
```
It converts `questions.json` into `data/session-02.json`, updates `data/sessions.json`, renders `pdf/session-02.pdf`
with headless Chrome, then commits and pushes. GitHub Pages redeploys in about a minute.
