// Supabase Edge Function: evaluate-interview
// POST { attempt_id: uuid, question_key?: string, dry_run?: boolean }  (Authorization: Bearer <user JWT>)
//  - verify_jwt = true (gateway) AND the user is re-checked here with auth.getUser().
//  - the attempt + answers are loaded with the USER's JWT, so row level security applies.
//  - the question bank (model answers) is read from the public static JSON on GitHub Pages.
//  - Gemini is called with GEMINI_API_KEY from the function secrets (never sent to the browser).
//  - results are stored in public.ai_evaluations (service role insert, after ownership was proven).
import { createClient } from "jsr:@supabase/supabase-js@2";

const BANK_URL = "https://meera-cmd.github.io/java-qa-interview-prep/data/";
const DEFAULT_MODELS = [
  "gemini-3.5-flash-lite", // current replacement for the retired 2.5 Flash on new API keys
  "gemini-3.8-flash",
  "gemini-3.1-flash-lite",
  "gemini-4-hydrogen",
  "gemini-flash-latest",
  "gemini-2.5-flash",
  "gemini-2.0-flash",
];
const modelsToTry = () => {
  const preferred = (Deno.env.get("GEMINI_MODEL") || "").trim();
  return [...new Set([preferred, ...DEFAULT_MODELS].filter(Boolean))];
};
const DAILY_CAP = 20;
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const clip = (s: unknown, n: number) => { const t = String(s ?? ""); return t.length > n ? t.slice(0, n) + "\n…[truncated]" : t; };

const SYSTEM = `You are a strict senior interviewer at a product company, hiring a Lead Automation Test Engineer / SDET lead with 7-10 years of experience.
The interview can cover any of: core Java, Selenium WebDriver with Java (including XPath/CSS locators), automation framework design and patterns, TestNG, BDD/Cucumber, manual testing and test design, lead-level scenarios (strategy, stakeholders, people), AI in test automation, Jenkins/CI-CD, Git, Jira/test management, Docker/Kubernetes, web automation scenarios, and API testing with Postman/RestAssured.
Judge each answer against the model answer, but accept correct alternatives. Be demanding: a lead must show depth (trade-offs, edge cases, real-world experience, risk thinking, leadership and communication), not just textbook definitions.
Scoring per question, 0-10: 0 = blank or wrong, 3 = major gaps, 5 = partially correct, 7 = solid but missing depth, 9-10 = what a strong lead would say. A blank answer scores 0.
For coding questions use the provided test result ("passed", "failed", "error", "ran" or "not run") and the code itself: passing tests alone is not a 10; judge correctness, edge cases, complexity and style.
For locator questions the candidate's locator was evaluated in the browser against the HTML ("matched" = it selected exactly the target element, "mismatch" = it did not, "invalid" = syntax error); judge robustness too (no absolute paths or indexes, stable attributes, exact text matching).
Calibrate overall_rating (0-5, one decimal) from tier-weighted scores (difficult and tricky count more) and selection_probability (0-100 integer) as the realistic chance of clearing a lead automation interview round at a good company.
weak_topics must be specific topics with concrete study pointers (what to read or practise). Write all feedback addressed to the candidate in second person. Keep each feedback field to 1-3 sentences. Output JSON only.`;

const STR = { type: "STRING" };
const STR_ARR = { type: "ARRAY", items: STR };
const SCHEMA = {
  type: "OBJECT",
  properties: {
    questions: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          question_key: STR, score: { type: "NUMBER" }, what_was_good: STR, what_was_missing_or_incorrect: STR, ideal_answer_adds: STR,
        },
        required: ["question_key", "score", "what_was_good", "what_was_missing_or_incorrect", "ideal_answer_adds"],
      },
    },
    overall_rating: { type: "NUMBER" },
    selection_probability: { type: "INTEGER" },
    strong_topics: STR_ARR,
    weak_topics: { type: "ARRAY", items: { type: "OBJECT", properties: { topic: STR, study: STR }, required: ["topic", "study"] } },
    summary: STR,
  },
  required: ["questions", "overall_rating", "selection_probability", "strong_topics", "weak_topics", "summary"],
};

async function callGemini(apiKey: string, prompt: string) {
  let lastStatus = 0, lastDetail = "";
  const tried: string[] = [];
  for (const model of modelsToTry()) {
    for (const withThinking of [true, false]) {
      const generationConfig: Record<string, unknown> = {
        responseMimeType: "application/json",
        responseSchema: SCHEMA,
        temperature: 0.2,
      };
      if (withThinking) generationConfig.thinkingConfig = { thinkingLevel: "MINIMAL" };
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM }] },
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig,
        }),
      });
      lastStatus = res.status;
      tried.push(`${model}${withThinking ? "" : " (no thinkingConfig)"}:${res.status}`);
      if (res.status === 404) break; // model missing: try the next one
      if (res.status === 400 && withThinking) { lastDetail = clip(await res.text(), 300); continue; }
      if (!res.ok) { lastDetail = clip(await res.text(), 300); return { ok: false as const, status: res.status, detail: lastDetail, tried }; }
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts
        ?.filter((p: { thought?: boolean }) => !p.thought)
        ?.map((p: { text?: string }) => p.text ?? "").join("") ?? "";
      try { return { ok: true as const, model, result: JSON.parse(text) }; }
      catch { return { ok: false as const, status: 502, detail: "Gemini returned malformed JSON", tried }; }
    }
  }
  return { ok: false as const, status: lastStatus || 404, detail: lastDetail || "No Gemini model available", tried };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed", message: "Use POST." });

  const authHeader = req.headers.get("Authorization") ?? "";
  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const userSb = createClient(url, anon, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false } });
  const { data: u, error: uerr } = await userSb.auth.getUser(authHeader.replace(/^Bearer\s+/i, ""));
  if (uerr || !u?.user) return json(401, { error: "unauthorized", message: "Please sign in again." });
  const uid = u.user.id;

  const apiKey = Deno.env.get("GEMINI_API_KEY");
  const notConfigured = () => json(503, { error: "not_configured", message: "AI evaluation not configured yet. The site owner needs to add the GEMINI_API_KEY secret." });

  let body: { attempt_id?: string; question_key?: string; dry_run?: boolean };
  try { body = await req.json(); } catch { return json(400, { error: "bad_request", message: "Invalid JSON body." }); }
  const attemptId = body.attempt_id;
  const onlyKey = body.question_key;
  if (!attemptId || !/^[0-9a-f-]{36}$/i.test(attemptId)) return json(400, { error: "bad_request", message: "attempt_id is required." });
  if (!apiKey && !body.dry_run) return notConfigured();

  // RLS applies: these return nothing unless the attempt belongs to the caller.
  const { data: attempt } = await userSb.from("attempts").select("*").eq("id", attemptId).maybeSingle();
  if (!attempt) return json(404, { error: "not_found", message: "Interview not found." });
  const { data: answers } = await userSb.from("answers").select("*").eq("attempt_id", attemptId);
  const ansBy = new Map((answers ?? []).map((a: { question_key: string }) => [a.question_key, a]));

  let keys: string[] = attempt.question_keys ?? [];
  if (onlyKey) { if (!keys.includes(onlyKey)) return json(400, { error: "bad_request", message: "Question is not part of this interview." }); keys = [onlyKey]; }

  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count } = await admin.from("ai_evaluations").select("id", { count: "exact", head: true }).eq("user_id", uid).gte("created_at", since);
  if ((count ?? 0) >= DAILY_CAP) return json(429, { error: "daily_cap", message: `Daily limit of ${DAILY_CAP} AI evaluations reached. Try again tomorrow.` });

  // Question bank: static JSON on GitHub Pages ("setid:n" -> data/sets/<setid>.json, legacy "NN-n" -> data/session-NN.json),
  // or questions generated for this attempt (resume / custom interviews) stored in the user's own attempts.questions.
  const files = new Map<string, Record<string, unknown>[]>();
  const embedded: Record<string, unknown>[] = Array.isArray(attempt.questions) ? attempt.questions : [];
  const qs: Record<string, unknown>[] = [];
  for (const k of keys) {
    let q = embedded.find((x) => x.key === k);
    if (!q) {
      const file = k.includes(":") ? `sets/${k.split(":")[0]}.json` : `session-${k.split("-")[0]}.json`;
      if (!/^[a-z0-9/_.-]+$/i.test(file)) continue;
      if (!files.has(file)) {
        const r = await fetch(`${BANK_URL}${file}`);
        files.set(file, r.ok ? ((await r.json()).questions ?? []) : []);
      }
      q = files.get(file)!.find((x) => x.key === k);
    }
    if (q) qs.push(q);
  }
  if (!qs.length) return json(400, { error: "bad_request", message: "No questions found for this interview." });
  if (!qs.some((q) => { const a = ansBy.get(q.key as string) as Record<string, unknown> | undefined; return a && (a.answer_text || a.code); })) {
    return json(400, { error: "nothing_to_evaluate", message: "Answer at least one question (text or code) before asking for an evaluation." });
  }

  const blocks = qs.map((q, i) => {
    const a = (ansBy.get(q.key as string) ?? {}) as Record<string, unknown>;
    const isCoding = q.type === "coding";
    const isLocator = q.type === "locator";
    return `### Question ${i + 1} (question_key: ${q.key})
Section: ${q.section ?? q.topic ?? ""} | Tier: ${q.tier} | Type: ${q.type} | Topic: ${q.topic}
QUESTION: ${clip(q.question, 1500)}
${isLocator ? `HTML UNDER TEST:\n${clip(q.html, 2500)}\nEXAMPLE GOOD LOCATORS: ${clip((q.model_locators as string[] | undefined)?.join("  |  "), 600)}\n` : ""}MODEL INTERVIEW ANSWER: ${clip(q.interview_answer, 1800)}
${q.solution_code ? `MODEL SOLUTION / DEMO CODE: ${clip(q.solution_code, 2500)}\n` : ""}CANDIDATE ANSWER: ${a.answer_text ? clip(a.answer_text, 3000) : "(blank)"}
${isCoding || isLocator || a.code ? `CANDIDATE ${isLocator ? "LOCATOR" : "CODE"}: ${a.code ? clip(a.code, 4000) : "(none)"}\n${isLocator ? "LOCATOR CHECK" : "CODE TEST RESULT"}: ${a.run_status ?? "not run"}` : ""}
CANDIDATE SELF-MARK: ${a.self_mark ?? "none"}`;
  });
  const kind = ({ topic_15: "15-minute topic interview", combined_60: "1-hour combined interview", resume: "resume-based interview", java_session: "Java interview" } as Record<string, string>)[attempt.interview_type] ?? "mock interview";
  const prompt = `Evaluate this ${kind}${attempt.topic ? ` (topic: ${attempt.topic})` : ""}${onlyKey ? " (single question)" : ""}. Return one entry in "questions" for EVERY question below, using the same question_key.\n\n${blocks.join("\n\n")}`;

  // dry_run: runs every check (auth, ownership via RLS, daily cap, question bank, prompt build) but never calls Gemini.
  if (body.dry_run) return json(200, { dry_run: true, key_configured: !!apiKey, questions: qs.map((q) => q.key), prompt_chars: prompt.length, used_last_24h: count ?? 0, daily_cap: DAILY_CAP });
  if (!apiKey) return notConfigured();
  const g = await callGemini(apiKey, prompt);
  if (!g.ok) {
    if (g.status === 429) return json(429, { error: "rate_limited", message: "Gemini's free-tier rate limit was hit. Wait a minute and try again." });
    if (g.status === 400 || g.status === 403) return json(502, { error: "gemini_key_rejected", message: "Gemini rejected the request (check that GEMINI_API_KEY is valid and the Generative Language API is enabled)." });
    if (g.status === 503) return json(503, { error: "gemini_busy", message: "Gemini is overloaded right now. Try again in a minute." });
    const tried = (g as { tried?: string[] }).tried?.join(", ") || "";
    return json(502, { error: "gemini_error", message: `AI evaluation failed (${g.status}). Try again shortly.` + (tried ? " Tried: " + tried : "") });
  }

  const r = g.result;
  const clamp = (n: unknown, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number(n) || 0));
  r.questions = (r.questions ?? []).filter((x: { question_key: string }) => keys.includes(x.question_key))
    .map((x: Record<string, unknown>) => ({ ...x, score: Math.round(clamp(x.score, 0, 10) * 10) / 10 }));
  const row = {
    user_id: uid, attempt_id: attemptId, scope: onlyKey ? "question" : "attempt", question_key: onlyKey ?? null, model: g.model,
    overall_rating: Math.round(clamp(r.overall_rating, 0, 5) * 10) / 10,
    selection_probability: Math.round(clamp(r.selection_probability, 0, 100)),
    strong_topics: Array.isArray(r.strong_topics) ? r.strong_topics.slice(0, 12) : [],
    weak_topics: Array.isArray(r.weak_topics) ? r.weak_topics.slice(0, 12) : [],
    summary: String(r.summary ?? ""), result: r,
  };
  const { data: saved, error: ierr } = await admin.from("ai_evaluations").insert(row).select().single();
  if (ierr) return json(500, { error: "save_failed", message: "Evaluation was generated but could not be saved: " + ierr.message });
  return json(200, { evaluation: saved, remaining_today: DAILY_CAP - (count ?? 0) - 1 });
});
