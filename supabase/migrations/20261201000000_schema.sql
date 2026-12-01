-- Paisa Follows: schema. All money is integer paise (bigint). See docs/LLD.md.

create schema if not exists private;
revoke all on schema private from public;

-- ---------------------------------------------------------------- utilities
create function private.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------- profiles
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text,
  username    text,
  avatar_url  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint profiles_username_key unique (username),
  constraint profiles_username_format check (username ~ '^[a-z0-9_]{3,20}$'),
  constraint profiles_full_name_len check (full_name is null or char_length(btrim(full_name)) between 1 and 80),
  constraint profiles_avatar_len check (avatar_url is null or char_length(avatar_url) <= 2048)
);
create index profiles_username_prefix on public.profiles (lower(username) text_pattern_ops);
create index profiles_name_prefix on public.profiles (lower(full_name) text_pattern_ops);
create trigger profiles_updated_at before update on public.profiles
  for each row execute function private.set_updated_at();

create table public.profile_payment_details (
  user_id     uuid primary key references public.profiles (id) on delete cascade,
  phone       text,
  upi_id      text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint ppd_phone_format check (phone is null or phone ~ '^\+91[6-9][0-9]{9}$'),
  -- Postgres regex repetition counts are capped at 255, so the 2..256 length of the handle is a separate check.
  constraint ppd_upi_format check (
    upi_id is null
    or (upi_id ~ '^[a-zA-Z0-9._-]+@[a-zA-Z]{2,64}$' and char_length(split_part(upi_id, '@', 1)) between 2 and 256)
  )
);
create trigger ppd_updated_at before update on public.profile_payment_details
  for each row execute function private.set_updated_at();

-- Profile row is created by a trigger when an auth user is created.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_name   text := nullif(left(btrim(coalesce(new.raw_user_meta_data ->> 'full_name',
                                              new.raw_user_meta_data ->> 'name', '')), 80), '');
  v_avatar text := coalesce(new.raw_user_meta_data ->> 'avatar_url', new.raw_user_meta_data ->> 'picture');
begin
  if v_avatar is null or v_avatar !~ '^https://' or char_length(v_avatar) > 2048 then
    v_avatar := null;
  end if;
  insert into public.profiles (id, full_name, avatar_url) values (new.id, v_name, v_avatar);
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- groups
create table public.groups (
  id                uuid primary key default gen_random_uuid(),
  name              text not null,
  description       text,
  avatar_url        text,
  group_type        text not null default 'other',
  currency          text not null default 'INR',
  status            text not null default 'active',
  start_date        date,
  end_date          date,
  photos_album_url  text,
  created_by        uuid not null references public.profiles (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint groups_name_len check (char_length(btrim(name)) between 1 and 80),
  constraint groups_description_len check (description is null or char_length(description) <= 500),
  constraint groups_avatar_len check (avatar_url is null or char_length(avatar_url) <= 2048),
  constraint groups_type check (group_type in ('trip', 'home', 'friends', 'event', 'other')),
  constraint groups_currency check (currency = 'INR'),
  constraint groups_status check (status in ('active', 'archived')),
  constraint groups_dates check (start_date is null or end_date is null or end_date >= start_date),
  constraint groups_album_url check (
    photos_album_url is null
    or (char_length(photos_album_url) <= 2048 and photos_album_url ~ '^https?://')
  )
);
create trigger groups_updated_at before update on public.groups
  for each row execute function private.set_updated_at();

create table public.group_members (
  id         uuid primary key default gen_random_uuid(),
  group_id   uuid not null references public.groups (id) on delete cascade,
  user_id    uuid not null references public.profiles (id),
  role       text not null default 'member',
  status     text not null default 'active',
  joined_at  timestamptz not null default now(),
  left_at    timestamptz,
  added_by   uuid references public.profiles (id),
  constraint group_members_unique unique (group_id, user_id),
  constraint group_members_role check (role in ('admin', 'member')),
  constraint group_members_status check (status in ('active', 'removed')),
  constraint group_members_left check ((status = 'removed') = (left_at is not null))
);
create index group_members_user_active on public.group_members (user_id) where status = 'active';
create index group_members_group_active on public.group_members (group_id) where status = 'active';

-- ---------------------------------------------------------------- expenses
create table public.expenses (
  id            uuid primary key default gen_random_uuid(),
  group_id      uuid not null references public.groups (id),
  description   text not null,
  amount_paise  bigint not null,
  paid_by       uuid not null references public.profiles (id),
  category      text not null,
  expense_date  date not null default current_date,
  notes         text,
  split_method  text not null,
  place_name    text,
  lat           numeric(9, 6),
  lng           numeric(9, 6),
  created_by    uuid not null references public.profiles (id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  updated_by    uuid references public.profiles (id),
  deleted_at    timestamptz,
  deleted_by    uuid references public.profiles (id),
  constraint expenses_id_group_key unique (id, group_id),
  constraint expenses_description_len check (char_length(btrim(description)) between 1 and 200),
  constraint expenses_amount check (amount_paise > 0 and amount_paise <= 100000000000),
  constraint expenses_category check (category in ('food', 'transport', 'stay', 'shopping', 'activities', 'others')),
  constraint expenses_notes_len check (notes is null or char_length(notes) <= 1000),
  constraint expenses_method check (split_method in ('equal', 'percentage', 'shares', 'custom')),
  constraint expenses_place_len check (place_name is null or char_length(place_name) <= 200),
  constraint expenses_latlng check (
    (lat is null) = (lng is null)
    and (lat is null or (lat between -90 and 90 and lng between -180 and 180))
  ),
  constraint expenses_deleted check ((deleted_at is null) = (deleted_by is null))
);
create index expenses_group_live on public.expenses (group_id, expense_date desc, created_at desc)
  where deleted_at is null;
create index expenses_paid_by on public.expenses (paid_by);
create trigger expenses_updated_at before update on public.expenses
  for each row execute function private.set_updated_at();

create table public.expense_splits (
  expense_id    uuid not null,
  group_id      uuid not null,
  user_id       uuid not null references public.profiles (id),
  amount_paise  bigint not null,
  input_value   bigint,
  primary key (expense_id, user_id),
  constraint expense_splits_expense_fk foreign key (expense_id, group_id)
    references public.expenses (id, group_id) on delete cascade,
  constraint expense_splits_amount check (amount_paise >= 0),
  constraint expense_splits_input check (input_value is null or input_value >= 0)
);
create index expense_splits_group_user on public.expense_splits (group_id, user_id);

-- Splits can never be out of sync with the expense total: checked at COMMIT.
create function private.assert_expense_consistent(p_expense uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_amount bigint;
  v_sum    bigint;
  v_cnt    int;
begin
  select e.amount_paise into v_amount from public.expenses e where e.id = p_expense;
  if not found then
    return; -- expense no longer exists (hard delete cascade)
  end if;
  select coalesce(sum(s.amount_paise), 0), count(*) into v_sum, v_cnt
    from public.expense_splits s where s.expense_id = p_expense;
  if v_cnt = 0 then
    raise exception 'PF_NO_PARTICIPANTS: expense has no splits' using errcode = 'P0001';
  end if;
  if v_sum <> v_amount then
    raise exception 'PF_SPLIT_SUM: splits (%) do not add up to the amount (%)', v_sum, v_amount
      using errcode = 'P0001';
  end if;
end $$;

create function private.expense_consistency_trigger() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_table_name = 'expenses' then
    perform private.assert_expense_consistent(new.id);
  elsif tg_op = 'DELETE' then
    perform private.assert_expense_consistent(old.expense_id);
  else
    perform private.assert_expense_consistent(new.expense_id);
  end if;
  return null;
end $$;

create constraint trigger expenses_consistency
  after insert or update of amount_paise on public.expenses
  deferrable initially deferred
  for each row execute function private.expense_consistency_trigger();

create constraint trigger expense_splits_consistency
  after insert or update or delete on public.expense_splits
  deferrable initially deferred
  for each row execute function private.expense_consistency_trigger();

-- ---------------------------------------------------------------- settlements
create table public.settlements (
  id            uuid primary key default gen_random_uuid(),
  group_id      uuid not null references public.groups (id),
  paid_by       uuid not null references public.profiles (id),
  paid_to       uuid not null references public.profiles (id),
  amount_paise  bigint not null,
  settled_on    date not null default current_date,
  notes         text,
  created_by    uuid not null references public.profiles (id),
  created_at    timestamptz not null default now(),
  constraint settlements_parties check (paid_by <> paid_to),
  constraint settlements_amount check (amount_paise > 0 and amount_paise <= 100000000000),
  constraint settlements_notes_len check (notes is null or char_length(notes) <= 500)
);
create index settlements_group on public.settlements (group_id, created_at desc);
