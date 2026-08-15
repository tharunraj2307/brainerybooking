-- Brainery Career Session Booking — Supabase schema
-- Run this once in Supabase: Dashboard → SQL Editor → New query → paste → Run

create extension if not exists pgcrypto;

create table if not exists bdes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  pin_hash text not null,       -- bcrypt hash only, never plain text
  email text,
  mobile text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists resource_persons (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  pin_hash text not null,       -- bcrypt hash only, never plain text
  color text not null default '#85451E',
  email text,
  mobile text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists schools (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists bookings (
  id uuid primary key default gen_random_uuid(),
  resource_person_id uuid not null references resource_persons(id),
  bde_id uuid not null references bdes(id),
  date date not null,
  start_time time not null,
  end_time time not null,
  school_name text,
  contact text,
  address text,
  topic text,
  feedback jsonb,               -- {suggestions, interested:{CA,CMA,CS,ACCA}, submittedAt, submittedBy}
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists blocks (
  id uuid primary key default gen_random_uuid(),
  resource_person_id uuid not null references resource_persons(id),
  date date not null,
  all_day boolean not null default true,
  start_time time,
  end_time time,
  reason text,
  created_at timestamptz not null default now()
);

create index if not exists idx_bookings_date on bookings(date);
create index if not exists idx_bookings_rp on bookings(resource_person_id, date);
create index if not exists idx_bookings_bde on bookings(bde_id, date);
create index if not exists idx_blocks_rp on blocks(resource_person_id, date);

-- Row Level Security: turn it on everywhere and deliberately create NO policies.
-- That means the public anon key can read/write NOTHING directly from the browser.
-- All access happens through Netlify serverless functions using the SERVICE ROLE
-- key (kept secret on the server), which bypasses RLS. This is what keeps PINs
-- and booking data safe even though the frontend is a static site.
alter table bdes enable row level security;
alter table resource_persons enable row level security;
alter table schools enable row level security;
alter table bookings enable row level security;
alter table blocks enable row level security;
