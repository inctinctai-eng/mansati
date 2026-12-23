-- منصتي schema v1
create extension if not exists pgcrypto;

create table if not exists settings (
  id int primary key default 1,
  platform_name text not null default 'منصتي',
  teacher_name text not null default 'أ. كريم المنشاوي',
  subject text not null default 'الفيزياء',
  logo_url text,
  vodafone_cash text,
  instapay text,
  fawry_service_code text,
  support_phone text,
  honor_enabled jsonb not null default '{"1":true,"2":true,"3":true}'::jsonb,
  honor_weights jsonb not null default '{"exam":1,"homework":0.5}'::jsonb,
  ai_provider text,
  ai_model text,
  ai_key_enc text,
  updated_at timestamptz not null default now()
);
insert into settings (id) values (1) on conflict do nothing;

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  role text not null check (role in ('student','teacher','assistant')),
  full_name text not null,
  phone text not null unique,
  parent_phone text,
  governorate text,
  grade int check (grade in (1,2,3)),
  national_id_enc text,
  password_hash text not null,
  is_active boolean not null default true,
  permissions jsonb not null default '{}'::jsonb,
  must_reset boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists users_grade_idx on users(grade) where role='student';

create table if not exists sessions (
  token text primary key,
  user_id uuid not null references users(id) on delete cascade,
  device_id text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  revoked boolean not null default false
);
create index if not exists sessions_user_idx on sessions(user_id);

create table if not exists devices (
  user_id uuid not null references users(id) on delete cascade,
  device_id text not null,
  label text,
  last_seen timestamptz not null default now(),
  active boolean not null default true,
  primary key (user_id, device_id)
);

create table if not exists courses (
  id uuid primary key default gen_random_uuid(),
  grade int not null check (grade in (1,2,3)),
  title text not null,
  description text,
  kind text not null default 'month' check (kind in ('lesson','month','course')),
  price numeric(10,2) not null default 0,
  is_free boolean not null default false,
  access_days int,
  cover_url text,
  sort int not null default 0,
  is_published boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists chapters (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references courses(id) on delete cascade,
  title text not null,
  sort int not null default 0
);

create table if not exists lessons (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references courses(id) on delete cascade,
  chapter_id uuid references chapters(id) on delete set null,
  title text not null,
  description text,
  sort int not null default 0,
  video_provider text not null default 'youtube' check (video_provider in ('youtube','url','hls','none')),
  video_ref text,
  duration_seconds int,
  view_limit int,
  is_free boolean not null default false,
  requires_previous_exam boolean not null default true,
  is_published boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists lessons_course_idx on lessons(course_id, sort);

create table if not exists lesson_files (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references lessons(id) on delete cascade,
  name text not null,
  storage_path text not null,
  size_bytes bigint,
  created_at timestamptz not null default now()
);

create table if not exists exams (
  id uuid primary key default gen_random_uuid(),
  course_id uuid references courses(id) on delete cascade,
  lesson_id uuid references lessons(id) on delete cascade,
  kind text not null default 'exam' check (kind in ('exam','homework')),
  title text not null,
  duration_minutes int not null default 30,
  pass_percent int not null default 60,
  max_attempts int not null default 3,
  due_at timestamptz,
  is_required boolean not null default true,
  is_published boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists exams_lesson_idx on exams(lesson_id);

create table if not exists questions (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references exams(id) on delete cascade,
  type text not null check (type in ('mcq','essay')),
  text text not null,
  points numeric(6,2) not null default 1,
  sort int not null default 0
);

create table if not exists options (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references questions(id) on delete cascade,
  text text not null,
  is_correct boolean not null default false,
  sort int not null default 0
);

create table if not exists enrollments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references users(id) on delete cascade,
  target_type text not null check (target_type in ('course','grade','lesson')),
  target_id uuid,
  source text not null default 'payment' check (source in ('payment','code','grant')),
  starts_at timestamptz not null default now(),
  expires_at timestamptz,
  created_by uuid references users(id),
  created_at timestamptz not null default now()
);
create index if not exists enrollments_student_idx on enrollments(student_id);

create table if not exists payments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references users(id) on delete cascade,
  target_type text not null check (target_type in ('course','grade','lesson')),
  target_id uuid,
  method text not null check (method in ('instapay','vodafone','fawry','code')),
  amount numeric(10,2) not null default 0,
  sender_wallet text,
  reference text,
  receipt_path text,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  reason text,
  reviewed_by uuid references users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists payments_status_idx on payments(status, created_at desc);

create table if not exists activation_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  target_type text not null check (target_type in ('course','grade','lesson')),
  target_id uuid,
  status text not null default 'available' check (status in ('available','used','void')),
  used_by uuid references users(id),
  used_at timestamptz,
  batch_id uuid,
  created_at timestamptz not null default now()
);

create table if not exists attempts (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references users(id) on delete cascade,
  exam_id uuid not null references exams(id) on delete cascade,
  attempt_no int not null default 1,
  started_at timestamptz not null default now(),
  submitted_at timestamptz,
  auto_score numeric(6,2) not null default 0,
  essay_score numeric(6,2),
  max_score numeric(6,2) not null default 0,
  status text not null default 'in_progress' check (status in ('in_progress','submitted','graded','expired')),
  created_at timestamptz not null default now()
);
create index if not exists attempts_student_idx on attempts(student_id, exam_id);

create table if not exists answers (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references attempts(id) on delete cascade,
  question_id uuid not null references questions(id) on delete cascade,
  option_id uuid references options(id) on delete set null,
  text text,
  score numeric(6,2),
  note text,
  graded_by uuid references users(id),
  graded_at timestamptz
);
create index if not exists answers_attempt_idx on answers(attempt_id);

create table if not exists lesson_views (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references users(id) on delete cascade,
  lesson_id uuid not null references lessons(id) on delete cascade,
  views int not null default 0,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  unique (student_id, lesson_id)
);

create table if not exists lesson_questions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references users(id) on delete cascade,
  lesson_id uuid not null references lessons(id) on delete cascade,
  text text not null,
  answer text,
  answered_by uuid references users(id),
  created_at timestamptz not null default now(),
  answered_at timestamptz
);

create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references users(id) on delete cascade,
  kind text not null default 'info',
  title text not null,
  body text,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on notifications(user_id, created_at desc);

create table if not exists points (
  student_id uuid primary key references users(id) on delete cascade,
  points numeric(10,2) not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists parent_reports (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references users(id) on delete cascade,
  kind text not null default 'exam' check (kind in ('exam','weekly')),
  message text not null,
  sent_at timestamptz,
  sent_by uuid references users(id),
  created_at timestamptz not null default now()
);

create table if not exists note_products (
  id uuid primary key default gen_random_uuid(),
  grade int not null check (grade in (1,2,3)),
  title text not null,
  description text,
  pages int,
  price numeric(10,2) not null default 0,
  shipping numeric(10,2) not null default 0,
  is_active boolean not null default true
);

create table if not exists note_orders (
  id uuid primary key default gen_random_uuid(),
  order_no text not null unique,
  student_id uuid not null references users(id) on delete cascade,
  product_id uuid not null references note_products(id),
  governorate text,
  address text,
  total numeric(10,2) not null default 0,
  status text not null default 'preparing' check (status in ('preparing','shipped','delivered','canceled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists audit_log (
  id bigserial primary key,
  actor_id uuid,
  actor_role text,
  action text not null,
  target_type text,
  target_id text,
  details jsonb,
  ip text,
  created_at timestamptz not null default now()
);

create table if not exists login_events (
  id bigserial primary key,
  user_id uuid,
  phone text,
  ok boolean,
  reason text,
  created_at timestamptz not null default now()
);

-- lock down: no direct client access; everything goes through the api function
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname='public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
grant usage on schema public to anon, authenticated;
