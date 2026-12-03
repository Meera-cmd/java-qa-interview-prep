/* QA Lead Interview Prep (Java + 13 automation topics) - single-page app (vanilla JS, hash routing, no build step). */
(function () {
  'use strict';
  const TIERS = ['easy', 'moderate', 'difficult', 'tricky'];
  const TYPES = ['coding', 'theory', 'scenario', 'locator'];
  const TIER_WEIGHT = { easy: 1, moderate: 1.5, difficult: 2, tricky: 2 };
  const MARKS = { confident: '✅ Confident', partial: '🟡 Partial', missed: '❌ Missed' };
  const app = document.getElementById('app');
  const S = { user: null, index: null, sessions: {}, sets: {}, catalog: null, attempts: null, ai: null };
  const ITYPE = { java_session: 'Java session', topic_15: '15-min topic', combined_60: '1-hour combined', resume: 'Resume interview', custom: 'Custom', random: 'Random mix', imported: 'Imported' };

  // ------------------------------------------------------------------ utils
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const paras = (s) => String(s || '').split(/\n\s*\n/).filter(p => p.trim()).map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
  const inline = (t) => esc(t).replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
  const textBlock = (t) => String(t || '').split(/\n\s*\n/).filter(p => p.trim()).map(p => {
    const lines = p.split('\n');
    if (lines.every(l => /^\s*([-*]|\d+\.)\s+/.test(l) || /^\s{2,}\S/.test(l))) {
      const ordered = /^\s*\d+\./.test(lines[0]);
      const items = []; lines.forEach(l => { if (/^\s*([-*]|\d+\.)\s+/.test(l)) items.push(l.replace(/^\s*([-*]|\d+\.)\s+/, '')); else items[items.length - 1] += ' ' + l.trim(); });
      return `<${ordered ? 'ol' : 'ul'}>${items.map(i => `<li>${inline(i)}</li>`).join('')}</${ordered ? 'ol' : 'ul'}>`;
    }
    return `<p>${inline(p).replace(/\n/g, '<br>')}</p>`;
  }).join('');
  // Markdown-lite: ```fenced code``` blocks, bullet lists, `inline code`, **bold**.
  const rich = (s) => String(s || '').split(/```(\w*)\n([\s\S]*?)```/).map((part, i, arr) => {
    if (i % 3 === 0) return textBlock(part);
    if (i % 3 === 1) return '';
    const lang = arr[i - 1] || 'plaintext';
    return `<pre class="code"><code class="language-${esc(lang)}">${esc(part.replace(/\n$/, ''))}</code></pre>`;
  }).join('');
  const LANG_ALIAS = { gherkin: 'gherkin', groovy: 'groovy', dockerfile: 'dockerfile', javascript: 'javascript', yaml: 'yaml', xml: 'xml', html: 'xml', json: 'json', bash: 'bash', sql: 'sql' };
  const langOf = (q) => LANG_ALIAS[q.code_lang] || 'java';
  const fmtDate = (d) => d ? new Date(d.length <= 10 ? d + 'T00:00:00' : d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const fmtDateTime = (d) => d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + ' IST' : '';
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  const badge = (cls, txt) => `<span class="badge ${esc(cls)}">${esc(txt)}</span>`;
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  function toast(msg, kind = 'ok') {
    const t = el(`<div class="toast ${kind}">${esc(msg)}</div>`); document.body.appendChild(t);
    setTimeout(() => t.remove(), 3500);
  }
  function highlightAll(root) { if (window.hljs) root.querySelectorAll('pre code[class*="language-"]:not(.hljs)').forEach(b => { try { hljs.highlightElement(b); } catch (_) {} }); }

  // ------------------------------------------------------------------ question bank (public static JSON)
  async function loadIndex() {
    if (!S.index) S.index = await (await fetch('data/sessions.json', { cache: 'no-cache' })).json();
    return S.index;
  }
  async function loadSession(id) {
    if (!S.sessions[id]) S.sessions[id] = await (await fetch(`data/session-${id}.json`, { cache: 'no-cache' })).json();
    return S.sessions[id];
  }
  async function allQuestions() {
    const idx = await loadIndex();
    const ss = await Promise.all(idx.sessions.map(s => loadSession(s.id)));
    return ss.flatMap(s => s.questions.map(q => ({ ...q, session_id: s.id })));
  }
  async function loadCatalog() {
    if (!S.catalog) S.catalog = await (await fetch('data/catalog.json', { cache: 'no-cache' })).json();
    return S.catalog;
  }
  async function loadSet(id) {
    if (!S.sets[id]) S.sets[id] = await (await fetch(`data/sets/${id}.json`, { cache: 'no-cache' })).json();
    return S.sets[id];
  }
  // Resolve question keys: "setid:n" -> data/sets/<setid>.json, "resume:n" -> questions stored on the attempt,
  // legacy "NN-n" -> data/session-NN.json.
  async function questionsByKeys(keys, attempt) {
    const embedded = new Map(((attempt && attempt.questions) || []).map(q => [q.key, q]));
    const setIds = [...new Set(keys.filter(k => k.includes(':') && !embedded.has(k)).map(k => k.split(':')[0]))];
    const sets = await Promise.all(setIds.map(id => loadSet(id).catch(() => ({ questions: [] }))));
    const m = new Map(); sets.forEach(st => st.questions.forEach(q => m.set(q.key, { ...q, set_id: st.set_id, set_label: st.label })));
    if (keys.some(k => !k.includes(':'))) (await allQuestions()).forEach(q => m.set(q.key, q));
    embedded.forEach((q, k) => m.set(k, q));
    return keys.map(k => m.get(k)).filter(Boolean);
  }
  // ---- daily schedule (Asia/Calcutta)
  const istDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const dayOffset = (cat, dateStr = istDate()) => Math.round((Date.parse(dateStr + 'T00:00:00Z') - Date.parse(cat.start_date + 'T00:00:00Z')) / 86400000);
  const mod = (a, n) => ((a % n) + n) % n;
  const todaysSet = (cat, topic, off = dayOffset(cat)) => topic.days[mod(off, topic.days.length)];
  const isCombinedDay = (cat, off = dayOffset(cat)) => mod(off, cat.rules.combined_every_days || 2) === 0;
  const combinedFor = (cat, off = dayOffset(cat)) => cat.combined.days[mod(Math.floor(off / (cat.rules.combined_every_days || 2)), cat.combined.days.length)];
  const plusDays = (dateStr, n) => new Date(Date.parse(dateStr + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
  const sectionName = (cat, id) => ((cat && cat.topics.find(t => t.id === id)) || {}).name || id;
  async function myAi(force) {
    if (!S.ai || force) { try { S.ai = await Data.listAiEvaluations(); } catch (e) { console.warn('ai evaluations unavailable', e); S.ai = []; } }
    return S.ai;
  }
  // Effective rating of an attempt: latest AI evaluation (whole attempt) if any, else self-assessment.
  function effective(a, ai) {
    const ev = (ai || []).find(x => x.attempt_id === a.id && x.scope === 'attempt');
    if (ev) return { rating: ev.overall_rating, prob: ev.selection_probability, source: 'ai' };
    return { rating: a.overall_rating, prob: a.selection_probability, source: 'self' };
  }
  const srcLabel = (src) => src === 'ai' ? 'AI evaluation (Gemini)' : 'Self-assessment';
  const stars = (r) => r == null ? '' : '★★★★★'.slice(0, Math.round(r)) + '☆☆☆☆☆'.slice(0, 5 - Math.round(r));

  // ---- AI evaluation rendering
  function aiPanelHtml(ev) {
    const weak = (ev.weak_topics || []).map(w => `<li><b>${esc(w.topic)}</b>${w.study ? `: ${esc(w.study)}` : ''}</li>`).join('');
    const per = (ev.result && ev.result.questions) || [];
    return `<div class="ai-panel"><div class="ai-head">${badge('ai', 'AI evaluation (Gemini)')}<span class="muted small">${esc(ev.model)} · ${esc(fmtDateTime(ev.created_at))}</span></div>
      <div class="report-grid">
        <div class="bigstat"><div class="v">${(+ev.overall_rating).toFixed(1)}<small>/5</small></div><div class="stars">${stars(ev.overall_rating)}</div><div class="k">AI overall rating</div></div>
        <div class="bigstat"><div class="v">${ev.selection_probability}<small>%</small></div><div class="k">Selection probability</div></div>
        <div class="bigstat"><div class="v">${per.length ? (per.reduce((s, x) => s + (+x.score || 0), 0) / per.length).toFixed(1) : '-'}<small>/10</small></div><div class="k">Avg question score</div></div>
      </div>
      <h4>Summary</h4>${paras(ev.summary)}
      <div class="two"><div><h4>Weak topics to improve</h4>${weak ? `<ul class="study">${weak}</ul>` : '<span class="muted">None 🎉</span>'}</div>
      <div><h4>Strong topics</h4><div class="chips">${(ev.strong_topics || []).map(t => `<span class="chip ok">${esc(t)}</span>`).join('') || '<span class="muted">-</span>'}</div></div></div></div>`;
  }
  function aiQuestionHtml(x) {
    const sc = +x.score;
    return `<div class="ai-q"><div class="ai-head">${badge('ai', 'AI evaluation (Gemini)')}<b class="aiscore ${sc >= 7 ? 'hi' : sc >= 4 ? 'mid' : 'lo'}">${sc.toFixed(1)}/10</b></div>
      <p><b>👍 Good:</b> ${esc(x.what_was_good)}</p><p><b>⚠ Missing or incorrect:</b> ${esc(x.what_was_missing_or_incorrect)}</p><p><b>⭐ An ideal answer adds:</b> ${esc(x.ideal_answer_adds)}</p></div>`;
  }
  function latestQuestionEval(ai, attemptId, key) {
    const qe = (ai || []).find(e => e.attempt_id === attemptId && e.scope === 'question' && e.question_key === key);
    const ae = (ai || []).find(e => e.attempt_id === attemptId && e.scope === 'attempt' && ((e.result || {}).questions || []).some(x => x.question_key === key));
    const pick = [qe, ae].filter(Boolean).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    return pick ? ((pick.result || {}).questions || []).find(x => x.question_key === key) : null;
  }
  async function runEvaluate(btn, attemptId, questionKey, onDone, beforeRun) {
    const old = btn.textContent; btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Evaluating with Gemini…';
    const note = btn.parentElement.querySelector('.ai-note') || btn.parentElement.appendChild(el('<span class="ai-note small"></span>'));
    note.className = 'ai-note small muted'; note.textContent = 'This can take 10–30 seconds.';
    try {
      if (beforeRun) await beforeRun();
      const r = await Data.evaluate(attemptId, questionKey);
      S.ai = null; note.textContent = r.remaining_today != null ? `${r.remaining_today} AI evaluations left today` : '';
      btn.textContent = old; await onDone(r.evaluation);
    } catch (e) {
      note.className = 'ai-note small bad-text';
      note.textContent = (e.code === 'not_configured' || /not configured/i.test(e.message)) ? '⚙ ' + e.message : '⚠ ' + (e.message || 'AI evaluation failed');
    } finally { btn.disabled = false; btn.textContent = old; }
  }

  async function myAttempts(force) { if (!S.attempts || force) S.attempts = await Data.listAttempts(); return S.attempts; }

  // ------------------------------------------------------------------ analysis (self-assessment)
  function analyse(questions, answers) {
    let got = 0, max = 0; const weak = new Set(), strong = new Set(); const per = [];
    for (const q of questions) {
      const a = answers[q.key] || {}; const w = TIER_WEIGHT[q.tier] || 1;
      let s = a.self_mark === 'confident' ? 1 : a.self_mark === 'partial' ? 0.5 : 0;
      if (q.type === 'coding') {
        if (a.run_status === 'passed') s = Math.max(s, 0.75);
        else if (a.self_mark === 'confident') s = 0.75;     // confident but tests not passing
      }
      got += s * w; max += w;
      const topic = (q.topic_tags || [q.topic])[0];
      (s >= 0.75 ? strong : weak).add(topic);
      per.push({ key: q.key, score: +(s * 5).toFixed(1) });
    }
    const rating = max ? Math.round((got / max) * 50) / 10 : 0;
    const prob = Math.max(3, Math.min(97, Math.round(100 / (1 + Math.exp(-2.2 * (rating - 3.2))))));
    for (const t of strong) if (weak.has(t)) strong.delete(t);
    const answered = questions.filter(q => (answers[q.key] || {}).self_mark).length;
    const tierLine = TIERS.map(t => {
      const qs = questions.filter(q => q.tier === t); if (!qs.length) return null;
      const ok = qs.filter(q => (answers[q.key] || {}).self_mark === 'confident').length;
      return `${t} ${ok}/${qs.length}`;
    }).filter(Boolean).join(', ');
    const verdict = rating >= 4.2 ? 'Strong: interview-ready for senior SDET / automation lead roles.'
      : rating >= 3.4 ? 'Good: likely to clear most rounds; polish the weak topics below.'
      : rating >= 2.5 ? 'Borderline: core Java gaps would show in a senior interview.'
      : 'Needs work: revise fundamentals before taking interviews.';
    const summary = `Self-assessed ${rating.toFixed(1)}/5 on ${questions.length} questions (${answered} marked). Confident by tier: ${tierLine}. ${verdict}` +
      (weak.size ? ` Focus next on: ${[...weak].join(', ')}.` : '');
    return { overall_rating: rating, selection_probability: prob, weak_topics: [...weak], strong_topics: [...strong], summary, analysis: { per_question: per, method: 'self-assessment v1 (tier-weighted)' } };
  }

  // ------------------------------------------------------------------ code runner panel
  function runnerPanel(q, { initialCode, onCode, onRun } = {}) {
    const coding = q.type === 'coding' && q.test_harness;
    const wrap = el(`<div class="runner">
      <div class="runner-head"><b>${coding ? '💻 Code editor: Java 17' : '▶ Run the demo'}</b>
        <span class="muted small">${coding ? 'Write the class and run it against the test harness.' : 'Runs the commented demo code that backs the answer.'}</span></div>
      <textarea class="code-input" spellcheck="false"></textarea>
      <div class="runner-actions">
        ${coding ? `<button class="btn primary" data-act="tests">▶ Run tests</button>
                    <button class="btn" data-act="run-model">Run model solution</button>
                    <button class="btn ghost" data-act="starter">Reset to starter</button>
                    <button class="btn ghost" data-act="model">Load model solution</button>`
                 : `<button class="btn primary" data-act="run-demo">▶ Run</button>`}
        <span class="run-status muted small"></span>
      </div>
      <pre class="run-output" hidden></pre></div>`);
    const ta = wrap.querySelector('textarea');
    ta.value = initialCode ?? (coding ? (q.starter_code || '') : q.solution_code);
    let cm = null;
    const getCode = () => cm ? cm.getValue() : ta.value;
    const setCode = (v) => { cm ? cm.setValue(v) : (ta.value = v); onCode && onCode(v); };
    setTimeout(() => {
      if (window.CodeMirror && wrap.isConnected) {
        cm = CodeMirror.fromTextArea(ta, { mode: 'text/x-java', theme: 'material-darker', lineNumbers: true, indentUnit: 4,
          matchBrackets: true, autoCloseBrackets: true, viewportMargin: Infinity, lineWrapping: false,
          extraKeys: { Tab: (c) => c.replaceSelection('    ') } });
        cm.on('change', debounce(() => onCode && onCode(cm.getValue()), 700));
        wrap.cm = cm;
      } else ta.addEventListener('input', debounce(() => onCode && onCode(ta.value), 700));
    }, 0);
    const out = wrap.querySelector('.run-output'); const st = wrap.querySelector('.run-status');
    async function go(sources) {
      out.hidden = false; out.className = 'run-output'; out.textContent = 'Compiling and running on Judge0 CE (Java 17)…';
      st.textContent = ''; wrap.querySelectorAll('button').forEach(b => b.disabled = true);
      const t0 = performance.now();
      try {
        const r = await JavaRunner.run(sources, q.main_classes && q.main_classes.length ? q.main_classes : [], { jvmArgs: q.jvm_args });
        const passed = r.statusId === 3 && /ALL TESTS PASSED/.test(r.stdout);
        const failed = r.statusId !== 3 || /FAIL/.test(r.stdout);
        let text = '';
        if (r.compile) text += '── Compiler ──\n' + r.compile + '\n';
        if (r.stdout) text += r.stdout;
        if (r.stderr) text += '\n── stderr ──\n' + r.stderr;
        if (r.message && r.statusId !== 3) text += '\n' + r.message;
        out.textContent = text || '(no output)';
        out.classList.add(coding ? (passed ? 'ok' : 'bad') : (r.statusId === 3 ? 'ok' : 'bad'));
        st.textContent = `${r.status} · ${r.time ?? '?'}s CPU · ${Math.round(performance.now() - t0)} ms total`;
        return { status: coding ? (passed ? 'passed' : failed ? 'failed' : 'ran') : (r.statusId === 3 ? 'ran' : 'error'), result: r };
      } catch (e) {
        out.classList.add('bad');
        out.textContent = 'Could not reach the Java runner (' + e.message + '). Check your connection; the public Judge0 CE instance may be busy, so try again in a minute.';
        return { status: 'error' };
      } finally { wrap.querySelectorAll('button').forEach(b => b.disabled = false); }
    }
    wrap.addEventListener('click', async (ev) => {
      const act = ev.target.dataset && ev.target.dataset.act; if (!act) return;
      if (act === 'starter') setCode(q.starter_code || '');
      if (act === 'model') setCode(q.solution_code);
      if (act === 'tests') { const r = await go([getCode(), q.test_harness]); onRun && onRun(r.status); }
      if (act === 'run-model') await go([q.solution_code, q.test_harness]);
      if (act === 'run-demo') { const r = await go([getCode()]); onRun && onRun(r.status); }
    });
    wrap.getCode = getCode;
    return wrap;
  }

  // ------------------------------------------------------------------ question card
  function questionCard(q, opts = {}) {
    const n = opts.number ?? q.id;
    const sources = (q.sources || []).map(s => `<li><a href="${esc(s)}" target="_blank" rel="noopener">${esc(s.replace(/^https?:\/\/(www\.)?/, '').slice(0, 90))}</a></li>`).join('');
    const isLoc = q.type === 'locator';
    const canRun = !isLoc && q.runnable !== false && (q.solution_code || q.test_harness) && langOf(q) === 'java';
    const hasSolution = !!(q.solution_code || isLoc);
    const where = q.set_label ? `· ${esc(q.set_label)}` : q.session_id ? `· Session ${esc(q.session_id)}` : q.source === 'gemini' ? '· Generated from your resume' : '';
    const card = el(`<article class="qcard" id="q-${esc(String(q.key).replace(/[^\w-]/g, '_'))}" data-key="${esc(q.key)}">
      <div class="qhead">
        <span class="qnum">Q${esc(n)}</span>${badge(q.tier, q.tier)}${badge('type-' + q.type, q.type)}
        ${q.section && opts.showSection ? badge('sec', sectionName(S.catalog, q.section)) : ''}
        <span class="topic">${esc(q.topic)}</span>
        ${opts.sessionLabel && where ? `<span class="muted small">${where}</span>` : ''}
      </div>
      <div class="question">${rich(q.question)}</div>
      ${isLoc && q.html ? `<div class="htmlsnip"><div class="small muted">HTML under test</div><pre class="code"><code class="language-xml">${esc(q.html)}</code></pre></div>` : ''}
      ${q.run_note && !canRun && q.type === 'coding' ? `<p class="small muted">ℹ ${esc(q.run_note)}</p>` : ''}
      <div class="practice-slot"></div>
      <div class="toggles">
        <button class="btn toggle" aria-expanded="false" data-t="ia">Show interview answer</button>
        <button class="btn toggle" aria-expanded="false" data-t="ex">Show detailed explanation</button>
        ${hasSolution ? `<button class="btn toggle" aria-expanded="false" data-t="so">Show ${isLoc ? 'model locators' : 'solution'}</button>` : ''}
        ${opts.noRunner ? '' : isLoc ? `<button class="btn toggle" aria-expanded="false" data-t="run">🎯 Open locator tester</button>`
          : canRun ? `<button class="btn toggle" aria-expanded="false" data-t="run">${q.type === 'coding' ? '💻 Open code editor' : '▶ Run demo'}</button>` : ''}
      </div>
      <section class="reveal" data-p="ia" hidden><h4>Interview answer</h4>${rich(q.interview_answer)}</section>
      <section class="reveal" data-p="ex" hidden><h4>Detailed explanation (topic-wise)</h4>${rich(q.explanation)}</section>
      <section class="reveal" data-p="so" hidden>
        ${isLoc ? `<h4>Model locators</h4><ul class="locs">${(q.model_locators || []).map(l => `<li><code>${esc(l)}</code></li>`).join('')}</ul>
          <p class="small muted">Target element (CSS used to grade): <code>${esc(q.target || '')}</code></p>` : ''}
        ${q.solution_code ? `<h4>${q.type === 'coding' ? (langOf(q) === 'java' ? 'Most efficient solution' : 'Example') : 'Example / demo code'} <span class="muted small">(with inline comments)</span></h4>
        <pre class="code"><code class="language-${langOf(q)}">${esc(q.solution_code)}</code></pre>` : ''}
        ${q.complexity ? `<p class="complexity"><b>Complexity:</b> ${esc(q.complexity)}</p>` : ''}
        ${q.test_harness ? `<details><summary>Test harness used by “Run tests”</summary><pre class="code"><code class="language-java">${esc(q.test_harness)}</code></pre></details>` : ''}
        ${sources ? `<h4>Sources</h4><ul class="sources">${sources}</ul>` : ''}
      </section>
      <section class="reveal" data-p="run" hidden></section>
    </article>`);
    let runnerMade = false;
    card.querySelector('.toggles').addEventListener('click', (ev) => {
      const b = ev.target.closest('.toggle'); if (!b) return;
      const p = card.querySelector(`.reveal[data-p="${b.dataset.t}"]`);
      const open = p.hidden; p.hidden = !open; b.setAttribute('aria-expanded', String(open));
      b.textContent = b.textContent.replace(open ? /^Show/ : /^Hide/, open ? 'Hide' : 'Show');
      if (open) highlightAll(p);
      if (open && b.dataset.t === 'run' && !runnerMade) { runnerMade = true; p.appendChild(isLoc ? locatorPanel(q, opts.runner || {}) : runnerPanel(q, opts.runner || {})); }
      if (open && b.dataset.t === 'run') setTimeout(() => { const r = p.querySelector('.runner'); r && r.cm && r.cm.refresh(); }, 10);
    });
    setTimeout(() => highlightAll(card), 0);
    return card;
  }

  // ------------------------------------------------------------------ locator tester (XPath / CSS against the HTML snippet)
  function evalLocator(html, loc) {
    const doc = new DOMParser().parseFromString(`<!doctype html><html><body>${html}</body></html>`, 'text/html');
    const s = String(loc || '').trim();
    if (!s) return { status: 'invalid', error: 'Enter a locator first.' };
    let nodes = [];
    try {
      if (/^(\(|\/|\.\/)/.test(s)) {
        const r = doc.evaluate(s, doc, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
        for (let i = 0; i < r.snapshotLength; i++) nodes.push(r.snapshotItem(i));
      } else nodes = [...doc.querySelectorAll(s)];
    } catch (e) { return { status: 'invalid', error: (e.message || String(e)).split('\n')[0] }; }
    return { status: 'ok', nodes, doc, kind: /^(\(|\/|\.\/)/.test(s) ? 'XPath' : 'CSS' };
  }
  function checkLocator(q, loc) {
    const r = evalLocator(q.html, loc); if (r.status === 'invalid') return r;
    const target = [...r.doc.querySelectorAll(q.target)];
    const same = r.nodes.length === target.length && r.nodes.every(n => target.includes(n));
    const describe = (n) => n.nodeType === 1 ? `<${n.tagName.toLowerCase()}${n.id ? ' id="' + n.id + '"' : ''}${n.className ? ' class="' + n.className + '"' : ''}> ${(n.textContent || '').trim().slice(0, 40)}` : String(n.nodeValue || '').trim().slice(0, 40);
    return { status: same ? 'matched' : 'mismatch', count: r.nodes.length, kind: r.kind, found: r.nodes.slice(0, 5).map(describe), expected: target.length };
  }
  function locatorPanel(q, { initialCode, onCode, onRun } = {}) {
    const wrap = el(`<div class="runner locator">
      <div class="runner-head"><b>🎯 Locator tester</b><span class="muted small">Type an XPath (starts with / or ( ) or a CSS selector; it is evaluated against the HTML above.</span></div>
      <input class="loc-input" spellcheck="false" placeholder="//button[normalize-space()='Edit']  or  tr[data-row='u-207'] button.edit">
      <div class="runner-actions"><button class="btn primary" data-act="test">▶ Test locator</button>
        ${(q.model_locators || []).length ? `<button class="btn ghost" data-act="model">Try a model locator</button>` : ''}<span class="run-status muted small"></span></div>
      <pre class="run-output" hidden></pre></div>`);
    const inp = wrap.querySelector('input'); inp.value = initialCode || '';
    inp.addEventListener('input', debounce(() => onCode && onCode(inp.value), 500));
    const out = wrap.querySelector('.run-output'); let mi = 0;
    const test = () => {
      const r = checkLocator(q, inp.value); out.hidden = false; out.className = 'run-output ' + (r.status === 'matched' ? 'ok' : 'bad');
      if (r.status === 'invalid') out.textContent = '✖ Invalid locator: ' + r.error;
      else out.textContent = (r.status === 'matched' ? '✔ MATCHED: your ' + r.kind + ' selects exactly the target element.' :
        (r.count === r.expected ? `✖ MISMATCH: your ${r.kind} matched ${r.count} element(s), but not the target element(s) the question asks for.` : `✖ MISMATCH: your ${r.kind} matched ${r.count} element(s); the question expects exactly ${r.expected}.`)) + (r.found.length ? '\nMatched: ' + r.found.join('\n         ') : '');
      onCode && onCode(inp.value); onRun && onRun(r.status); return r.status;
    };
    wrap.addEventListener('click', (ev) => { const act = ev.target.dataset && ev.target.dataset.act; if (!act) return;
      if (act === 'test') test();
      if (act === 'model') { inp.value = q.model_locators[mi++ % q.model_locators.length]; test(); } });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); test(); } });
    wrap.getCode = () => inp.value; window.__checkLocator = checkLocator;
    return wrap;
  }

  // ------------------------------------------------------------------ nav / banner
  function renderNav() {
    const nav = document.getElementById('nav');
    nav.innerHTML = S.user ? `<a href="#/">Dashboard</a><a href="#/topics">Topics</a><a href="#/combined">Combined</a><a href="#/resume">Resume</a><a href="#/history">History</a><a href="#/bank">Java bank</a><a href="#/practice">Practice</a>
      <span class="who" title="${esc(S.user.email)}">${esc(S.user.email || '')}</span><button class="btn ghost small" id="logout">Sign out</button>` : '';
    const lo = document.getElementById('logout'); if (lo) lo.onclick = async () => { await Data.signOut(); location.hash = '#/login'; };
    const banner = document.getElementById('banner');
    banner.innerHTML = Data.kind === 'local' ? `<div class="banner warn">Preview mode: the Supabase backend is not configured, so your data is kept only in this browser.</div>` : '';
  }

  // ------------------------------------------------------------------ views
  function viewLogin(mode = 'signin', msg = '') {
    const google = (window.APP_CONFIG || {}).GOOGLE_LOGIN_ENABLED;
    app.innerHTML = `<section class="auth card">
      <h1>🧪 QA Lead Interview Prep</h1>
      <p class="muted">Daily 15-minute sets on Java, Selenium, frameworks, TestNG, BDD, API, CI/CD, Docker and more, a 1-hour combined mock interview every alternate day, resume-based interviews and Gemini AI evaluation, for 7-10 year Lead Automation Testers. Sign in so your attempts, answers, code and ratings are saved privately to your account.</p>
      <div class="tabs"><button class="tab ${mode === 'signin' ? 'on' : ''}" data-m="signin">Sign in</button><button class="tab ${mode === 'signup' ? 'on' : ''}" data-m="signup">Create account</button></div>
      <form id="authform">
        <label>Email<input type="email" name="email" autocomplete="email" required></label>
        ${mode === 'reset' ? '' : `<label>Password<input type="password" name="password" minlength="8" autocomplete="${mode === 'signup' ? 'new-password' : 'current-password'}" required></label>`}
        <button class="btn primary wide" type="submit">${mode === 'signup' ? 'Create account' : mode === 'reset' ? 'Send reset link' : 'Sign in'}</button>
      </form>
      ${google ? `<button class="btn wide" id="google">Continue with Google</button>` : ''}
      <p class="small"><a href="#" id="forgot">${mode === 'reset' ? 'Back to sign in' : 'Forgot password?'}</a></p>
      <div id="authmsg" class="authmsg">${msg}</div></section>`;
    app.querySelectorAll('.tab').forEach(t => t.onclick = () => viewLogin(t.dataset.m));
    app.querySelector('#forgot').onclick = (e) => { e.preventDefault(); viewLogin(mode === 'reset' ? 'signin' : 'reset'); };
    const g = app.querySelector('#google'); if (g) g.onclick = () => Data.signInWithGoogle().catch(e => showMsg(e.message, true));
    const showMsg = (m, bad) => { const d = app.querySelector('#authmsg'); d.className = 'authmsg ' + (bad ? 'bad' : 'ok'); d.textContent = m; };
    app.querySelector('#authform').onsubmit = async (e) => {
      e.preventDefault(); const f = new FormData(e.target); const email = f.get('email').trim(), pw = f.get('password');
      const btn = e.target.querySelector('button'); btn.disabled = true;
      try {
        if (mode === 'signup') {
          const r = await Data.signUp(email, pw);
          if (r.needsConfirmation) showMsg('Account created. Check your email for the confirmation link, then sign in.');
        } else if (mode === 'reset') { await Data.resetPassword(email); showMsg('If that email has an account, a reset link is on its way.'); }
        else await Data.signIn(email, pw);
      } catch (err) { showMsg(err.message || String(err), true); } finally { btn.disabled = false; }
    };
  }

  function viewSetPassword() {
    app.innerHTML = `<section class="auth card"><h2>Set a new password</h2><form id="pf"><label>New password<input type="password" name="pw" minlength="8" required autocomplete="new-password"></label>
      <button class="btn primary wide">Save password</button></form></section>`;
    app.querySelector('#pf').onsubmit = async (e) => { e.preventDefault();
      try { await Data.updatePassword(new FormData(e.target).get('pw')); toast('Password updated'); location.hash = '#/'; } catch (err) { toast(err.message, 'bad'); } };
  }

  function trendChart(attempts, ai) {
    const pts = attempts.filter(a => a.status === 'completed').map(a => { const e = effective(a, ai); return { ...a, overall_rating: e.rating, selection_probability: e.prob, source: e.source }; })
      .filter(a => a.overall_rating != null).sort((a, b) => a.started_at.localeCompare(b.started_at));
    if (!pts.length) return `<div class="empty">Finish an interview to see your rating trend here.</div>`;
    const W = 640, H = 220, L = 34, R = 34, T = 14, B = 30, n = pts.length;
    const x = (i) => L + (n === 1 ? (W - L - R) / 2 : i * (W - L - R) / (n - 1));
    const y = (v) => T + (H - T - B) * (1 - v / 5);
    const yp = (p) => T + (H - T - B) * (1 - p / 100);
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(+p.overall_rating).toFixed(1)}`).join(' ');
    const probPts = pts.filter(p => p.selection_probability != null);
    const pline = pts.map((p, i) => p.selection_probability == null ? '' : `${x(i).toFixed(1)},${yp(p.selection_probability).toFixed(1)}`).filter(Boolean).join(' ');
    const grid = [0, 1, 2, 3, 4, 5].map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L - 8}" y="${y(v) + 4}" class="axis" text-anchor="end">${v}</text><text x="${W - R + 6}" y="${y(v) + 4}" class="axis p">${v * 20}%</text>`).join('');
    const labels = pts.map((p, i) => (n <= 10 || i % Math.ceil(n / 10) === 0) ? `<text x="${x(i)}" y="${H - 8}" class="axis" text-anchor="middle">${esc(fmtDate(p.started_at).replace(/ \d{4}$/, ''))}</text>` : '').join('');
    const dots = pts.map((p, i) => `<a href="#/attempt/${p.id}"><circle cx="${x(i)}" cy="${y(+p.overall_rating)}" r="5" class="dot ${p.source}"><title>${esc(fmtDate(p.started_at))} (${srcLabel(p.source)}): ${(+p.overall_rating).toFixed(1)}/5${p.selection_probability != null ? ', ' + p.selection_probability + '% selection' : ''}</title></circle></a>`).join('');
    return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Rating trend">${grid}
      ${probPts.length > 1 ? `<polyline points="${pline}" class="pline"/>` : ''}<path d="${line}" class="rline"/>${dots}${labels}</svg>
      <div class="legend"><span class="lg r"></span> Rating out of 5 <span class="lg p"></span> Selection probability <span class="dotkey self"></span> Self-assessment <span class="dotkey ai"></span> AI evaluation (Gemini)</div>`;
  }

  const ATT_HEAD = `<thead><tr><th>Date</th><th>Interview</th><th>Type</th><th>Topic</th><th>Qs</th><th>Status</th><th>Rating</th><th>Selection</th></tr></thead>`;
  const attemptType = (a) => a.interview_type || (a.mode === 'random' ? 'random' : a.mode === 'imported' ? 'imported' : 'java_session');
  const attemptTopic = (a) => a.topic ? (a.topic === 'combined' ? 'All topics' : sectionName(S.catalog, a.topic)) : attemptType(a) === 'resume' ? 'From resume' : attemptType(a) === 'java_session' ? 'Java' : '-';
  function attemptRow(a, ai) {
    const e = effective(a, ai); const tag = e.source === 'ai' ? ' <span class="muted small" title="AI evaluation (Gemini)">🤖</span>' : '';
    const r = e.rating != null ? `<b>${(+e.rating).toFixed(1)}</b>/5${tag}` : '-';
    const p = e.prob != null ? `${e.prob}%` : '-';
    const t = attemptType(a);
    return `<tr><td class="nowrap">${esc(fmtDate(a.started_at))}</td><td><a href="#/attempt/${a.id}">${esc(a.title || 'Interview')}</a></td>
      <td>${badge('it-' + t, ITYPE[t] || t)}</td><td>${esc(attemptTopic(a))}</td><td>${(a.question_keys || []).length}</td>
      <td>${a.status === 'completed' ? badge('done', 'completed') : badge('inprog', 'in progress')}</td><td>${r}</td><td>${p}</td></tr>`;
  }
  // History table with topic + interview-type filters.
  function historyBlock(attempts, ai, { limit } = {}) {
    const topics = [...new Set(attempts.map(attemptTopic))].sort();
    const types = [...new Set(attempts.map(attemptType))];
    const box = el(`<div class="history">
      <div class="filters inline"><select data-h="type"><option value="">All interview types</option>${types.map(t => `<option value="${t}">${esc(ITYPE[t] || t)}</option>`).join('')}</select>
        <select data-h="topic"><option value="">All topics</option>${topics.map(t => `<option>${esc(t)}</option>`).join('')}</select>
        <select data-h="status"><option value="">Any status</option><option value="completed">Completed</option><option value="in_progress">In progress</option></select>
        <span class="count muted small"></span></div><div class="tablewrap"></div></div>`);
    const apply = () => {
      const f = Object.fromEntries([...box.querySelectorAll('[data-h]')].map(i => [i.dataset.h, i.value]));
      let rows = attempts.filter(a => (!f.type || attemptType(a) === f.type) && (!f.topic || attemptTopic(a) === f.topic) && (!f.status || a.status === f.status));
      const total = rows.length; if (limit && !f.type && !f.topic && !f.status) rows = rows.slice(0, limit);
      box.querySelector('.count').innerHTML = `${total} interview(s)${limit && rows.length < total ? ` · showing latest ${rows.length} · <a href="#/history">full history</a>` : ''}`;
      box.querySelector('.tablewrap').innerHTML = rows.length ? `<table class="tbl">${ATT_HEAD}<tbody>${rows.map(a => attemptRow(a, ai)).join('')}</tbody></table>` : `<div class="empty">No interviews match.</div>`;
    };
    box.addEventListener('change', apply); apply(); return box;
  }

  async function startSet(setId, extra = {}) {
    const st = await loadSet(setId);
    const order = st.questions.slice().sort((a, b) => st.kind === 'combined' ? 0 : TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier) || a.id - b.id);
    const combined = st.kind === 'combined';
    try {
      const a = await Data.createAttempt({ status: 'in_progress', mode: combined ? 'combined' : 'topic', interview_type: combined ? 'combined_60' : 'topic_15',
        topic: st.topic, set_id: st.set_id, title: st.label + (st.title.includes(':') ? ': ' + st.title.split(':').slice(1).join(':').trim() : ''),
        question_keys: order.map(q => q.key), time_limit_minutes: st.minutes || (combined ? 60 : 15), ...extra });
      S.attempts = null; location.hash = '#/attempt/' + a.id;
    } catch (err) { toast('Could not start: ' + err.message, 'bad'); }
  }
  const takenToday = (attempts, setId) => attempts.filter(a => a.set_id === setId && istDate(new Date(a.started_at)) === istDate());
  function setStatus(attempts, setId, ai) {
    const mine = attempts.filter(a => a.set_id === setId); if (!mine.length) return badge('new', 'not taken');
    const done = mine.filter(a => a.status === 'completed').map(a => effective(a, ai)).filter(e => e.rating != null).sort((a, b) => b.rating - a.rating)[0];
    return done ? `${badge('done', 'taken')} <span class="small">best ${(+done.rating).toFixed(1)}/5</span>` : badge('inprog', 'in progress');
  }

  async function viewDashboard() {
    const [idx, cat, attempts, ai] = await Promise.all([loadIndex(), loadCatalog(), myAttempts(true), myAi(true)]);
    const eff = (a) => effective(a, ai);
    const done = attempts.filter(a => a.status === 'completed' && eff(a).rating != null);
    const avg = done.length ? (done.reduce((s, a) => s + +eff(a).rating, 0) / done.length).toFixed(1) : '-';
    const latest = done[0]; const latestEff = latest ? eff(latest) : null;
    const latestAi = ai.find(e => e.scope === 'attempt');
    const weak = {}; done.slice(0, 5).forEach(a => (a.weak_topics || []).forEach(t => weak[t] = (weak[t] || 0) + 1));
    const weakTop = Object.entries(weak).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([t]) => `<span class="chip">${esc(t)}</span>`).join('');
    const inProg = attempts.find(a => a.status === 'in_progress');
    const off = dayOffset(cat); const today = istDate(); const combToday = isCombinedDay(cat, off);
    const nextComb = combToday ? 0 : [1, 2, 3].find(n => isCombinedDay(cat, off + n));
    const cset = combinedFor(cat, off + nextComb);
    const topics = cat.topics.slice().sort((a, b) => a.order - b.order);
    app.innerHTML = `
      <section class="hero card"><div>
        <h1>Hi${S.user && S.user.email ? ', ' + esc(S.user.email.split('@')[0]) : ''} 👋</h1>
        <p class="muted">Lead Automation Tester prep (7-10 years): a 15-minute set for each of ${topics.length} topics every day, a 1-hour combined interview every alternate day, and interviews built from your resume. The 12-question Java session still arrives every morning at 7:00 AM IST.</p></div>
        <div class="hero-actions">
          ${inProg ? `<a class="btn primary" href="#/attempt/${inProg.id}">Continue: ${esc((inProg.title || 'interview').slice(0, 40))}</a>` : ''}
          <button class="btn ${inProg ? '' : 'primary'}" data-start="${cset.set_id}">${combToday ? "Start today's 1-hour combined interview" : 'Take a combined 1-hour interview'}</button>
          <a class="btn" href="#/resume">📄 Interview from my resume</a></div></section>
      <section class="card"><div class="row-between"><h2>Today's 15-minute sets <span class="muted small">${esc(fmtDate(today))} (IST)</span></h2><a class="small" href="#/topics">All topics &amp; days →</a></div>
        <div class="topicgrid">${topics.map(t => { const d = todaysSet(cat, t, off); const tk = takenToday(attempts, d.set_id);
          return `<div class="tcard card inner"><div class="tc-h"><span class="ticon">${esc(t.icon)}</span><div><a href="#/topic/${t.id}"><b>${esc(t.name)}</b></a><div class="small muted">Day ${d.day} of ${t.days.length} · ${d.question_count} Qs · 15 min</div></div></div>
            <div class="small">${esc(d.title.split(':').slice(1).join(':').trim() || d.title)}</div>
            <div class="tiers">${TIERS.map(x => d.tiers[x] ? badge(x, `${d.tiers[x]} ${x}`) : '').join(' ')}</div>
            <div class="row">${tk.length ? (tk[0].status === 'completed' ? `<a class="btn small" href="#/attempt/${tk[0].id}">✔ Done: report</a>` : `<a class="btn small primary" href="#/attempt/${tk[0].id}">Continue</a>`)
              : `<button class="btn small primary" data-start="${d.set_id}">▶ Start 15-min</button>`}
              <a class="btn small" href="#/set/${d.set_id}">Study</a><a class="btn small" href="${esc(d.pdf)}" download="${esc(d.set_id)}.pdf">⬇ PDF</a></div></div>`; }).join('')}</div></section>
      <section class="card combined-card"><div class="row-between"><h2>🎯 Combined 1-hour interview</h2><a class="small" href="#/combined">Schedule →</a></div>
        <p>${combToday ? `<b>Today is a combined-interview day.</b>` : `Next combined interview: <b>${esc(fmtDate(plusDays(today, nextComb)))}</b> (${nextComb === 1 ? 'tomorrow' : 'in ' + nextComb + ' days'}).`}
          Combined interviews run every alternate day: ${[0, 1, 2, 3, 4, 5, 6].filter(n => isCombinedDay(cat, off + n)).map(n => esc(fmtDate(plusDays(today, n)).replace(/ \d{4}$/, ''))).join(', ')}.</p>
        <div class="row"><b>${esc(cset.label)}</b> <span class="muted small">${esc(cset.title.split(':').slice(1).join(':').trim())} · ${cset.question_count} questions · 60 min</span></div>
        <div class="row"><button class="btn primary" data-start="${cset.set_id}">▶ Start 1-hour interview</button><a class="btn" href="#/set/${cset.set_id}">Study</a><a class="btn" href="${esc(cset.pdf)}" download="${esc(cset.set_id)}.pdf">⬇ PDF</a></div></section>
      <section class="stats">
        <div class="stat card"><div class="v">${attempts.length}</div><div class="k">Interviews taken</div></div>
        <div class="stat card"><div class="v">${avg}</div><div class="k">Average rating /5</div></div>
        <div class="stat card"><div class="v">${latestEff ? (+latestEff.rating).toFixed(1) : '-'}</div><div class="k">Latest rating /5${latestEff ? ' · ' + srcLabel(latestEff.source) : ''}</div></div>
        <div class="stat card"><div class="v">${latestEff && latestEff.prob != null ? latestEff.prob + '%' : '-'}</div><div class="k">Latest selection probability</div></div>
      </section>
      ${latestAi ? `<section class="card"><h2>Latest AI evaluation</h2><div class="muted small">${esc((attempts.find(a => a.id === latestAi.attempt_id) || {}).title || 'Interview')} · <a href="#/attempt/${latestAi.attempt_id}">open report</a></div>${aiPanelHtml(latestAi)}</section>` : ''}
      <section class="card"><h2>Rating trend</h2>${trendChart(attempts, ai)}
        ${weakTop ? `<h3>Topics to improve <span class="muted small">(from your last 5 interviews)</span></h3><div class="chips">${weakTop}</div>` : ''}</section>
      <section class="card"><div class="row-between"><h2>My interviews</h2>
        <label class="btn ghost small">⬆ Import evaluated results (.json)<input type="file" id="imp" accept="application/json,.json" hidden></label></div>
        <div id="hist"></div></section>
      <section class="card"><h2>Java daily sessions <span class="muted small">(12 questions, added 7:00 AM IST)</span></h2><div class="tablewrap"><table class="tbl" id="banktbl"><thead><tr><th>Date</th><th>Session</th><th>Questions</th><th>Tiers (E/M/D/T)</th><th>Status</th><th></th></tr></thead><tbody>
        ${idx.sessions.slice().reverse().map(s => {
          const mine = attempts.filter(a => a.bank_session_id === s.id);
          const best = mine.filter(a => a.overall_rating != null).sort((a, b) => b.overall_rating - a.overall_rating)[0];
          const status = best ? `${badge('done', 'taken')} best ${(+best.overall_rating).toFixed(1)}/5` : mine.length ? badge('inprog', 'in progress') : badge('new', 'not taken');
          return `<tr><td>${esc(fmtDate(s.date))}</td><td><a href="#/session/${s.id}">${esc(s.title)}</a></td><td>${s.question_count}</td>
            <td>${TIERS.map(t => s.tiers[t] || 0).join(' / ')}</td><td>${status}</td>
            <td class="nowrap"><a class="btn small" href="#/practice?session=${s.id}">Start</a> <a class="btn small" href="#/session/${s.id}">Open</a> <a class="btn small" href="${esc(s.pdf)}" download="java-qa-${esc(s.id)}.pdf">⬇ PDF</a></td></tr>`;
        }).join('')}</tbody></table></div></section>`;
    app.querySelector('#hist').appendChild(historyBlock(attempts, ai, { limit: 10 }));
    bindStart(app);
    app.querySelector('#imp').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try { const a = await Data.importResults(JSON.parse(await f.text())); toast('Results imported'); location.hash = '#/attempt/' + a.id; }
      catch (err) { toast('Import failed: ' + err.message, 'bad'); }
    };
  }
  function bindStart(root) {
    if (root.__bs) return; root.__bs = true;
    root.addEventListener('click', (e) => { const b = e.target.closest('[data-start]'); if (!b) return; b.disabled = true; startSet(b.dataset.start).finally(() => { b.disabled = false; }); });
  }

  async function viewBank() {
    const idx = await loadIndex();
    app.innerHTML = `<section class="card"><h1>Question bank</h1><p class="muted">${idx.total_questions} Java questions across ${idx.sessions.length} session(s). Every session has its own PDF with answers, explanations and commented solutions.</p>
      <div class="sessgrid">${idx.sessions.slice().reverse().map(s => `<div class="sess card">
        <div class="muted small">${esc(fmtDate(s.date))}</div><h3><a href="#/session/${s.id}">${esc(s.title)}</a></h3>
        <div>${TIERS.map(t => s.tiers[t] ? badge(t, `${s.tiers[t]} ${t}`) : '').join(' ')}</div>
        <div class="small muted">${TYPES.map(t => `${s.types[t] || 0} ${t}`).join(' · ')}</div>
        <div class="small">${esc(s.topics.join(', '))}</div>
        <div class="row"><a class="btn small primary" href="#/session/${s.id}">Open</a><a class="btn small" href="#/practice?session=${s.id}">Practice</a><a class="btn small" href="${esc(s.pdf)}" download="java-qa-${esc(s.id)}.pdf">⬇ Download PDF</a></div></div>`).join('')}</div></section>`;
  }

  function filterBar(questions, onChange) {
    const topics = [...new Set(questions.flatMap(q => q.topic_tags || []))].sort();
    const bar = el(`<div class="filters card">
      <input type="search" placeholder="Search questions…" data-f="q">
      <select data-f="topic"><option value="">All topics</option>${topics.map(t => `<option>${esc(t)}</option>`).join('')}</select>
      <select data-f="tier"><option value="">All tiers</option>${TIERS.map(t => `<option value="${t}">${t}</option>`).join('')}</select>
      <select data-f="type"><option value="">All types</option>${TYPES.map(t => `<option value="${t}">${t}</option>`).join('')}</select>
      <span class="count muted small"></span></div>`);
    const get = () => Object.fromEntries([...bar.querySelectorAll('[data-f]')].map(i => [i.dataset.f, i.value.trim().toLowerCase()]));
    const apply = () => {
      const f = get();
      const res = questions.filter(q => (!f.tier || q.tier === f.tier) && (!f.type || q.type === f.type) &&
        (!f.topic || (q.topic_tags || []).some(t => t.toLowerCase() === f.topic)) &&
        (!f.q || (q.question + ' ' + q.topic).toLowerCase().includes(f.q)));
      bar.querySelector('.count').textContent = `${res.length} of ${questions.length} questions`;
      onChange(res);
    };
    bar.addEventListener('input', apply); bar.apply = apply; return bar;
  }

  function groupedList(questions, opts) {
    const box = document.createElement('div');
    for (const tier of TIERS) {
      const tq = questions.filter(q => q.tier === tier); if (!tq.length) continue;
      const sec = el(`<section class="tier-group"><h2 class="tier-h">${badge(tier, tier)} <span>${tier[0].toUpperCase() + tier.slice(1)} questions</span> <span class="muted small">(${tq.length})</span></h2></section>`);
      for (const type of TYPES) {
        const yq = tq.filter(q => q.type === type); if (!yq.length) continue;
        sec.appendChild(el(`<h3 class="type-h">${esc(type[0].toUpperCase() + type.slice(1))}</h3>`));
        yq.forEach(q => sec.appendChild(questionCard(q, opts)));
      }
      box.appendChild(sec);
    }
    if (!box.children.length) box.innerHTML = '<div class="empty">No questions match these filters.</div>';
    return box;
  }

  async function viewSession(id) {
    const [s, attempts] = await Promise.all([loadSession(id), myAttempts()]);
    const mine = attempts.filter(a => a.bank_session_id === id);
    app.innerHTML = `<section class="card sess-head"><div class="muted small"><a href="#/bank">Question bank</a> › Session ${esc(id)}</div>
      <h1>${esc(s.title)}</h1><p class="muted">${esc(fmtDate(s.date))} · ${s.question_count} questions · ${TIERS.map(t => `${s.tiers[t] || 0} ${t}`).join(', ')} · ${TYPES.map(t => `${s.types[t] || 0} ${t}`).join(', ')}</p>
      <div class="row"><a class="btn primary" href="#/practice?session=${esc(id)}">⏱ Take this as a 1-hour interview</a><a class="btn" href="${esc(s.pdf)}" download="java-qa-${esc(id)}.pdf">⬇ Download PDF</a></div>
      ${mine.length ? `<h3>My attempts at this session</h3><div class="tablewrap"><table class="tbl">${ATT_HEAD}<tbody>${mine.map(a => attemptRow(a)).join('')}</tbody></table></div>`
        : `<p class="small muted">You haven't taken this session yet.</p>`}</section><div id="fb"></div><div id="list"></div>`;
    const list = app.querySelector('#list');
    const fb = filterBar(s.questions, (qs) => { list.innerHTML = ''; list.appendChild(groupedList(qs, {})); });
    app.querySelector('#fb').appendChild(fb); fb.apply();
  }

  async function viewPractice(params) {
    const idx = await loadIndex(); const all = await allQuestions();
    const latest = idx.sessions[idx.sessions.length - 1];
    if (params.get('latest') && latest) params.set('session', latest.id);
    app.innerHTML = `<section class="card"><h1>Practice / mock interview</h1>
      <p class="muted">Pick questions and a 60-minute timer starts. Your typed answers, code, test runs and confident/partial/missed marks are saved to your private account as you go.</p>
      <div class="pgrid">
        <div class="card inner"><h3>A full session</h3><select id="psess">${idx.sessions.slice().reverse().map(s => `<option value="${s.id}">${esc(fmtDate(s.date))}: ${esc(s.title)}</option>`).join('')}</select>
          <button class="btn primary" id="startSess">Start 1-hour interview</button></div>
        <div class="card inner"><h3>Random 1-hour mix</h3><p class="small muted">12 questions from all sessions: 2 easy, 4 moderate, 3 difficult and 3 tricky, mixing coding, theory and scenario.</p>
          <button class="btn primary" id="startRand">Start random mix</button></div>
      </div>
      <h3>Or pick your own questions</h3><div id="pfb"></div><form id="pick" class="picklist"></form>
      <div class="row sticky-actions"><span id="pickcount" class="muted small">0 selected</span><button class="btn primary" id="startPick" disabled>Start with selected</button></div></section>`;
    if (params.get('session')) app.querySelector('#psess').value = params.get('session');
    const pick = app.querySelector('#pick'); const chosen = new Set();
    const upd = () => { app.querySelector('#pickcount').textContent = `${chosen.size} selected`; app.querySelector('#startPick').disabled = !chosen.size; };
    const fb = filterBar(all, (qs) => {
      pick.innerHTML = qs.map(q => `<label class="pickrow"><input type="checkbox" value="${esc(q.key)}" ${chosen.has(q.key) ? 'checked' : ''}>
        <span class="muted small">S${esc(q.session_id)} Q${esc(q.id)}</span> ${badge(q.tier, q.tier)} ${badge('type-' + q.type, q.type)} <span>${esc(q.question.slice(0, 120))}${q.question.length > 120 ? '…' : ''}</span></label>`).join('');
    });
    app.querySelector('#pfb').appendChild(fb); fb.apply();
    pick.addEventListener('change', (e) => { if (e.target.checked) chosen.add(e.target.value); else chosen.delete(e.target.value); upd(); });
    const start = async (fields) => {
      try { const a = await Data.createAttempt({ status: 'in_progress', ...fields }); S.attempts = null; location.hash = '#/attempt/' + a.id; }
      catch (err) { toast('Could not start: ' + err.message, 'bad'); }
    };
    app.querySelector('#startSess').onclick = async () => {
      const id = app.querySelector('#psess').value; const s = await loadSession(id);
      const order = s.questions.slice().sort((a, b) => TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier) || a.id - b.id);
      start({ bank_session_id: id, mode: id === (latest && latest.id) ? 'daily' : 'practice', title: `Session ${parseInt(id, 10)} interview`, question_keys: order.map(q => q.key) });
    };
    const randomMix = () => {
      const want = { easy: 2, moderate: 4, difficult: 3, tricky: 3 }; const out = [];
      for (const t of TIERS) {
        const pool = shuffle(all.filter(q => q.tier === t)); const picked = [];
        for (const type of shuffle(TYPES)) { const q = pool.find(x => x.type === type && !picked.includes(x)); if (q && picked.length < want[t]) picked.push(q); }
        for (const q of pool) if (picked.length < want[t] && !picked.includes(q)) picked.push(q);
        out.push(...picked);
      }
      return out;
    };
    app.querySelector('#startRand').onclick = () => start({ mode: 'random', title: 'Random 1-hour mix', question_keys: randomMix().map(q => q.key) });
    app.querySelector('#startPick').onclick = () => {
      const keys = all.filter(q => chosen.has(q.key)).sort((a, b) => TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier)).map(q => q.key);
      const sids = new Set(keys.map(k => k.split('-')[0]));
      start({ mode: 'practice', title: `Custom practice (${keys.length} questions)`, bank_session_id: sids.size === 1 ? [...sids][0] : null, question_keys: keys });
    };
    if (params.get('random')) app.querySelector('#startRand').click();
  }

  // ------------------------------------------------------------------ attempt (in progress / report)
  let timerHandle = null;
  async function viewAttempt(id) {
    const got = await Data.getAttempt(id);
    if (!got) { app.innerHTML = `<section class="card"><h2>Interview not found</h2><p><a href="#/">Back to dashboard</a></p></section>`; return; }
    const { attempt } = got; const answers = Object.fromEntries(got.answers.map(a => [a.question_key, a]));
    await loadCatalog().catch(() => null);
    const qs = await questionsByKeys(attempt.question_keys || [], attempt);
    if (attempt.status === 'completed') return renderReport(attempt, qs, answers);

    const MIN = +attempt.time_limit_minutes || 60; const LIMIT = MIN * 60;
    app.innerHTML = `<section class="card attempt-head sticky">
        <div><div class="muted small"><a href="#/">Dashboard</a> › ${esc(attempt.title || 'Interview')}</div><b>${qs.length} questions</b> · started ${esc(fmtDateTime(attempt.started_at))}</div>
        <div class="timer" id="timer" title="${MIN}-minute interview">${String(MIN).padStart(2, '0')}:00</div>
        <div class="row"><span id="savestate" class="muted small">All changes saved</span><a class="btn small" id="qpdf" hidden>⬇ PDF</a><button class="btn primary" id="finish">Finish &amp; analyse</button></div>
        <div class="progress"><div id="progbar"></div></div></section><div id="qs"></div>`;
    const tEl = app.querySelector('#timer'); const started = new Date(attempt.started_at).getTime();
    const tick = () => {
      if (!tEl.isConnected) { clearInterval(timerHandle); return; }
      const left = LIMIT - Math.floor((Date.now() - started) / 1000);
      const a = Math.abs(left); tEl.textContent = (left < 0 ? '+' : '') + String(Math.floor(a / 60)).padStart(2, '0') + ':' + String(a % 60).padStart(2, '0');
      tEl.className = 'timer' + (left < 0 ? ' over' : left < 300 ? ' low' : '');
      if (left < 0) tEl.title = "Time's up: finish when you're ready";
    };
    clearInterval(timerHandle); timerHandle = setInterval(tick, 1000); tick();
    const saveState = app.querySelector('#savestate');
    const progress = () => { const n = qs.filter(q => (answers[q.key] || {}).self_mark).length; app.querySelector('#progbar').style.width = (qs.length ? 100 * n / qs.length : 0) + '%'; };
    progress();
    const pending = new Map();
    const flush = debounce(async () => {
      const items = [...pending.entries()]; pending.clear();
      try { for (const [k, patch] of items) answers[k] = await Data.upsertAnswer(attempt.id, k, patch); saveState.textContent = 'All changes saved ✓'; }
      catch (err) { saveState.textContent = 'Save failed: ' + err.message; items.forEach(([k, p]) => pending.set(k, { ...p, ...(pending.get(k) || {}) })); }
    }, 600);
    const flushNow = async () => {
      app.querySelectorAll('.runner').forEach(r => { const c = r.closest('.qcard'); if (c && r.getCode) pending.set(c.dataset.key, { ...(pending.get(c.dataset.key) || {}), code: r.getCode() }); });
      const items = [...pending.entries()]; pending.clear();
      for (const [k, patch] of items) answers[k] = await Data.upsertAnswer(attempt.id, k, patch);
      saveState.textContent = 'All changes saved ✓';
    };
    const save = (k, patch) => { answers[k] = { ...(answers[k] || {}), ...patch }; pending.set(k, { ...(pending.get(k) || {}), ...patch }); saveState.textContent = 'Saving…'; flush(); };

    const box = app.querySelector('#qs');
    qs.forEach((q, i) => {
      const a = answers[q.key] || {};
      const card = questionCard(q, {
        number: i + 1, sessionLabel: true, showSection: true,
        runner: { initialCode: a.code ?? undefined, onCode: (code) => save(q.key, { code }), onRun: (st) => { save(q.key, { run_status: st }); } },
      });
      const slot = card.querySelector('.practice-slot');
      slot.appendChild(el(`<div class="answer-box">
        <label class="small muted">Your answer${q.type === 'coding' ? ' (approach, complexity; write the code in the editor below if it is runnable)' : q.type === 'locator' ? ' (your locator(s) and why; test them in the locator tester below)' : ''}</label>
        <textarea class="answer" rows="${q.type === 'coding' ? 3 : 6}" placeholder="Type your answer as you would say it in the interview…">${esc(a.answer_text || '')}</textarea>
        <div class="marks">${Object.entries(MARKS).map(([k, v]) => `<button class="btn mark ${a.self_mark === k ? 'on ' + k : ''}" data-mark="${k}">${v}</button>`).join('')}</div></div>`));
      slot.querySelector('.answer').addEventListener('input', debounce((e) => save(q.key, { answer_text: e.target.value }), 500));
      slot.querySelector('.marks').addEventListener('click', (e) => {
        const b = e.target.closest('[data-mark]'); if (!b) return;
        slot.querySelectorAll('.mark').forEach(x => x.className = 'btn mark'); b.className = 'btn mark on ' + b.dataset.mark;
        save(q.key, { self_mark: b.dataset.mark }); progress();
      });
      if (q.type === 'coding' || q.type === 'locator') { const t = card.querySelector('.toggle[data-t="run"]'); if (t) setTimeout(() => t.click(), 0); }
      const aib = el(`<div class="ai-row"><button class="btn ai-btn">✨ Evaluate with AI</button><span class="ai-note small muted"></span><div class="ai-out"></div></div>`);
      aib.querySelector('button').onclick = (ev) => runEvaluate(ev.currentTarget, attempt.id, q.key,
        (e) => { const x = ((e.result || {}).questions || []).find(z => z.question_key === q.key); aib.querySelector('.ai-out').innerHTML = x ? aiQuestionHtml(x) : ''; }, flushNow);
      slot.appendChild(aib);
      box.appendChild(card);
    });
    setPdfLink(attempt, qs).then(l => { const x = app.querySelector('#qpdf'); if (l && x) { x.href = l.href; x.download = l.name; x.hidden = false; } });
    app.querySelector('#finish').onclick = async () => {
      const unmarked = qs.filter(q => !(answers[q.key] || {}).self_mark).length;
      if (unmarked && !confirm(`${unmarked} question(s) are not marked yet and will count as missed. Finish anyway?`)) return;
      app.querySelectorAll('.runner').forEach(r => { const card = r.closest('.qcard'); if (card && r.getCode) pending.set(card.dataset.key, { ...(pending.get(card.dataset.key) || {}), code: r.getCode() }); });
      try {
        for (const [k, patch] of pending.entries()) answers[k] = await Data.upsertAnswer(attempt.id, k, patch); pending.clear();
        const an = analyse(qs, answers);
        for (const p of an.analysis.per_question) await Data.upsertAnswer(attempt.id, p.key, { score: p.score, max_score: 5 });
        await Data.updateAttempt(attempt.id, { ...an, status: 'completed', finished_at: new Date().toISOString(),
          duration_seconds: Math.round((Date.now() - started) / 1000) });
        clearInterval(timerHandle); S.attempts = null; toast('Interview analysed'); viewAttempt(attempt.id);
      } catch (err) { toast('Could not finish: ' + err.message, 'bad'); }
    };
  }

  function reportPdf(attempt, qs, answers, aiEv) {
    if (!window.jspdf) return null;
    const { jsPDF } = window.jspdf; const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 40; let y = M;
    const write = (text, { size = 10, bold = false, color = [30, 35, 50], gap = 4, font = 'helvetica' } = {}) => {
      doc.setFont(font, bold ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor(...color);
      const lines = doc.splitTextToSize(String(text ?? ''), W - 2 * M);
      for (const ln of lines) { if (y > H - M) { doc.addPage(); y = M; } doc.text(ln, M, y); y += size * 1.3; }
      y += gap;
    };
    write(attempt.title || 'Mock interview', { size: 18, bold: true, color: [11, 61, 145] });
    write(`${fmtDateTime(attempt.started_at)} · ${qs.length} questions · ${attempt.assessed_by === 'interviewer' ? 'interviewer-assessed' : 'self-assessed'}`, { size: 9, color: [100, 100, 100] });
    write(`Rating: ${attempt.overall_rating != null ? (+attempt.overall_rating).toFixed(1) : '-'} / 5     Selection probability: ${attempt.selection_probability ?? '-'}%`, { size: 13, bold: true });
    if (aiEv) {
      write(`AI evaluation (Gemini ${aiEv.model}): ${(+aiEv.overall_rating).toFixed(1)} / 5, selection probability ${aiEv.selection_probability}%`, { size: 12, bold: true, color: [90, 60, 196] });
      write(aiEv.summary || '');
      if ((aiEv.weak_topics || []).length) write('AI - topics to improve: ' + aiEv.weak_topics.map(w => w.topic + (w.study ? ' (' + w.study + ')' : '')).join('; '));
      if ((aiEv.strong_topics || []).length) write('AI - strong topics: ' + aiEv.strong_topics.join(', '));
      write('Self-assessment below is separate from the AI evaluation.', { size: 8.5, color: [100, 100, 100] });
    }
    if ((attempt.weak_topics || []).length) write('Self-assessment - topics to improve: ' + attempt.weak_topics.join(', '));
    if ((attempt.strong_topics || []).length) write('Strong topics: ' + attempt.strong_topics.join(', '));
    write('Summary', { size: 12, bold: true, color: [11, 61, 145] }); write(attempt.summary || '-');
    qs.forEach((q, i) => {
      const a = answers[q.key] || {};
      y += 6; write(`Q${i + 1}. [${q.tier} · ${q.type}] ${q.section ? sectionName(S.catalog, q.section) + ' · ' : ''}${q.topic}`, { size: 11, bold: true, color: [11, 61, 145] });
      write(q.question);
      write(`Mark: ${a.self_mark || 'not marked'}${a.score != null ? `   Score: ${a.score}/${a.max_score || 5}` : ''}${a.run_status ? `   Tests: ${a.run_status}` : ''}`, { bold: true, size: 9.5 });
      if (a.answer_text) { write('Your answer:', { bold: true, size: 9.5, gap: 1 }); write(a.answer_text, { size: 9.5 }); }
      if (a.code) { write('Your code:', { bold: true, size: 9.5, gap: 1 }); write(a.code, { size: 8, font: 'courier' }); }
      if (a.feedback) { write('Feedback:', { bold: true, size: 9.5, gap: 1 }); write(a.feedback, { size: 9.5 }); }
      const qa = aiEv && ((aiEv.result || {}).questions || []).find(x => x.question_key === q.key);
      if (qa) { write(`AI evaluation (Gemini): ${(+qa.score).toFixed(1)}/10`, { bold: true, size: 9.5, gap: 1, color: [90, 60, 196] });
        write('Good: ' + qa.what_was_good, { size: 9.5, gap: 1 }); write('Missing/incorrect: ' + qa.what_was_missing_or_incorrect, { size: 9.5, gap: 1 }); write('Ideal answer adds: ' + qa.ideal_answer_adds, { size: 9.5 }); }
      write('Interview answer:', { bold: true, size: 9.5, gap: 1 }); write(q.interview_answer, { size: 9.5 });
    });
    return URL.createObjectURL(doc.output('blob'));
  }

  async function renderReport(attempt, qs, answers) {
    let aiList = []; try { aiList = (await Data.listAiEvaluations(attempt.id)) || []; } catch (e) { console.warn(e); }
    const aiEv = () => aiList.find(e => e.scope === 'attempt');
    const rating = attempt.overall_rating != null ? +attempt.overall_rating : null;
    const stars = rating == null ? '' : '★★★★★'.slice(0, Math.round(rating)) + '☆☆☆☆☆'.slice(0, 5 - Math.round(rating));
    const byTier = TIERS.map(t => { const tq = qs.filter(q => q.tier === t); if (!tq.length) return '';
      const sc = tq.reduce((s, q) => s + (+((answers[q.key] || {}).score) || 0), 0) / tq.length;
      return `<div class="tierbar"><span>${badge(t, t)}</span><div class="bar"><div style="width:${(sc / 5) * 100}%"></div></div><span class="small">${sc.toFixed(1)}/5</span></div>`; }).join('');
    app.innerHTML = `<section class="card report-head">
      <div class="muted small"><a href="#/">Dashboard</a> › ${esc(attempt.title || 'Interview')}</div>
      <h1>${esc(attempt.title || 'Interview')} <span class="muted small">${esc(fmtDateTime(attempt.started_at))}</span></h1>
      <div class="report-grid">
        <div class="bigstat"><div class="v">${rating != null ? rating.toFixed(1) : '-'}<small>/5</small></div><div class="stars">${stars}</div><div class="k">Self-assessment rating</div></div>
        <div class="bigstat"><div class="v">${attempt.selection_probability ?? '-'}<small>%</small></div><div class="k">Selection probability</div></div>
        <div class="bigstat"><div class="v">${attempt.duration_seconds ? Math.round(attempt.duration_seconds / 60) : '-'}<small>min</small></div><div class="k">Time taken</div></div>
      </div>
      ${attempt.resume_profile ? `<p class="small">📄 Built from your resume (${attempt.resume_profile.source === 'gemini' ? 'Gemini' : 'question bank'}): ${attempt.resume_profile.years != null ? esc(attempt.resume_profile.years) + ' years · ' : ''}${esc((attempt.resume_profile.sections || []).map(x => sectionName(S.catalog, x)).join(', '))}</p>` : ''}
      <p class="small muted"><b>Self-assessment</b>: ${attempt.assessed_by === 'interviewer' ? 'scored by your interviewer (imported results).' : 'estimated from your own confident/partial/missed marks and test runs, weighted by difficulty.'}</p>
      <div class="ai-row big"><button class="btn primary ai-btn" id="aieval">✨ Evaluate with AI</button><span class="ai-note small muted">Gemini acts as a strict senior interviewer and scores every answer.</span></div>
      <div id="aipanel"></div>
      <h3>Summary</h3>${paras(attempt.summary)}
      <div class="two"><div><h3>Topics to improve</h3><div class="chips">${(attempt.weak_topics || []).map(t => `<span class="chip bad">${esc(t)}</span>`).join('') || '<span class="muted">None 🎉</span>'}</div></div>
        <div><h3>Strong topics</h3><div class="chips">${(attempt.strong_topics || []).map(t => `<span class="chip ok">${esc(t)}</span>`).join('') || '<span class="muted">-</span>'}</div></div></div>
      <h3>Score by tier</h3>${byTier}
      <div class="row"><a class="btn primary" id="pdfdl" download="interview-report-${esc(attempt.started_at.slice(0, 10))}.pdf">⬇ Download my report (PDF)</a>
        <a class="btn" id="qpdf" hidden>⬇ Questions PDF</a><button class="btn" id="reopen">Re-open and edit</button><button class="btn ghost" id="del">Delete</button></div></section>
      <h2>Question-by-question</h2><div id="qs"></div>`;
    const dl = app.querySelector('#pdfdl');
    const refreshPdf = () => { const u = reportPdf(attempt, qs, answers, aiEv()); if (u) dl.href = u; else dl.remove(); };
    refreshPdf();
    const paintQuestionAi = () => app.querySelectorAll('.qcard').forEach(c => { const x = latestQuestionEval(aiList, attempt.id, c.dataset.key); const o = c.querySelector('.ai-out'); if (o) o.innerHTML = x ? aiQuestionHtml(x) : ''; });
    const paintAi = () => { const e = aiEv(); app.querySelector('#aipanel').innerHTML = e ? aiPanelHtml(e) : ''; app.querySelector('#aieval').textContent = e ? '✨ Re-evaluate with AI' : '✨ Evaluate with AI'; paintQuestionAi(); refreshPdf(); };
    app.querySelector('#aieval').onclick = (ev) => runEvaluate(ev.currentTarget, attempt.id, null, async () => { aiList = await Data.listAiEvaluations(attempt.id); paintAi(); });
    const box = app.querySelector('#qs');
    qs.forEach((q, i) => {
      const a = answers[q.key] || {};
      const card = questionCard(q, { number: i + 1, sessionLabel: true, showSection: true, runner: { initialCode: a.code ?? undefined } });
      card.querySelector('.practice-slot').appendChild(el(`<div class="result">
        <div class="row">${a.self_mark ? `<span class="mark on ${esc(a.self_mark)}">${MARKS[a.self_mark]}</span>` : '<span class="muted">Not marked</span>'}
          ${a.score != null ? `<b>Score ${(+a.score).toFixed(1)}/${a.max_score || 5}</b>` : ''} ${a.run_status ? badge(['passed', 'matched'].includes(a.run_status) ? 'done' : 'inprog', (q.type === 'locator' ? 'locator ' : 'tests ') + a.run_status) : ''}</div>
        ${a.answer_text ? `<h4>Your answer</h4>${paras(a.answer_text)}` : ''}
        ${a.code ? `<details><summary>${q.type === 'locator' ? 'Your locator' : 'Your code'}</summary><pre class="code"><code class="language-${q.type === 'locator' ? 'plaintext' : 'java'}">${esc(a.code)}</code></pre></details>` : ''}
        ${a.feedback ? `<h4>Feedback</h4>${paras(a.feedback)}` : ''}</div>`));
      const aib = el(`<div class="ai-row"><button class="btn ai-btn">✨ Evaluate this question with AI</button><span class="ai-note small muted"></span><div class="ai-out"></div></div>`);
      aib.querySelector('button').onclick = (ev) => runEvaluate(ev.currentTarget, attempt.id, q.key, async () => { aiList = await Data.listAiEvaluations(attempt.id); paintQuestionAi(); });
      card.querySelector('.practice-slot').appendChild(aib);
      box.appendChild(card);
    });
    highlightAll(box); paintAi();
    setPdfLink(attempt, qs).then(l => { const x = app.querySelector('#qpdf'); if (l && x) { x.href = l.href; x.download = l.name; x.hidden = false; } });
    app.querySelector('#reopen').onclick = async () => { await Data.updateAttempt(attempt.id, { status: 'in_progress' }); viewAttempt(attempt.id); };
    app.querySelector('#del').onclick = async () => { if (!confirm('Delete this interview and its answers from your account?')) return; await Data.deleteAttempt(attempt.id); S.attempts = null; location.hash = '#/'; };
  }

  // ------------------------------------------------------------------ topics / sets / combined
  async function viewTopics() {
    const [cat, attempts, ai] = await Promise.all([loadCatalog(), myAttempts(), myAi()]); const off = dayOffset(cat);
    const topics = cat.topics.slice().sort((a, b) => a.order - b.order);
    app.innerHTML = `<section class="card"><h1>Topics</h1><p class="muted">${topics.length} topics · ${cat.total_questions} questions for a 7-10 year Lead Automation Tester. Each topic has a 15-minute set per day (4-5 questions mixing easy, moderate, difficult and tricky); the day rotates automatically in IST.</p>
      <div class="topicgrid">${topics.map(t => { const d = todaysSet(cat, t, off);
        return `<a class="tcard card inner link" href="#/topic/${t.id}"><div class="tc-h"><span class="ticon">${esc(t.icon)}</span><div><b>${esc(t.name)}</b><div class="small muted">${t.days.length} days · today: Day ${d.day}</div></div></div>
          <div class="small muted">${esc(t.blurb)}</div></a>`; }).join('')}
        <a class="tcard card inner link" href="#/combined"><div class="tc-h"><span class="ticon">🎯</span><div><b>${esc(cat.combined.name)}</b><div class="small muted">${cat.combined.days.length} sets · every alternate day</div></div></div><div class="small muted">${esc(cat.combined.blurb)}</div></a>
        <a class="tcard card inner link" href="#/resume"><div class="tc-h"><span class="ticon">📄</span><div><b>Resume-based interview</b><div class="small muted">Upload PDF / DOCX / TXT</div></div></div><div class="small muted">Detects your skills and years of experience and builds an interview around them (Gemini, or from the question bank).</div></a>
      </div></section>`;
  }
  async function viewTopic(id) {
    const [cat, attempts, ai] = await Promise.all([loadCatalog(), myAttempts(), myAi()]);
    const t = cat.topics.find(x => x.id === id); if (!t) throw new Error('Unknown topic ' + id);
    const today = todaysSet(cat, t);
    app.innerHTML = `<section class="card"><div class="muted small"><a href="#/topics">Topics</a> › ${esc(t.name)}</div>
      <h1>${esc(t.icon)} ${esc(t.name)}</h1><p class="muted">${esc(t.blurb)}</p>
      <div class="tablewrap"><table class="tbl"><thead><tr><th>Day</th><th>Set</th><th>Qs</th><th>Mix</th><th>Status</th><th></th></tr></thead><tbody>
      ${t.days.map(d => `<tr class="${d.set_id === today.set_id ? 'today' : ''}"><td class="nowrap">Day ${d.day}${d.set_id === today.set_id ? ' ' + badge('new', 'today') : ''}</td>
        <td><a href="#/set/${d.set_id}">${esc(d.title.split(':').slice(1).join(':').trim() || d.title)}</a></td><td>${d.question_count}</td>
        <td class="small">${TIERS.map(x => d.tiers[x] || 0).join('/')} · ${Object.entries(d.types).map(([k, v]) => v + ' ' + k).join(', ')}</td><td>${setStatus(attempts, d.set_id, ai)}</td>
        <td class="nowrap"><button class="btn small primary" data-start="${d.set_id}">▶ 15 min</button> <a class="btn small" href="#/set/${d.set_id}">Study</a> <a class="btn small" href="${esc(d.pdf)}" download="${esc(d.set_id)}.pdf">⬇ PDF</a></td></tr>`).join('')}
      </tbody></table></div></section>`;
    bindStart(app);
  }
  async function viewSet(id) {
    const [cat, st, attempts, ai] = await Promise.all([loadCatalog(), loadSet(id), myAttempts(), myAi()]);
    const mine = attempts.filter(a => a.set_id === id); const combined = st.kind === 'combined';
    const qs = st.questions.map(q => ({ ...q, set_id: st.set_id }));
    app.innerHTML = `<section class="card sess-head"><div class="muted small"><a href="#/topics">Topics</a> › ${combined ? `<a href="#/combined">Combined</a>` : `<a href="#/topic/${st.topic}">${esc(st.topic_name)}</a>`} › ${esc(st.label)}</div>
      <h1>${esc(st.title)}</h1><p class="muted">${st.question_count} questions · ${st.minutes} minutes · ${TIERS.map(t => `${st.tiers[t] || 0} ${t}`).join(', ')} · ${Object.entries(st.types).map(([k, v]) => v + ' ' + k).join(', ')}</p>
      <div class="row"><button class="btn primary" data-start="${st.set_id}">⏱ Take as a ${st.minutes}-minute interview</button><a class="btn" href="${esc(st.pdf)}" download="${esc(st.set_id)}.pdf">⬇ Download PDF</a></div>
      ${mine.length ? `<h3>My attempts at this set</h3><div class="tablewrap"><table class="tbl">${ATT_HEAD}<tbody>${mine.map(a => attemptRow(a, ai)).join('')}</tbody></table></div>` : `<p class="small muted">You haven't taken this set yet.</p>`}</section><div id="list"></div>`;
    const list = app.querySelector('#list');
    qs.forEach((q, i) => list.appendChild(questionCard(q, { number: i + 1, showSection: combined })));
    bindStart(app);
  }
  async function viewCombined() {
    const [cat, attempts, ai] = await Promise.all([loadCatalog(), myAttempts(), myAi()]);
    const off = dayOffset(cat); const today = istDate();
    const sched = []; for (let n = 0; n < 14; n++) if (isCombinedDay(cat, off + n)) sched.push({ date: plusDays(today, n), n, set: combinedFor(cat, off + n) });
    app.innerHTML = `<section class="card"><div class="muted small"><a href="#/topics">Topics</a> › Combined</div><h1>🎯 ${esc(cat.combined.name)}</h1>
      <p class="muted">${esc(cat.combined.blurb)} 12-15 questions across Java, Selenium, frameworks, TestNG, BDD, manual, lead scenarios, AI, CI/CD, Git, Jira, Docker/Kubernetes and API testing; 60-minute timer.</p>
      <h3>Schedule (next 2 weeks, IST)</h3><div class="tablewrap"><table class="tbl"><thead><tr><th>Date</th><th>Interview</th><th>Qs</th><th>Status</th><th></th></tr></thead><tbody>
      ${sched.map(x => `<tr class="${x.n === 0 ? 'today' : ''}"><td class="nowrap">${esc(fmtDate(x.date))}${x.n === 0 ? ' ' + badge('new', 'today') : x.n === 1 ? ' <span class="small muted">tomorrow</span>' : ''}</td>
        <td><a href="#/set/${x.set.set_id}">${esc(x.set.title)}</a></td><td>${x.set.question_count}</td><td>${setStatus(attempts, x.set.set_id, ai)}</td>
        <td class="nowrap">${x.n === 0 ? `<button class="btn small primary" data-start="${x.set.set_id}">▶ Start</button> ` : ''}<a class="btn small" href="${esc(x.set.pdf)}" download="${esc(x.set.set_id)}.pdf">⬇ PDF</a></td></tr>`).join('')}</tbody></table></div>
      <h3>All combined sets</h3><div class="sessgrid">${cat.combined.days.map(d => `<div class="sess card"><h3><a href="#/set/${d.set_id}">${esc(d.label)}</a></h3><div class="small">${esc(d.title.split(':').slice(1).join(':').trim())}</div>
        <div>${TIERS.map(t => d.tiers[t] ? badge(t, `${d.tiers[t]} ${t}`) : '').join(' ')}</div><div class="small muted">${(d.sections || []).map(s => esc(sectionName(cat, s))).join(' · ')}</div>
        <div class="row"><button class="btn small primary" data-start="${d.set_id}">▶ Start (practice)</button><a class="btn small" href="#/set/${d.set_id}">Study</a><a class="btn small" href="${esc(d.pdf)}" download="${esc(d.set_id)}.pdf">⬇ PDF</a></div></div>`).join('')}</div></section>`;
    bindStart(app);
  }
  async function viewHistory() {
    const [cat, attempts, ai] = await Promise.all([loadCatalog(), myAttempts(true), myAi(true)]);
    app.innerHTML = `<section class="card"><h1>Interview history</h1><p class="muted">Every interview you have taken, filterable by topic and interview type. Ratings marked 🤖 come from the Gemini AI evaluation.</p><div id="hist"></div></section>`;
    app.querySelector('#hist').appendChild(historyBlock(attempts, ai));
  }

  // ------------------------------------------------------------------ resume interview
  const SKILL_MAP = {
    java: [/\bcore java\b/i, /\bjava\b/i, /\bcollections\b/i, /\bjdk\b/i, /\bstreams?\b/i],
    selenium: [/\bselenium\b/i, /\bwebdriver\b/i, /\bselenium grid\b/i],
    frameworks: [/\bframeworks?\b/i, /page object/i, /\bpom\b/i, /design patterns?/i, /data[- ]driven/i, /keyword[- ]driven/i, /\bhybrid\b/i],
    testng: [/\btestng\b/i, /\bjunit\b/i],
    bdd: [/\bcucumber\b/i, /\bbdd\b/i, /\bgherkin\b/i, /\bspecflow\b/i],
    manual: [/manual testing/i, /test cases?/i, /regression/i, /\buat\b/i, /functional testing/i, /test plan/i, /exploratory/i],
    lead: [/\blead\b/i, /\bmanag(er|ed|ing)\b/i, /\bmentor/i, /team of \d+/i, /stakeholder/i, /estimation/i, /test strategy/i],
    ai: [/\bai\b/i, /machine learning/i, /\bllm/i, /gen ?ai/i, /copilot/i, /chatgpt/i, /self[- ]healing/i, /applitools/i],
    jenkins: [/\bjenkins\b/i, /ci\s*\/\s*cd/i, /github actions/i, /gitlab ci/i, /azure devops/i, /\bbamboo\b/i],
    git: [/\bgit\b/i, /\bgithub\b/i, /\bgitlab\b/i, /\bbitbucket\b/i],
    jira: [/\bjira\b/i, /\bconfluence\b/i, /\bxray\b/i, /\bzephyr\b/i, /testrail/i, /\bscrum\b/i, /\bagile\b/i],
    docker: [/\bdocker\b/i, /\bkubernetes\b/i, /\bk8s\b/i, /\bcontainers?\b/i, /\bhelm\b/i],
    webauto: [/web automation/i, /cross[- ]browser/i, /\bplaywright\b/i, /\bcypress\b/i, /ui automation/i, /\bresponsive\b/i],
    api: [/\bapis?\b/i, /rest ?assured/i, /\bpostman\b/i, /\bsoap\b/i, /graphql/i, /swagger/i, /\bkarate\b/i, /\bnewman\b/i, /microservices?/i],
  };
  function detectProfile(text) {
    const sections = []; const skills = new Set();
    for (const [sec, res] of Object.entries(SKILL_MAP)) {
      let hits = 0; for (const re of res) { const m = text.match(new RegExp(re.source, 'gi')); if (m) { hits += m.length; skills.add(m[0].replace(/\s+/g, ' ').trim()); } }
      if (hits) sections.push({ id: sec, hits });
    }
    sections.sort((a, b) => b.hits - a.hits);
    let years = null; for (const m of text.matchAll(/(\d{1,2}(?:\.\d)?)\s*\+?\s*(?:years|yrs)/gi)) { const v = parseFloat(m[1]); if (v <= 40 && (years == null || v > years)) years = v; }
    return { sections, skills: [...skills].slice(0, 40), years };
  }
  const loadScript = (src) => new Promise((ok, bad) => { if (document.querySelector(`script[src="${src}"]`)) return ok(); const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => bad(new Error('Could not load ' + src)); document.head.appendChild(s); });
  async function extractResumeText(file) {
    const name = file.name.toLowerCase();
    if (name.endsWith('.txt') || file.type === 'text/plain') return await file.text();
    if (name.endsWith('.pdf')) {
      await loadScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js');
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
      const pdf = await window.pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise; let out = '';
      for (let i = 1; i <= Math.min(pdf.numPages, 15); i++) { const c = await (await pdf.getPage(i)).getTextContent(); out += c.items.map(it => it.str + (it.hasEOL ? '\n' : ' ')).join('') + '\n'; }
      return out;
    }
    if (name.endsWith('.docx')) {
      await loadScript('https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.8.0/mammoth.browser.min.js');
      return (await window.mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })).value;
    }
    throw new Error('Please upload a PDF, DOCX or TXT file.');
  }
  async function bankQuestionsFor(cat, sectionIds, count) {
    const topics = cat.topics.filter(t => sectionIds.includes(t.id));
    const pools = await Promise.all(topics.map(async t => shuffle((await Promise.all(t.days.map(d => loadSet(d.set_id)))).flatMap(st => st.questions))));
    const want = { easy: 0.2, moderate: 0.35, difficult: 0.25, tricky: 0.2 }; const out = []; const tierCount = {};
    for (let round = 0; out.length < count && pools.some(p => p.length); round++) {
      for (const pool of pools) {
        if (out.length >= count || !pool.length) continue;
        const i = pool.findIndex(q => (tierCount[q.tier] || 0) < Math.ceil(want[q.tier] * count)); const q = pool.splice(i < 0 ? 0 : i, 1)[0];
        tierCount[q.tier] = (tierCount[q.tier] || 0) + 1; out.push(q);
      }
    }
    return out.sort((a, b) => TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier));
  }
  async function viewResume() {
    const cat = await loadCatalog(); let text = ''; let prof = null;
    const topics = cat.topics.slice().sort((a, b) => a.order - b.order);
    app.innerHTML = `<section class="card"><h1>📄 Interview from my resume</h1>
      <p class="muted">Upload your resume (PDF, DOCX or TXT). The text is extracted <b>in your browser</b>; the app detects your major skills and years of experience, then builds an interview around them. The resume text is sent once to the AI generator (never stored); only the detected skills and years are saved with the interview, in your private account.</p>
      <label class="dropzone"><input type="file" id="rfile" accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"><span>Choose a resume file…</span></label>
      <div id="rstatus" class="small muted"></div>
      <div id="rprofile" hidden>
        <h3>Detected profile</h3>
        <div class="row"><label>Years of experience <input type="number" id="ryears" min="0" max="40" step="0.5" style="width:6em"></label>
          <label>Questions <select id="rcount">${[8, 10, 12, 15].map(n => `<option ${n === 12 ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div>
        <div class="small muted">Skills found: <span id="rskills"></span></div>
        <h4>Focus topics <span class="muted small">(pre-selected from your resume; adjust as you like)</span></h4>
        <div class="chips selectable" id="rsecs">${topics.map(t => `<label class="chip"><input type="checkbox" value="${t.id}"> ${esc(t.icon)} ${esc(t.name)} <span class="muted small" data-hits="${t.id}"></span></label>`).join('')}</div>
        <div class="row"><button class="btn primary" id="rgen">✨ Generate with Gemini AI</button><button class="btn" id="rbank">Build from question bank</button><span id="rnote" class="small muted"></span></div>
      </div></section>`;
    const st = app.querySelector('#rstatus');
    app.querySelector('#rfile').onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      if (f.size > 5 * 1024 * 1024) { st.textContent = 'That file is larger than 5 MB.'; return; }
      st.textContent = 'Reading ' + f.name + '…';
      try { text = (await extractResumeText(f)).replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim(); }
      catch (err) { st.textContent = 'Could not read the file: ' + err.message; return; }
      if (text.length < 200) { st.textContent = `Only ${text.length} characters of text were found. If this is a scanned PDF, upload a DOCX or TXT version instead.`; return; }
      prof = detectProfile(text);
      st.textContent = `Extracted ${text.length.toLocaleString()} characters from ${f.name}.`;
      app.querySelector('#rprofile').hidden = false;
      app.querySelector('#ryears').value = prof.years ?? '';
      app.querySelector('#rskills').textContent = prof.skills.join(', ') || 'none recognised';
      const top = prof.sections.slice(0, 6).map(s => s.id);
      app.querySelectorAll('#rsecs input').forEach(i => { i.checked = top.includes(i.value); const h = prof.sections.find(s => s.id === i.value); app.querySelector(`[data-hits="${i.value}"]`).textContent = h ? `(${h.hits})` : ''; });
    };
    const chosen = () => [...app.querySelectorAll('#rsecs input:checked')].map(i => i.value);
    const years = () => { const v = parseFloat(app.querySelector('#ryears').value); return isNaN(v) ? null : v; };
    const count = () => +app.querySelector('#rcount').value;
    const note = app.querySelector('#rnote');
    const create = async (fields) => { const a = await Data.createAttempt({ status: 'in_progress', mode: 'resume', interview_type: 'resume', time_limit_minutes: count() > 12 ? 75 : 60, ...fields }); S.attempts = null; text = ''; location.hash = '#/attempt/' + a.id; };
    const bank = async () => {
      const secs = chosen(); if (!secs.length) { note.textContent = 'Pick at least one focus topic.'; return; }
      const qs = await bankQuestionsFor(cat, secs, count());
      await create({ title: `Resume interview (bank): ${secs.slice(0, 4).map(s => sectionName(cat, s)).join(', ')}${secs.length > 4 ? '…' : ''}`,
        question_keys: qs.map(q => q.key), resume_profile: { source: 'bank', years: years(), skills: prof ? prof.skills : [], sections: secs } });
    };
    app.querySelector('#rbank').onclick = async (e) => { e.target.disabled = true; try { await bank(); } catch (err) { note.textContent = 'Could not start: ' + err.message; } finally { e.target.disabled = false; } };
    app.querySelector('#rgen').onclick = async (e) => {
      const b = e.target; b.disabled = true; note.textContent = 'Gemini is reading your resume and writing questions (≈20-40 s)…';
      try {
        const secs = chosen();
        const r = await Data.generateInterview({ resume_text: text, detected_skills: [...(prof ? prof.skills : []), ...secs.map(s => sectionName(cat, s))], years: years(), count: count() });
        const p = r.profile || {};
        await create({ title: `Resume interview: ${p.headline || (p.years_experience || years() || '') + ' yrs'}`.slice(0, 120), question_keys: r.questions.map(q => q.key), questions: r.questions,
          resume_profile: { source: 'gemini', model: r.model, years: p.years_experience ?? years(), skills: (p.skills || []).slice(0, 30), domains: p.domains || [], sections: p.focus_sections || secs } });
      } catch (err) {
        if (err.code === 'not_configured') note.innerHTML = '⚠ Gemini is not configured yet (the GEMINI_API_KEY secret is missing). Use <b>Build from question bank</b>; it uses the same detected topics.';
        else if (err.code === 'daily_cap') note.textContent = '⚠ ' + err.message + ' You can still build one from the question bank.';
        else note.textContent = '⚠ Could not generate: ' + err.message;
      } finally { b.disabled = false; }
    };
  }

  // Questions-only PDF (used for resume interviews, which have no pre-rendered PDF).
  function questionsPdf(title, qs) {
    if (!window.jspdf) return null;
    const { jsPDF } = window.jspdf; const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 40; let y = M;
    const write = (text, { size = 10, bold = false, color = [30, 35, 50], gap = 4, font = 'helvetica' } = {}) => {
      doc.setFont(font, bold ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor(...color);
      for (const ln of doc.splitTextToSize(String(text ?? ''), W - 2 * M)) { if (y > H - M) { doc.addPage(); y = M; } doc.text(ln, M, y); y += size * 1.3; }
      y += gap;
    };
    write(title, { size: 16, bold: true, color: [11, 61, 145] }); write(`${qs.length} questions`, { size: 9, color: [100, 100, 100] });
    qs.forEach((q, i) => {
      y += 6; write(`Q${i + 1}. [${q.tier} · ${q.type}] ${q.section ? sectionName(S.catalog, q.section) + ' · ' : ''}${q.topic}`, { size: 11, bold: true, color: [11, 61, 145] });
      write(q.question); write('Interview answer:', { bold: true, size: 9.5, gap: 1 }); write(q.interview_answer, { size: 9.5 });
      if (q.explanation) { write('Explanation:', { bold: true, size: 9.5, gap: 1 }); write(q.explanation, { size: 9.5 }); }
      if (q.solution_code) { write('Solution:', { bold: true, size: 9.5, gap: 1 }); write(q.solution_code, { size: 8, font: 'courier' }); }
    });
    return URL.createObjectURL(doc.output('blob'));
  }
  async function setPdfLink(attempt, qs) {
    if (attempt.set_id) return { href: `pdf/sets/${attempt.set_id}.pdf`, name: attempt.set_id + '.pdf' };
    if (attempt.bank_session_id) { const idx = await loadIndex(); const s = idx.sessions.find(x => x.id === attempt.bank_session_id); if (s) return { href: s.pdf, name: 'java-qa-' + s.id + '.pdf' }; }
    const u = questionsPdf(attempt.title || 'Interview questions', qs); return u ? { href: u, name: 'interview-questions.pdf' } : null;
  }

  // ------------------------------------------------------------------ router
  async function route() {
    clearInterval(timerHandle);
    let hash = location.hash || '#/';
    if (/^#(access_token|error|type=)/.test(hash) || /[#&]error_description=/.test(hash)) {
      const p = new URLSearchParams(hash.slice(1));
      if (p.get('error_description')) toast(p.get('error_description').replace(/\+/g, ' '), 'bad');
      history.replaceState(null, '', location.pathname + location.search + (p.get('type') === 'recovery' ? '#/reset' : '#/'));
      hash = location.hash;
    }
    const [path, qs] = hash.slice(1).split('?'); const params = new URLSearchParams(qs || ''); const parts = path.split('/').filter(Boolean);
    renderNav();
    if (!S.user) { if (parts[0] !== 'login') history.replaceState(null, '', '#/login'); return viewLogin(); }
    window.scrollTo(0, 0);
    try {
      if (!parts.length) return await viewDashboard();
      if (parts[0] === 'login') { location.hash = '#/'; return; }
      if (parts[0] === 'reset') return viewSetPassword();
      if (parts[0] === 'bank') return await viewBank();
      if (parts[0] === 'session') return await viewSession(parts[1]);
      if (parts[0] === 'practice') return await viewPractice(params);
      if (parts[0] === 'attempt') return await viewAttempt(parts[1]);
      if (parts[0] === 'topics') return await viewTopics();
      if (parts[0] === 'topic') return await viewTopic(parts[1]);
      if (parts[0] === 'set') return await viewSet(parts[1]);
      if (parts[0] === 'combined') return await viewCombined();
      if (parts[0] === 'resume') return await viewResume();
      if (parts[0] === 'history') return await viewHistory();
      app.innerHTML = '<section class="card"><h2>Not found</h2><a href="#/">Dashboard</a></section>';
    } catch (err) {
      console.error(err);
      app.innerHTML = `<section class="card"><h2>Something went wrong</h2><pre class="run-output bad">${esc(err.message || err)}</pre><a href="#/">Dashboard</a></section>`;
    }
  }

  async function boot() {
    S.user = await Data.user();
    let last = S.user && S.user.id;
    Data.onAuthChange((u) => { S.user = u; S.attempts = null; S.ai = null; if ((u && u.id) !== last) { last = u && u.id; route(); } });
    window.addEventListener('hashchange', route);
    route();
  }
  boot();
})();
