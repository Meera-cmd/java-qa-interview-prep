/*
 * JavaRunner - compiles and runs Java 17 code with the public Judge0 CE instance
 * (https://ce.judge0.com, language 91 = "Java (JDK 17.0.6)"). No API key needed; CORS is open.
 *
 * Judge0 compiles a single file named Main.java, so buildProgram() merges several sources:
 *   - collects and de-duplicates all import lines (they must come first in a compilation unit)
 *   - drops `package` lines
 *   - removes `public` from top-level type declarations (only one public type per file allowed)
 *   - appends `public class Main` whose main() calls each requested main class in turn
 */
(function (root) {
  const ENDPOINT = (root.APP_CONFIG && root.APP_CONFIG.JUDGE0_URL) || 'https://ce.judge0.com';
  const LANGUAGE_ID = 91;

  function buildProgram(sources, mainClasses, jvmArgs) {
    const imports = [];
    const bodies = [];
    for (const src of sources) {
      if (!src) continue;
      const lines = src.replace(/\r\n/g, '\n').split('\n');
      const kept = [];
      for (const line of lines) {
        const m = line.match(/^\s*import\s+(static\s+)?[\w.]+(\.\*)?\s*;\s*$/);
        if (m) { const imp = line.trim(); if (!imports.includes(imp)) imports.push(imp); continue; }
        if (/^\s*package\s+[\w.]+\s*;\s*$/.test(line)) continue;
        kept.push(line);
      }
      let body = kept.join('\n');
      // top-level (column 0) public types -> package-private
      body = body.replace(/^public\s+((?:(?:final|abstract|sealed|non-sealed|strictfp)\s+)*)(class|interface|enum|record|@interface)\b/gm, '$1$2');
      bodies.push(body);
    }
    const banner = (c) => (mainClasses.length > 1 ? `        System.out.println("===== ${c} =====");\n` : '');
    let calls;
    if (jvmArgs && jvmArgs.length) {
      // JVM flags (e.g. -Xmx32m) cannot be passed to Judge0's JVM, so Main starts a child JVM with them.
      const flags = jvmArgs.map(a => JSON.stringify(a)).join(', ');
      calls = (mainClasses || []).map(c => banner(c) +
        `        { Process p = new ProcessBuilder(System.getProperty("java.home") + "/bin/java", ${flags}, "-cp", System.getProperty("java.class.path"), "${c}").inheritIO().start();\n` +
        `          int rc = p.waitFor(); if (rc != 0) System.exit(rc); }`).join('\n');
    } else {
      calls = (mainClasses || []).map(c => banner(c) + `        ${c}.main(args);`).join('\n');
    }
    const main = `\npublic class Main {\n    public static void main(String[] args) throws Exception {\n${calls}\n    }\n}\n`;
    return imports.join('\n') + '\n\n' + bodies.join('\n\n') + main;
  }

  // UTF-8 safe base64
  const b64enc = (s) => typeof Buffer !== 'undefined' ? Buffer.from(s, 'utf8').toString('base64')
    : btoa(String.fromCharCode(...new TextEncoder().encode(s)));
  const b64dec = (s) => !s ? '' : (typeof Buffer !== 'undefined' ? Buffer.from(s, 'base64').toString('utf8')
    : new TextDecoder().decode(Uint8Array.from(atob(s), c => c.charCodeAt(0))));

  async function run(sources, mainClasses, opts = {}) {
    const program = buildProgram(sources, mainClasses, opts.jvmArgs);
    const payload = {
      language_id: LANGUAGE_ID,
      source_code: b64enc(program),
      stdin: b64enc(opts.stdin || ''),
      cpu_time_limit: 10, wall_time_limit: 20, memory_limit: 256000, max_file_size: opts.maxFileSizeKb || 20480,
    };
    const f = opts.fetch || root.fetch.bind(root);
    let res = await f(`${ENDPOINT}/submissions?base64_encoded=true&wait=true`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    });
    if (!res.ok && res.status !== 201) throw new Error(`Judge0 HTTP ${res.status}: ${await res.text()}`);
    let r = await res.json();
    // If the instance answered asynchronously, poll the token.
    for (let i = 0; r.token && (!r.status || r.status.id <= 2) && i < 30; i++) {
      await new Promise(ok => setTimeout(ok, 1000));
      res = await f(`${ENDPOINT}/submissions/${r.token}?base64_encoded=true`);
      r = await res.json();
    }
    return {
      status: r.status ? r.status.description : 'Unknown',
      statusId: r.status ? r.status.id : 0,
      stdout: b64dec(r.stdout), stderr: b64dec(r.stderr),
      compile: b64dec(r.compile_output), message: b64dec(r.message),
      time: r.time, memory: r.memory, program,
    };
  }

  const api = { buildProgram, run, ENDPOINT, LANGUAGE_ID };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.JavaRunner = api;
})(typeof window !== 'undefined' ? window : globalThis);
