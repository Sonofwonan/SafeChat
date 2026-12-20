-- SafeChat schema for Supabase (PostgreSQL)
-- Run this once in your Supabase project's SQL Editor.
-- All tables enable Row Level Security with no public anon policies;
-- only your server-side backend using SUPABASE_SERVICE_ROLE_KEY reads/writes them.

create table if not exists public.safechat_users (
  user_id text primary key,
  safe_number text unique not null,
  full_name text not null,
  username text not null,
  country text not null,
  town text not null,
  date_of_birth text not null,
  about text not null default '',
  avatar_color text not null default '#0084FF',
  avatar_url text not null default '',
  password_salt text not null,
  password_hash text not null,
  plan_id text not null default 'free',
  restricted boolean not null default false,
  created_at bigint not null,
  updated_at bigint not null
);

alter table public.safechat_users add column if not exists avatar_url text not null default '';

create index if not exists idx_safechat_users_safe_number
  on public.safechat_users (safe_number);

create table if not exists public.safechat_sessions (
  token_hash text primary key,
  user_id text not null references public.safechat_users(user_id) on delete cascade,
  expires_at bigint not null,
  created_at bigint not null
);

create index if not exists idx_safechat_sessions_user_id
  on public.safechat_sessions (user_id);

create table if not exists public.safechat_conversations (
  user_id text not null references public.safechat_users(user_id) on delete cascade,
  room_id text not null,
  peer_number text not null,
  peer_name text not null,
  peer_color text not null,
  peer_avatar_url text not null default '',
  peer_about text not null default '',
  last_message_preview text not null default '',
  last_message_at bigint not null default 0,
  last_opened_at bigint not null,
  primary key (user_id, room_id)
);

alter table public.safechat_conversations add column if not exists peer_avatar_url text not null default '';
alter table public.safechat_conversations add column if not exists kind text not null default 'direct';

create index if not exists idx_safechat_conversations_user_opened
  on public.safechat_conversations (user_id, last_opened_at desc);

create table if not exists public.safechat_rooms (
  id text primary key,
  kind text not null default 'direct',
  title text not null default '',
  description text not null default '',
  avatar_color text not null default '#0084FF',
  avatar_url text not null default '',
  creator_id text not null default '',
  invite_token text,
  invite_enabled boolean not null default true,
  member_ids jsonb not null default '[]'::jsonb,
  admin_ids jsonb not null default '[]'::jsonb,
  theme text not null default 'messenger',
  locked boolean not null default false,
  plan_id text not null default 'free',
  created_at bigint not null,
  last_activity_at bigint not null
);

alter table public.safechat_rooms add column if not exists kind text not null default 'direct';
alter table public.safechat_rooms add column if not exists title text not null default '';
alter table public.safechat_rooms add column if not exists description text not null default '';
alter table public.safechat_rooms add column if not exists avatar_color text not null default '#0084FF';
alter table public.safechat_rooms add column if not exists avatar_url text not null default '';
alter table public.safechat_rooms add column if not exists creator_id text not null default '';
alter table public.safechat_rooms add column if not exists invite_token text;
alter table public.safechat_rooms add column if not exists invite_enabled boolean not null default true;
alter table public.safechat_rooms add column if not exists member_ids jsonb not null default '[]'::jsonb;
alter table public.safechat_rooms add column if not exists admin_ids jsonb not null default '[]'::jsonb;

create index if not exists idx_safechat_rooms_invite_token
  on public.safechat_rooms (invite_token);

create table if not exists public.safechat_messages (
  id text primary key,
  room_id text not null references public.safechat_rooms(id) on delete cascade,
  sender_id text not null,
  sender_name text not null,
  sender_color text not null,
  sender_plan text not null default 'free',
  kind text not null default 'text',
  text text not null default '',
  image_data text,
  reply_to jsonb,
  reactions jsonb not null default '{}'::jsonb,
  moderated boolean not null default false,
  created_at bigint not null
);

create index if not exists idx_safechat_messages_room_created
  on public.safechat_messages (room_id, created_at asc);

create table if not exists public.safechat_bans (
  user_id text primary key,
  id text not null,
  user_name text not null,
  reason text not null,
  created_at bigint not null
);

create table if not exists public.safechat_upgrade_requests (
  id text primary key,
  user_id text not null,
  user_name text not null,
  room_id text not null default '',
  current_plan text not null default 'free',
  requested_plan text not null,
  duration_months integer not null default 3,
  quoted_total_usd integer not null,
  payment_method_id text not null,
  payment_method_label text not null,
  payment_method_type text not null,
  proof_code text not null default '',
  gift_card_brand text,
  card_front_image text,
  card_back_image text,
  receipt_image text,
  gift_card_policy_accepted boolean not null default false,
  note text not null default '',
  status text not null default 'pending',
  created_at bigint not null,
  resolved_at bigint
);

alter table public.safechat_upgrade_requests add column if not exists gift_card_brand text;
alter table public.safechat_upgrade_requests add column if not exists card_front_image text;
alter table public.safechat_upgrade_requests add column if not exists card_back_image text;
alter table public.safechat_upgrade_requests add column if not exists receipt_image text;
alter table public.safechat_upgrade_requests add column if not exists gift_card_policy_accepted boolean not null default false;

create table if not exists public.safechat_settings (
  key text primary key,
  value jsonb not null,
  updated_at bigint not null
);

-- Enable Row Level Security (locks out direct browser/anon access)
alter table public.safechat_users enable row level security;
alter table public.safechat_sessions enable row level security;
alter table public.safechat_conversations enable row level security;
alter table public.safechat_rooms enable row level security;
alter table public.safechat_messages enable row level security;
alter table public.safechat_bans enable row level security;
alter table public.safechat_upgrade_requests enable row level security;
alter table public.safechat_settings enable row level security;
