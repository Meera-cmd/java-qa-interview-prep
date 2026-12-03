-- v2: topic sections, 15-minute topic sets, 1-hour combined interviews, resume-based interviews.
-- All new columns live on the owner-only attempts table (existing RLS policies apply unchanged).
alter table public.attempts
  add column if not exists interview_type text not null default 'java_session',
  add column if not exists topic text,
  add column if not exists set_id text,
  add column if not exists questions jsonb,              -- generated questions (resume/custom); bank sets store keys only
  add column if not exists time_limit_minutes integer,
  add column if not exists resume_profile jsonb;          -- detected skills + years only; raw resume text is never stored

alter table public.attempts drop constraint if exists attempts_interview_type_check;
alter table public.attempts add constraint attempts_interview_type_check
  check (interview_type in ('java_session', 'topic_15', 'combined_60', 'resume', 'custom', 'random', 'imported'));
alter table public.attempts drop constraint if exists attempts_time_limit_check;
alter table public.attempts add constraint attempts_time_limit_check
  check (time_limit_minutes is null or time_limit_minutes between 1 and 240);
alter table public.attempts drop constraint if exists attempts_mode_check;
alter table public.attempts add constraint attempts_mode_check
  check (mode in ('practice', 'random', 'daily', 'imported', 'topic', 'combined', 'resume'));

-- Back-fill existing rows.
update public.attempts set interview_type = case when mode = 'imported' then 'imported'
                                                 when mode = 'random' then 'random' else 'java_session' end
 where interview_type = 'java_session' and mode in ('imported', 'random');

create index if not exists attempts_user_type_idx on public.attempts (user_id, interview_type, started_at desc);
create index if not exists attempts_user_topic_idx on public.attempts (user_id, topic);

-- Per-user daily cap for Gemini interview generation (written only by the generate-interview Edge Function).
create table if not exists public.ai_generations (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  kind        text not null default 'resume_interview',
  model       text not null,
  created_at  timestamptz not null default now()
);
create index if not exists ai_generations_user_created_idx on public.ai_generations (user_id, created_at desc);
alter table public.ai_generations enable row level security;
revoke all on public.ai_generations from anon, authenticated;
grant select on public.ai_generations to authenticated;
drop policy if exists ai_generations_select_own on public.ai_generations;
create policy ai_generations_select_own on public.ai_generations for select to authenticated
  using ((select auth.uid()) = user_id);
