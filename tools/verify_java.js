#!/usr/bin/env node
/*
 * verify_java.js - compiles and runs every runnable question in data/sets/*.json LOCALLY (JDK 17 on PATH),
 * using the exact same source-merging logic the browser uses for Judge0 (js/runner.js buildProgram).
 *   node tools/verify_java.js [set-id-prefix]
 * Checks: model solution + harness prints "ALL TESTS PASSED"; demos exit 0; starter skeleton + harness compiles.
 */
const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');
const { buildProgram } = require('../js/runner.js');
const dir = path.join(__dirname, '..', 'data', 'sets');
const only = process.argv[2] || '';
let ok = 0, bad = 0;
function compileRun(src, run = true) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'jv-'));
  fs.writeFileSync(path.join(d, 'Main.java'), src);
  try {
    execFileSync('javac', ['-nowarn', '-d', d, path.join(d, 'Main.java')], { stdio: 'pipe' });
    if (!run) return { ok: true, out: '' };
    const out = execFileSync('java', ['-cp', d, 'Main'], { stdio: 'pipe', timeout: 30000 }).toString();
    return { ok: true, out };
  } catch (e) {
    return { ok: false, out: (e.stdout || '').toString() + (e.stderr || '').toString() + (e.message || '') };
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
}
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json') && f.startsWith(only)).sort()) {
  const s = JSON.parse(fs.readFileSync(path.join(dir, f)));
  for (const q of s.questions.filter(q => q.runnable)) {
    const srcs = q.test_harness ? [q.solution_code, q.test_harness] : [q.solution_code];
    const r = compileRun(buildProgram(srcs, q.main_classes));
    const pass = r.ok && (!q.test_harness || /ALL TESTS PASSED/.test(r.out));
    let starterOk = true;
    if (pass && q.starter_code && q.test_harness) starterOk = compileRun(buildProgram([q.starter_code, q.test_harness], q.main_classes), false).ok;
    if (pass && starterOk) { ok++; console.log('PASS', q.key, q.test_harness ? '(tests)' : '(demo)'); }
    else { bad++; console.log('FAIL', q.key, starterOk ? '' : '(starter does not compile)', '\n' + r.out.slice(0, 1500)); }
  }
}
console.log(`\n${ok} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
