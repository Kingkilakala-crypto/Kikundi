-- Kikundi Microfinance — cloud sync schema for Supabase
-- Run this whole file in: Supabase Dashboard → SQL Editor → New query → Run
-- Re-run it when this schema is updated to apply new cloud-sync behavior.
--
-- How it stays safe: the anon (public) API key can ONLY call the functions below.
-- The tables themselves are locked by Row Level Security with no policies,
-- so nobody can read or write them directly. Passwords are stored as
-- SHA-256 hashes with a per-user salt, and hashes never leave the server.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.kikundi_accounts (
  id text primary key,                -- account ID, e.g. KND-4F8K2Q
  name text not null,                 -- group name
  email text not null default '',     -- admin e-mail
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.kikundi_logins (
  phone text primary key,             -- normalized phone (no spaces) — unique worldwide
  account_id text not null references public.kikundi_accounts(id) on delete cascade,
  kind text not null check (kind in ('admin', 'member')),
  member_id text,                     -- set when kind = 'member'
  role text not null default 'member',
  active boolean not null default true,
  name text not null default '',
  salt text not null default '',
  hash text not null                  -- sha256(salt || ':' || password)
);

create table if not exists public.kikundi_sessions (
  token uuid primary key default gen_random_uuid(),
  account_id text not null references public.kikundi_accounts(id) on delete cascade,
  role text not null,
  member_id text,
  created_at timestamptz not null default now()
);

-- Replace the previous account-wide restriction with one session per login identity.
drop index if exists public.kikundi_sessions_one_per_account;

with ranked_sessions as (
  select token, row_number() over (
    partition by account_id, member_id
    order by created_at desc, token desc
  ) as session_rank
  from public.kikundi_sessions
)
delete from public.kikundi_sessions s
using ranked_sessions r
where s.token = r.token and r.session_rank > 1;

create unique index if not exists kikundi_sessions_one_admin_per_account
  on public.kikundi_sessions (account_id)
  where member_id is null;

create unique index if not exists kikundi_sessions_one_per_member
  on public.kikundi_sessions (account_id, member_id)
  where member_id is not null;

alter table public.kikundi_accounts enable row level security;
alter table public.kikundi_logins enable row level security;
alter table public.kikundi_sessions enable row level security;
-- no policies on purpose: direct table access is denied for everyone

-- ---------------------------------------------------------------------------
-- Functions (callable through the anon key)
-- ---------------------------------------------------------------------------

-- connection test from the Settings page
create or replace function public.kikundi_ping()
returns text
language sql security definer set search_path = public as $$
  select 'ok';
$$;

-- look up which account a phone number belongs to (never returns the hash)
create or replace function public.kikundi_lookup(p_phone text)
returns json
language plpgsql security definer set search_path = public as $$
declare
  r record;
begin
  select l.account_id, l.kind, l.member_id, l.role, l.active, l.name, l.salt,
         a.name as account_name
    into r
    from public.kikundi_logins l
    join public.kikundi_accounts a on a.id = l.account_id
   where l.phone = p_phone;
  if not found then
    return null;
  end if;
  return json_build_object(
    'account_id', r.account_id,
    'account_name', r.account_name,
    'kind', r.kind,
    'member_id', r.member_id,
    'role', r.role,
    'active', r.active,
    'name', r.name,
    'salt', r.salt
  );
end;
$$;

-- verify password hash and open a session; returns the account data on success
create or replace function public.kikundi_login(p_phone text, p_hash text)
returns json
language plpgsql security definer set search_path = public as $$
declare
  l record;
  a record;
  t uuid;
begin
  select * into l from public.kikundi_logins where phone = p_phone;
  if not found or l.hash <> p_hash then
    return null; -- unknown phone or wrong password
  end if;
  if not l.active then
    return json_build_object('error', 'inactive');
  end if;
  perform 1 from public.kikundi_accounts where id = l.account_id for update;
  if l.kind = 'admin' then
    delete from public.kikundi_sessions
     where account_id = l.account_id and member_id is null;
  else
    delete from public.kikundi_sessions
     where account_id = l.account_id and member_id = l.member_id;
  end if;
  select * into a from public.kikundi_accounts where id = l.account_id;
  insert into public.kikundi_sessions (account_id, role, member_id)
  values (l.account_id, case when l.kind = 'admin' then 'master' else l.role end, l.member_id)
  returning token into t;
  return json_build_object(
    'token', t,
    'account_id', a.id,
    'account_name', a.name,
    'data', a.data,
    'role', case when l.kind = 'admin' then 'master' else l.role end,
    'member_id', l.member_id,
    'display_name', l.name
  );
end;
$$;

-- create a new group account; the admin phone must not be used anywhere yet
create or replace function public.kikundi_register(
  p_account_id text,
  p_name text,
  p_email text,
  p_phone text,
  p_salt text,
  p_hash text,
  p_data jsonb
)
returns json
language plpgsql security definer set search_path = public as $$
declare
  t uuid;
begin
  if exists (select 1 from public.kikundi_logins where phone = p_phone) then
    return json_build_object('error', 'phone-taken');
  end if;
  if exists (select 1 from public.kikundi_accounts where id = p_account_id) then
    return json_build_object('error', 'id-taken'); -- extremely unlikely; client retries with a new ID
  end if;
  insert into public.kikundi_accounts (id, name, email, data)
  values (p_account_id, p_name, p_email, p_data);
  insert into public.kikundi_logins (phone, account_id, kind, member_id, role, active, name, salt, hash)
  values (p_phone, p_account_id, 'admin', null, 'master', true, p_name, p_salt, p_hash);
  insert into public.kikundi_sessions (account_id, role, member_id)
  values (p_account_id, 'master', null)
  returning token into t;
  return json_build_object('token', t, 'account_id', p_account_id);
end;
$$;

-- save the account data (any logged-in user of that account)
create or replace function public.kikundi_save(p_token uuid, p_data jsonb)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  s record;
begin
  select * into s from public.kikundi_sessions where token = p_token;
  if not found then
    return false;
  end if;
  update public.kikundi_accounts
     set data = p_data, updated_at = now()
   where id = s.account_id;
  return true;
end;
$$;

-- load the account data (multi-device sync / app start)
create or replace function public.kikundi_load(p_token uuid)
returns json
language plpgsql security definer set search_path = public as $$
declare
  s record;
  a record;
begin
  select * into s from public.kikundi_sessions where token = p_token;
  if not found then
    return null;
  end if;
  select * into a from public.kikundi_accounts where id = s.account_id;
  return json_build_object('account_id', a.id, 'account_name', a.name, 'data', a.data);
end;
$$;

-- Check whether a device's single active session is still valid.
create or replace function public.kikundi_session_valid(p_token uuid)
returns boolean
language sql security definer set search_path = public as $$
  select exists (
    select 1 from public.kikundi_sessions where token = p_token
  );
$$;

-- add or update a member's login (elevated roles of the same account only)
create or replace function public.kikundi_member_upsert(
  p_token uuid,
  p_member_id text,
  p_phone text,
  p_salt text,
  p_hash text,
  p_role text,
  p_active boolean,
  p_name text
)
returns json
language plpgsql security definer set search_path = public as $$
declare
  s record;
  existing record;
  effective_salt text;
  effective_hash text;
  effective_role text;
  effective_active boolean;
begin
  select * into s from public.kikundi_sessions where token = p_token;
  if not found then
    return json_build_object('error', 'not-allowed');
  end if;
  if s.role = 'member' then
    if s.member_id is null or s.member_id is distinct from p_member_id then
      return json_build_object('error', 'not-allowed');
    end if;
  end if;
  -- the phone must not belong to a different member or account
  select * into existing from public.kikundi_logins where phone = p_phone;
  if found and (existing.account_id <> s.account_id or existing.member_id is distinct from p_member_id) then
    return json_build_object('error', 'phone-taken');
  end if;

  if s.role = 'member' then
    select * into existing
    from public.kikundi_logins
    where account_id = s.account_id and kind = 'member' and member_id = s.member_id;
    if not found then
      return json_build_object('error', 'not-allowed');
    end if;
    p_role := existing.role;
    p_active := existing.active;
  end if;

  select * into existing
  from public.kikundi_logins
  where account_id = s.account_id and kind = 'member' and member_id = p_member_id;
  effective_salt := case when p_hash = '' and found then existing.salt else coalesce(p_salt, '') end;
  effective_hash := case when p_hash = '' and found then existing.hash else coalesce(p_hash, '') end;
  effective_role := p_role;
  effective_active := p_active;

  -- Remove the previous login row when a member changes phone number.
  delete from public.kikundi_logins
  where account_id = s.account_id and kind = 'member' and member_id = p_member_id;

  insert into public.kikundi_logins (phone, account_id, kind, member_id, role, active, name, salt, hash)
  values (p_phone, s.account_id, 'member', p_member_id, effective_role, effective_active, p_name, effective_salt, effective_hash)
  on conflict (phone) do update set
    role = excluded.role,
    active = excluded.active,
    name = excluded.name,
    salt = case when excluded.hash = '' then kikundi_logins.salt else excluded.salt end,
    hash = case when excluded.hash = '' then kikundi_logins.hash else excluded.hash end;
  return json_build_object('ok', true);
end;
$$;

-- remove a member's login (elevated roles only)
create or replace function public.kikundi_member_delete(p_token uuid, p_member_id text)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  s record;
begin
  select * into s from public.kikundi_sessions where token = p_token;
  if not found or s.role = 'member' then
    return false;
  end if;
  delete from public.kikundi_logins
   where account_id = s.account_id and member_id = p_member_id;
  return true;
end;
$$;
