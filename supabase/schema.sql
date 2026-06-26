-- The Exegete's Desk: accounts, saved studies, and subscription state.
-- Applied to a dedicated Supabase project. Auth is handled by Supabase (magic link).

-- ---------------------------------------------------------------------------
-- profiles: one row per authenticated user, mirroring auth.users plus billing.
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  referral_source text,
  referral_other text,
  stripe_customer_id text,
  plan text,                                   -- 'monthly' | 'annual' | null
  subscription_status text not null default 'none',  -- none|trialing|active|past_due|canceled
  trial_ends_at timestamptz,
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- studies: the saved history of every exegesis or theme study a pastor runs.
-- ---------------------------------------------------------------------------
create table if not exists public.studies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  mode text not null,                          -- 'passage' | 'theme'
  query text not null,
  tradition text,
  translation text,
  notes text,
  content text not null,
  created_at timestamptz not null default now()
);

create index if not exists studies_user_created_idx
  on public.studies (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Row Level Security: a pastor sees only their own profile and studies.
-- The service role (used by the billing webhook) bypasses RLS entirely.
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.studies enable row level security;

drop policy if exists "own profile read" on public.profiles;
create policy "own profile read" on public.profiles
  for select using (auth.uid() = id);

drop policy if exists "own profile update" on public.profiles;
create policy "own profile update" on public.profiles
  for update using (auth.uid() = id);

drop policy if exists "own studies read" on public.studies;
create policy "own studies read" on public.studies
  for select using (auth.uid() = user_id);

drop policy if exists "own studies insert" on public.studies;
create policy "own studies insert" on public.studies
  for insert with check (auth.uid() = user_id);

drop policy if exists "own studies delete" on public.studies;
create policy "own studies delete" on public.studies
  for delete using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- On signup, create the profile row and carry across the referral metadata
-- the pastor chose at the magic-link screen.
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, referral_source, referral_other)
  values (
    new.id,
    new.email,
    new.raw_user_meta_data ->> 'referral_source',
    new.raw_user_meta_data ->> 'referral_other'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Keep updated_at fresh on profile changes.
create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_touch_updated on public.profiles;
create trigger profiles_touch_updated
  before update on public.profiles
  for each row execute function public.touch_updated_at();

-- These functions only ever run from their triggers. Keep them off the public
-- REST RPC surface; triggers still fire regardless of EXECUTE grants.
revoke execute on function public.handle_new_user() from anon, authenticated, public;
revoke execute on function public.touch_updated_at() from anon, authenticated, public;
