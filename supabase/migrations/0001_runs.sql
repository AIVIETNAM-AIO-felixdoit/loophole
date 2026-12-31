-- Runs and their append-only event log.
-- Only the server touches these tables, with the service role key, which bypasses RLS.
-- RLS is on with no policies, so the anon and authenticated roles can read or write nothing.

create table public.runs (
  id text primary key check (char_length(id) between 1 and 64),
  kind text not null check (kind in ('store', 'expense')),
  policy_text text not null,
  created_at timestamptz not null default now()
);

create index runs_created_at_idx on public.runs (created_at desc);

create table public.run_events (
  id bigint generated always as identity primary key,
  run_id text not null references public.runs (id) on delete cascade,
  seq integer not null check (seq >= 0),
  type text not null,
  at timestamptz not null,
  payload jsonb not null,
  constraint run_events_run_id_seq_key unique (run_id, seq)
);

-- Events are append-only. Deletes stay possible so that deleting a run cascades.
create function public.run_events_block_update() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'run_events is append-only';
end;
$$;

create trigger run_events_no_update
  before update on public.run_events
  for each row execute function public.run_events_block_update();

alter table public.runs enable row level security;
alter table public.run_events enable row level security;

revoke all on table public.runs from anon, authenticated;
revoke all on table public.run_events from anon, authenticated;
revoke all on function public.run_events_block_update() from public, anon, authenticated;
