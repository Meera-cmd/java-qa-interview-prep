/*
 * Data layer. ALL per-user data (attempts, answers, code, marks, scores, ratings, analyses)
 * goes through this module and is stored in Supabase Postgres behind Row Level Security
 * (user_id = auth.uid()). Nothing personal is ever written to the public GitHub repo.
 *
 * If Supabase is not configured (placeholders in js/config.js), a LocalBackend keeps data in this
 * browser's localStorage so the app still works as a preview.
 */
(function () {
  const cfg = window.APP_CONFIG || {};
  const configured = cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY && !/YOUR_|PLACEHOLDER/i.test(cfg.SUPABASE_URL + cfg.SUPABASE_ANON_KEY);

  // ------------------------------------------------------------ Supabase backend
  class SupabaseBackend {
    constructor() {
      this.kind = 'supabase';
      this.sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      });
    }
    async user() { const { data } = await this.sb.auth.getSession(); return data.session ? data.session.user : null; }
    onAuthChange(cb) { this.sb.auth.onAuthStateChange((_e, s) => cb(s ? s.user : null)); }
    async signUp(email, password) {
      const { data, error } = await this.sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } });
      if (error) throw error;
      return { needsConfirmation: !data.session, user: data.user };
    }
    async signIn(email, password) { const { error } = await this.sb.auth.signInWithPassword({ email, password }); if (error) throw error; }
    async signInWithGoogle() {
      const { error } = await this.sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } });
      if (error) throw error;
    }
    async resetPassword(email) {
      const { error } = await this.sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname + '#/reset' });
      if (error) throw error;
    }
    async updatePassword(pw) { const { error } = await this.sb.auth.updateUser({ password: pw }); if (error) throw error; }
    async signOut() { await this.sb.auth.signOut(); }

    async listAttempts() {
      const { data, error } = await this.sb.from('attempts').select('*').order('started_at', { ascending: false });
      if (error) throw error; return data;
    }
    async getAttempt(id) {
      const [a, b] = await Promise.all([
        this.sb.from('attempts').select('*').eq('id', id).maybeSingle(),
        this.sb.from('answers').select('*').eq('attempt_id', id),
      ]);
      if (a.error) throw a.error; if (b.error) throw b.error;
      return a.data ? { attempt: a.data, answers: b.data } : null;
    }
    async createAttempt(fields) {
      const { data, error } = await this.sb.from('attempts').insert(fields).select().single();
      if (error) throw error; return data;
    }
    async updateAttempt(id, patch) {
      const { data, error } = await this.sb.from('attempts').update(patch).eq('id', id).select().single();
      if (error) throw error; return data;
    }
    async deleteAttempt(id) { const { error } = await this.sb.from('attempts').delete().eq('id', id); if (error) throw error; }
    async listAiEvaluations(attemptId) {
      let q = this.sb.from('ai_evaluations').select('*').order('created_at', { ascending: false });
      if (attemptId) q = q.eq('attempt_id', attemptId);
      const { data, error } = await q; if (error) throw error; return data;
    }
    async evaluate(attemptId, questionKey) {
      const { data, error } = await this.sb.functions.invoke('evaluate-interview', { body: { attempt_id: attemptId, question_key: questionKey || undefined } });
      if (error) {
        let msg = error.message, code = '';
        try { const j = await error.context.json(); msg = j.message || j.error || msg; code = j.error || ''; } catch (_) {}
        const e = new Error(msg); e.code = code; throw e;
      }
      return data;
    }
    // Resume-based interview via the generate-interview Edge Function (Gemini). The resume text is sent once
    // for generation and is never stored by the function.
    async generateInterview(payload) {
      const { data, error } = await this.sb.functions.invoke('generate-interview', { body: payload });
      if (error) {
        let msg = error.message, code = '';
        try { const j = await error.context.json(); msg = j.message || j.error || msg; code = j.error || ''; } catch (_) {}
        const e = new Error(msg); e.code = code; throw e;
      }
      return data;
    }
    async upsertAnswer(attemptId, questionKey, patch) {
      const row = { attempt_id: attemptId, question_key: questionKey, ...patch };
      const { data, error } = await this.sb.from('answers').upsert(row, { onConflict: 'attempt_id,question_key' }).select().single();
      if (error) throw error; return data;
    }
  }

  // ------------------------------------------------------------ Local preview backend
  class LocalBackend {
    constructor() { this.kind = 'local'; this.k = 'jqip.local.v1'; this.cbs = []; }
    _db() { return JSON.parse(localStorage.getItem(this.k) || '{"user":null,"attempts":[],"answers":[]}'); }
    _save(db) { localStorage.setItem(this.k, JSON.stringify(db)); }
    _id() { return (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()); }
    async user() { return this._db().user; }
    onAuthChange(cb) { this.cbs.push(cb); }
    _emit() { const u = this._db().user; this.cbs.forEach(cb => cb(u)); }
    async signUp(email) { const db = this._db(); db.user = { id: 'local', email }; this._save(db); this._emit(); return { needsConfirmation: false }; }
    async signIn(email) { return this.signUp(email); }
    async signInWithGoogle() { throw new Error('Google sign-in needs Supabase to be configured.'); }
    async resetPassword() { throw new Error('Password reset needs Supabase to be configured.'); }
    async updatePassword() {}
    async signOut() { const db = this._db(); db.user = null; this._save(db); this._emit(); }
    async listAttempts() { return this._db().attempts.sort((a, b) => b.started_at.localeCompare(a.started_at)); }
    async getAttempt(id) {
      const db = this._db(); const attempt = db.attempts.find(a => a.id === id);
      return attempt ? { attempt, answers: db.answers.filter(x => x.attempt_id === id) } : null;
    }
    async createAttempt(f) {
      const db = this._db(); const now = new Date().toISOString();
      const a = { id: this._id(), user_id: 'local', status: 'in_progress', started_at: now, weak_topics: [], strong_topics: [], analysis: {}, assessed_by: 'self', ...f };
      db.attempts.push(a); this._save(db); return a;
    }
    async updateAttempt(id, patch) { const db = this._db(); const a = db.attempts.find(x => x.id === id); Object.assign(a, patch); this._save(db); return a; }
    async deleteAttempt(id) { const db = this._db(); db.attempts = db.attempts.filter(a => a.id !== id); db.answers = db.answers.filter(a => a.attempt_id !== id); this._save(db); }
    async listAiEvaluations() { return []; }
    async evaluate() { const e = new Error('AI evaluation needs the Supabase backend (sign in on the live site).'); e.code = 'not_configured'; throw e; }
    async generateInterview() { const e = new Error('AI interview generation needs the Supabase backend (sign in on the live site).'); e.code = 'not_configured'; throw e; }
    async upsertAnswer(attemptId, key, patch) {
      const db = this._db(); let r = db.answers.find(a => a.attempt_id === attemptId && a.question_key === key);
      if (!r) { r = { id: this._id(), attempt_id: attemptId, question_key: key }; db.answers.push(r); }
      Object.assign(r, patch, { updated_at: new Date().toISOString() }); this._save(db); return r;
    }
  }

  const backend = configured && window.supabase ? new SupabaseBackend() : new LocalBackend();

  // ------------------------------------------------------------ high-level helpers
  const Data = {
    backend, kind: backend.kind, configured,
    user: () => backend.user(), onAuthChange: (cb) => backend.onAuthChange(cb),
    signUp: (e, p) => backend.signUp(e, p), signIn: (e, p) => backend.signIn(e, p),
    signInWithGoogle: () => backend.signInWithGoogle(), resetPassword: (e) => backend.resetPassword(e),
    updatePassword: (p) => backend.updatePassword(p), signOut: () => backend.signOut(),
    listAttempts: () => backend.listAttempts(), getAttempt: (id) => backend.getAttempt(id),
    createAttempt: (f) => backend.createAttempt(f), updateAttempt: (id, p) => backend.updateAttempt(id, p),
    deleteAttempt: (id) => backend.deleteAttempt(id),
    listAiEvaluations: (id) => backend.listAiEvaluations(id), evaluate: (a, q) => backend.evaluate(a, q), generateInterview: (p) => backend.generateInterview(p), upsertAnswer: (a, k, p) => backend.upsertAnswer(a, k, p),

    /**
     * Import an evaluated interview (e.g. results.json produced after a chat session) into the
     * signed-in user's private account. Format:
     * { "session": "01", "date": "2026-12-03", "duration_minutes": 60, "overall_rating": 3.8,
     *   "selection_probability": 65, "weak_topics": [], "strong_topics": [], "summary": "...",
     *   "questions": [ { "id": 1, "answer": "...", "code": "...", "score": 4, "max_score": 5,
     *                    "verdict": "confident|partial|missed", "feedback": "..." } ] }
     */
    async importResults(r) {
      const sid = String(r.session || r.session_id || r.bank_session_id || '').replace(/\D/g, '').padStart(2, '0');
      const qs = r.questions || r.per_question || r.answers || [];
      const prob = typeof r.selection_probability === 'string' ? parseInt(r.selection_probability, 10) : r.selection_probability;
      const started = r.date ? new Date(r.date + (r.date.length <= 10 ? 'T07:00:00+05:30' : '')).toISOString() : new Date().toISOString();
      const a = await backend.createAttempt({
        bank_session_id: sid || null, mode: 'imported', title: r.title || `Session ${parseInt(sid, 10) || ''} interview`.trim(),
        question_keys: qs.map(q => q.key || `${sid}-${q.id}`), status: 'completed', started_at: started,
        finished_at: started, duration_seconds: r.duration_minutes ? Math.round(r.duration_minutes * 60) : null,
        overall_rating: r.overall_rating ?? r.rating ?? null, selection_probability: Number.isFinite(prob) ? prob : null,
        weak_topics: r.weak_topics || [], strong_topics: r.strong_topics || [], summary: r.summary || null,
        analysis: r.analysis || {}, assessed_by: 'interviewer',
      });
      for (const q of qs) {
        await backend.upsertAnswer(a.id, q.key || `${sid}-${q.id}`, {
          answer_text: q.answer ?? q.answer_text ?? null, code: q.code ?? null,
          self_mark: ['confident', 'partial', 'missed'].includes(q.verdict) ? q.verdict : null,
          score: q.score ?? null, max_score: q.max_score ?? (q.score != null ? 5 : null), feedback: q.feedback ?? null,
        });
      }
      return a;
    },
  };
  window.Data = Data;
})();
