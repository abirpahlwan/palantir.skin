-- Apply to the D1 database created for this Worker:
-- npx wrangler d1 execute palantir-skin --remote --file=./d1/schema.sql

create table if not exists guest_sessions (
  device_id text primary key,
  usage_date text not null,
  scans integer not null default 0,
  ad_unlocks integer not null default 0,
  created_at text not null default (datetime('now')),
  updated_at text not null
);

create index if not exists idx_guest_sessions_usage_date
  on guest_sessions (usage_date);
