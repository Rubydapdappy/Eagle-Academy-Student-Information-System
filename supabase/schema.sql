-- =====================================================================
-- STUDENT INFORMATION SYSTEM - DATABASE (Supabase / Postgres)
-- Run this whole file once: Supabase dashboard > SQL Editor > New query > Run.
-- =====================================================================

-- ---------- TABLES ----------

create table public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  role        text not null default 'student' check (role in ('student','admin')),
  created_at  timestamptz not null default now()
);

create table public.terms (
  id          uuid primary key default gen_random_uuid(),
  school_year text not null,
  semester    text not null check (semester in ('1st Semester','2nd Semester','Summer')),
  is_current  boolean not null default false,
  created_at  timestamptz not null default now(),
  unique (school_year, semester)
);
create unique index one_current_term on public.terms (is_current) where is_current;

create table public.students (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid unique references auth.users(id) on delete set null,
  student_no          text not null,
  name                text not null,
  email               text not null,
  contact             text not null default 'Not set',
  program_short       text not null default 'Not set',
  program             text not null default 'Not set',
  year_level          text not null default 'Not set',
  academic_status     text not null default 'Not set',
  registration_status text not null default 'pending'
                        check (registration_status in ('pending','approved','rejected')),
  created_at          timestamptz not null default now()
);
create unique index students_no_key    on public.students (lower(student_no));
create unique index students_email_key on public.students (lower(email));

create table public.enrollments (
  id          uuid primary key default gen_random_uuid(),
  student_id  uuid not null references public.students(id) on delete cascade,
  term_id     uuid not null references public.terms(id) on delete restrict,
  code        text not null,
  name        text not null,
  units       numeric(4,1) not null check (units > 0 and units <= 12),
  days        text[] not null,
  start_time  time not null,
  end_time    time not null,
  instructor  text not null default '',
  room        text not null default '',
  prelim      numeric(5,2) check (prelim  between 0 and 100),
  midterm     numeric(5,2) check (midterm between 0 and 100),
  finals      numeric(5,2) check (finals  between 0 and 100),
  unique (student_id, term_id, code),
  check (end_time > start_time)
);

create table public.tuition_accounts (
  student_id  uuid not null references public.students(id) on delete cascade,
  term_id     uuid not null references public.terms(id) on delete restrict,
  total       numeric(12,2) not null default 0 check (total >= 0),
  primary key (student_id, term_id)
);

create table public.payments (
  id          uuid primary key default gen_random_uuid(),
  student_id  uuid not null references public.students(id) on delete cascade,
  term_id     uuid not null references public.terms(id) on delete restrict,
  paid_on     date not null default current_date,
  description text not null,
  reference   text not null unique,
  amount      numeric(12,2) not null check (amount > 0),
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now()
);

create table public.announcements (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  body        text not null,
  label       text not null default 'System Announcement',
  event_date  date,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now()
);

create table public.audit_log (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  actor_id    uuid,
  actor_email text,
  action      text not null,
  table_name  text not null,
  record_id   text,
  old_data    jsonb,
  new_data    jsonb
);
create index audit_log_at_idx on public.audit_log (at desc);

-- ---------- HELPER FUNCTIONS ----------

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

create or replace function public.my_student_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.students where user_id = auth.uid() and registration_status = 'approved';
$$;

-- Login page: turns the ID NUMBER into the email Supabase Auth needs.
-- (Students log in with ID number + password only.)
create or replace function public.login_email(p_student_no text) returns text
language sql stable security definer set search_path = public as $$
  select email from public.students
  where lower(student_no) = lower(trim(p_student_no))
    and user_id is not null
  limit 1;
$$;
revoke all on function public.login_email(text) from public;
grant execute on function public.login_email(text) to anon, authenticated;

-- ---------- NEW ACCOUNT: link to a pre-added student, or create a PENDING one ----------

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_no   text := nullif(trim(new.raw_user_meta_data->>'student_no'), '');
  v_name text := nullif(trim(new.raw_user_meta_data->>'name'), '');
  ex     public.students%rowtype;
begin
  insert into public.profiles (id, role) values (new.id, 'student');
  if v_no is null then return new; end if;            -- e.g. an admin created in the dashboard

  select * into ex from public.students where lower(student_no) = lower(v_no);
  if found then
    if ex.user_id is null and lower(ex.email) = lower(new.email) then
      update public.students set user_id = new.id where id = ex.id;   -- already approved by the admin
    else
      raise exception 'That ID number is already registered.';
    end if;
  else
    insert into public.students (user_id, student_no, name, email)
    values (new.id, v_no, coalesce(v_name, 'Student'), new.email);   -- starts as pending
  end if;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- keep students.email in step when a student confirms a new email address
create or replace function public.sync_student_email() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.email is distinct from old.email then
    update public.students set email = new.email where user_id = new.id;
  end if;
  return new;
end $$;
create trigger on_auth_user_email_changed after update of email on auth.users
  for each row execute function public.sync_student_email();

-- students may change ONLY their own contact number
create or replace function public.students_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin() then return new; end if;
  if new.contact is distinct from old.contact
     and (to_jsonb(new) - 'contact') = (to_jsonb(old) - 'contact') then
    return new;
  end if;
  raise exception 'Students can only change their own contact number.';
end $$;
create trigger students_guard_trg before update on public.students
  for each row execute function public.students_guard();

-- ---------- NEW SEMESTER / SCHOOL YEAR ----------

create or replace function public.start_new_term(p_school_year text, p_semester text, p_copy_subjects boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_prev uuid; v_id uuid;
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  select id into v_prev from public.terms where is_current;
  update public.terms set is_current = false where is_current;
  insert into public.terms (school_year, semester, is_current)
    values (trim(p_school_year), p_semester, true) returning id into v_id;
  if p_copy_subjects and v_prev is not null then
    insert into public.enrollments (student_id, term_id, code, name, units, days, start_time, end_time, instructor, room)
    select e.student_id, v_id, e.code, e.name, e.units, e.days, e.start_time, e.end_time, e.instructor, e.room
    from public.enrollments e join public.students s on s.id = e.student_id
    where e.term_id = v_prev and s.registration_status = 'approved';   -- grades are NOT copied
  end if;
  return v_id;
end $$;

create or replace function public.set_current_term(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  update public.terms set is_current = false where is_current and id <> p_id;
  update public.terms set is_current = true where id = p_id;
end $$;

revoke execute on function public.start_new_term(text, text, boolean) from public, anon;
revoke execute on function public.set_current_term(uuid) from public, anon;

-- ---------- AUDIT LOG (who changed what) ----------

create or replace function public.audit_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
declare jo jsonb; jn jsonb; j jsonb;
begin
  if tg_op = 'INSERT' then jn := to_jsonb(new); j := jn;
  elsif tg_op = 'UPDATE' then jo := to_jsonb(old); jn := to_jsonb(new); j := jn;
  else jo := to_jsonb(old); j := jo; end if;

  if tg_op = 'UPDATE' and jo = jn then return new; end if;   -- nothing really changed

  insert into public.audit_log (actor_id, actor_email, action, table_name, record_id, old_data, new_data)
  values (auth.uid(), nullif(auth.jwt() ->> 'email', ''), tg_op, tg_table_name,
          coalesce(j ->> 'id', j ->> 'student_id'), jo, jn);

  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

create trigger audit_students         after insert or update or delete on public.students         for each row execute function public.audit_trigger();
create trigger audit_enrollments      after insert or update or delete on public.enrollments      for each row execute function public.audit_trigger();
create trigger audit_tuition_accounts after insert or update or delete on public.tuition_accounts for each row execute function public.audit_trigger();
create trigger audit_payments         after insert or update or delete on public.payments         for each row execute function public.audit_trigger();
create trigger audit_announcements    after insert or update or delete on public.announcements    for each row execute function public.audit_trigger();
create trigger audit_terms            after insert or update or delete on public.terms            for each row execute function public.audit_trigger();

-- ---------- ROW LEVEL SECURITY (this is what actually protects the data) ----------

alter table public.profiles         enable row level security;
alter table public.terms            enable row level security;
alter table public.students         enable row level security;
alter table public.enrollments      enable row level security;
alter table public.tuition_accounts enable row level security;
alter table public.payments         enable row level security;
alter table public.announcements    enable row level security;
alter table public.audit_log        enable row level security;

-- profiles: read your own; admins read all. Nobody can write from the browser.
create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());

-- terms: any logged-in user can read; only admins write
create policy terms_read  on public.terms for select to authenticated using (true);
create policy terms_write on public.terms for all    to authenticated using (public.is_admin()) with check (public.is_admin());

-- students
create policy students_read   on public.students for select to authenticated using (user_id = auth.uid() or public.is_admin());
create policy students_insert on public.students for insert to authenticated with check (public.is_admin());
create policy students_update on public.students for update to authenticated
  using (user_id = auth.uid() or public.is_admin()) with check (user_id = auth.uid() or public.is_admin());
create policy students_delete on public.students for delete to authenticated using (public.is_admin());

-- enrollments, tuition, payments: a student sees only their own; admins see and change all
create policy enroll_read   on public.enrollments for select to authenticated using (student_id = public.my_student_id() or public.is_admin());
create policy enroll_insert on public.enrollments for insert to authenticated with check (public.is_admin());
create policy enroll_update on public.enrollments for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy enroll_delete on public.enrollments for delete to authenticated using (public.is_admin());

create policy acct_read   on public.tuition_accounts for select to authenticated using (student_id = public.my_student_id() or public.is_admin());
create policy acct_insert on public.tuition_accounts for insert to authenticated with check (public.is_admin());
create policy acct_update on public.tuition_accounts for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy acct_delete on public.tuition_accounts for delete to authenticated using (public.is_admin());

create policy pay_read   on public.payments for select to authenticated using (student_id = public.my_student_id() or public.is_admin());
create policy pay_insert on public.payments for insert to authenticated with check (public.is_admin());
create policy pay_update on public.payments for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy pay_delete on public.payments for delete to authenticated using (public.is_admin());

-- announcements: approved students and admins read; admins write
create policy ann_read  on public.announcements for select to authenticated using (public.my_student_id() is not null or public.is_admin());
create policy ann_write on public.announcements for all    to authenticated using (public.is_admin()) with check (public.is_admin());

-- audit log: admins read. There are NO insert/update/delete policies, so the browser can never edit it;
-- only the triggers above write to it.
create policy audit_read on public.audit_log for select to authenticated using (public.is_admin());

-- ---------- STARTING DATA ----------
insert into public.terms (school_year, semester, is_current) values ('2026-2027', '1st Semester', true);

-- ---------- YOUR FIRST ADMIN ----------
-- 1. Supabase dashboard > Authentication > Users > Add user > "Create new user"
--    (tick "Auto Confirm User"), using the admin's real email and a strong password.
-- 2. Then run this line with that email:
--
-- update public.profiles set role = 'admin'
--   where id = (select id from auth.users where email = 'admin@yourschool.edu');
