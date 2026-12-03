-- AI evaluations (Gemini) of a user's interview attempt or single question.
-- Rows are written ONLY by the evaluate-interview Edge Function (service role, after it verified the caller
-- owns the attempt). Users can read and delete their own rows but cannot insert or edit, so scores can't be forged.
create table if not exists public.ai_evaluations (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null references auth.users (id) on delete cascade,
  attempt_id            uuid not null,
  scope                 text not null check (scope in ('attempt', 'question')),
  question_key          text,
  model                 text not null,
  overall_rating        numeric(3,2) check (overall_rating between 0 and 5),
  selection_probability integer check (selection_probability between 0 and 100),
  strong_topics         text[] not null default '{}',
  weak_topics           jsonb  not null default '[]'::jsonb,   -- [{ "topic": "...", "study": "..." }]
  summary               text,
  result                jsonb  not null default '{}'::jsonb,   -- full structured Gemini output
  created_at            timestamptz not null default now(),
  foreign key (attempt_id, user_id) references public.attempts (id, user_id) on delete cascade,
  check ((scope = 'question') = (question_key is not null))
);
create index if not exists ai_evaluations_user_created_idx on public.ai_evaluations (user_id, created_at desc);
create index if not exists ai_evaluations_attempt_user_idx on public.ai_evaluations (attempt_id, user_id);

alter table public.ai_evaluations enable row level security;
revoke all on public.ai_evaluations from anon, authenticated;
grant select, delete on public.ai_evaluations to authenticated;

drop policy if exists ai_eval_select_own on public.ai_evaluations;
drop policy if exists ai_eval_delete_own on public.ai_evaluations;
create policy ai_eval_select_own on public.ai_evaluations for select to authenticated using ((select auth.uid()) = user_id);
create policy ai_eval_delete_own on public.ai_evaluations for delete to authenticated using ((select auth.uid()) = user_id);
