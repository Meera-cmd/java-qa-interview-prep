-- Java QA Interview Prep - per-user data (Supabase Postgres).
-- Every row belongs to exactly one auth user; RLS limits each user to rows where user_id = auth.uid().
-- The shared question bank is NOT stored here: it is static JSON in the public GitHub Pages repo.

-- ---------------------------------------------------------------- attempts (one interview / practice run)
create table if not exists public.attempts (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null default auth.uid() references auth.users (id) on delete cascade,
  bank_session_id       text,                         -- e.g. '01' (null for a random mix)
  mode                  text not null default 'practice' check (mode in ('practice', 'random', 'daily', 'imported')),
  title                 text,
  question_keys         text[] not null default '{}', -- e.g. {'01-1','01-2'}
  status                text not null default 'in_progress' check (status in ('in_progress', 'completed')),
  started_at            timestamptz not null default now(),
  finished_at           timestamptz,
  duration_seconds      integer check (duration_seconds >= 0),
  overall_rating        numeric(3,2) check (overall_rating between 0 and 5),
  selection_probability integer check (selection_probability between 0 and 100),
  weak_topics           text[] not null default '{}',
  strong_topics         text[] not null default '{}',
  summary               text,
  analysis              jsonb not null default '{}'::jsonb,
  assessed_by           text not null default 'self' check (assessed_by in ('self', 'interviewer')),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (id, user_id)                                -- target of the composite FK below
);
create index if not exists attempts_user_started_idx on public.attempts (user_id, started_at desc);

-- ---------------------------------------------------------------- answers (one per question per attempt)
create table if not exists public.answers (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  attempt_id    uuid not null,
  question_key  text not null,
  answer_text   text,
  code          text,
  self_mark     text check (self_mark in ('confident', 'partial', 'missed')),
  score         numeric(4,2) check (score >= 0),
  max_score     numeric(4,2) check (max_score > 0),
  feedback      text,
  run_status    text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (attempt_id, question_key),
  -- an answer can only point at an attempt owned by the same user
  foreign key (attempt_id, user_id) references public.attempts (id, user_id) on delete cascade
);
create index if not exists answers_user_idx on public.answers (user_id);
create index if not exists answers_attempt_user_idx on public.answers (attempt_id, user_id);

-- ---------------------------------------------------------------- updated_at trigger
create or replace function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists attempts_set_updated_at on public.attempts;
create trigger attempts_set_updated_at before update on public.attempts
  for each row execute function public.set_updated_at();
drop trigger if exists answers_set_updated_at on public.answers;
create trigger answers_set_updated_at before update on public.answers
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------- RLS: owner-only access
alter table public.attempts enable row level security;
alter table public.answers  enable row level security;

revoke all on public.attempts, public.answers from anon;
grant select, insert, update, delete on public.attempts, public.answers to authenticated;

drop policy if exists attempts_select_own on public.attempts;
drop policy if exists attempts_insert_own on public.attempts;
drop policy if exists attempts_update_own on public.attempts;
drop policy if exists attempts_delete_own on public.attempts;
create policy attempts_select_own on public.attempts for select to authenticated using ((select auth.uid()) = user_id);
create policy attempts_insert_own on public.attempts for insert to authenticated with check ((select auth.uid()) = user_id);
create policy attempts_update_own on public.attempts for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy attempts_delete_own on public.attempts for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists answers_select_own on public.answers;
drop policy if exists answers_insert_own on public.answers;
drop policy if exists answers_update_own on public.answers;
drop policy if exists answers_delete_own on public.answers;
create policy answers_select_own on public.answers for select to authenticated using ((select auth.uid()) = user_id);
create policy answers_insert_own on public.answers for insert to authenticated with check ((select auth.uid()) = user_id);
create policy answers_update_own on public.answers for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy answers_delete_own on public.answers for delete to authenticated using ((select auth.uid()) = user_id);
