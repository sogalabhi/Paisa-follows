-- Client-callable RPCs and privileges. Errors use errcode P0001 with a stable "PF_*" prefix.

-- ---------------------------------------------------------------- private helpers
create function private.require_user() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v uuid := auth.uid();
begin
  if v is null then
    raise exception 'PF_AUTH: not signed in' using errcode = 'P0001';
  end if;
  return v;
end $$;

create function private.require_onboarded() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v uuid := private.require_user();
begin
  if not exists (select 1 from public.profiles p
                 where p.id = v and p.username is not null and p.full_name is not null) then
    raise exception 'PF_NOT_ONBOARDED: finish your profile first' using errcode = 'P0001';
  end if;
  return v;
end $$;

-- Locks the group row if the caller is an active member. Returns the group status.
-- Same error for "missing" and "not a member" so existence is not leaked.
create function private.lock_group_as_member(p_gid uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_status text;
begin
  select g.status into v_status from public.groups g
   where g.id = p_gid and public.is_group_member(g.id) for update;
  if not found then
    raise exception 'PF_FORBIDDEN: no access to this group' using errcode = 'P0001';
  end if;
  return v_status;
end $$;

-- Validates an expense's splits against the DB-side mirror of the TS rules.
create function private.validate_splits(
  p_group_id uuid, p_paid_by uuid, p_amount bigint, p_method text, p_splits jsonb
) returns void
language plpgsql stable security definer set search_path = '' as $$
declare
  v_n int; v_distinct int; v_nulls int; v_sum bigint; v_min bigint; v_max bigint;
  v_w numeric; v_bad int;
begin
  if p_amount is null or p_amount <= 0 or p_amount > 100000000000 then
    raise exception 'PF_AMOUNT: amount must be greater than zero' using errcode = 'P0001';
  end if;
  if p_method is null or p_method not in ('equal', 'percentage', 'shares', 'custom') then
    raise exception 'PF_SPLIT_METHOD: unknown split method' using errcode = 'P0001';
  end if;
  if p_paid_by is null or not exists (
       select 1 from public.group_members m
       where m.group_id = p_group_id and m.user_id = p_paid_by and m.status = 'active') then
    raise exception 'PF_PAYER_NOT_MEMBER: payer is not a member' using errcode = 'P0001';
  end if;
  if p_splits is null or jsonb_typeof(p_splits) <> 'array' or jsonb_array_length(p_splits) = 0 then
    raise exception 'PF_NO_PARTICIPANTS: at least one participant is required' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_splits) > 100 then
    raise exception 'PF_TOO_MANY: too many participants' using errcode = 'P0001';
  end if;

  select count(*), count(distinct x.user_id),
         count(*) filter (where x.user_id is null or x.amount_paise is null),
         coalesce(sum(x.amount_paise), 0), coalesce(min(x.amount_paise), 0), coalesce(max(x.amount_paise), 0)
    into v_n, v_distinct, v_nulls, v_sum, v_min, v_max
    from jsonb_to_recordset(p_splits) as x (user_id uuid, amount_paise bigint, input_value bigint);

  if v_nulls > 0 then
    raise exception 'PF_SPLIT_INVALID: each split needs a user and an amount' using errcode = 'P0001';
  end if;
  if v_distinct <> v_n then
    raise exception 'PF_DUPLICATE: a participant appears more than once' using errcode = 'P0001';
  end if;
  if v_min < 0 then
    raise exception 'PF_SPLIT_NEGATIVE: split amounts cannot be negative' using errcode = 'P0001';
  end if;

  select count(*) into v_bad
    from jsonb_to_recordset(p_splits) as x (user_id uuid, amount_paise bigint, input_value bigint)
    left join public.group_members m
      on m.group_id = p_group_id and m.user_id = x.user_id and m.status = 'active'
   where m.id is null;
  if v_bad > 0 then
    raise exception 'PF_NOT_MEMBER: a participant is not an active member' using errcode = 'P0001';
  end if;

  if v_sum <> p_amount then
    raise exception 'PF_SPLIT_SUM: splits (%) do not add up to the amount (%)', v_sum, p_amount
      using errcode = 'P0001';
  end if;

  if p_method = 'equal' then
    if v_max - v_min > 1 then
      raise exception 'PF_SPLIT_METHOD: equal split is uneven' using errcode = 'P0001';
    end if;
  elsif p_method = 'custom' then
    select count(*) into v_bad
      from jsonb_to_recordset(p_splits) as x (user_id uuid, amount_paise bigint, input_value bigint)
     where x.input_value is distinct from x.amount_paise;
    if v_bad > 0 then
      raise exception 'PF_SPLIT_METHOD: custom inputs must equal the amounts' using errcode = 'P0001';
    end if;
  else
    select count(*) filter (where x.input_value is null or x.input_value < 0),
           coalesce(sum(x.input_value), 0),
           count(*) filter (where p_method = 'shares' and x.input_value < 1)
      into v_bad, v_w, v_n
      from jsonb_to_recordset(p_splits) as x (user_id uuid, amount_paise bigint, input_value bigint);
    if v_bad > 0 or v_n > 0 then
      raise exception 'PF_SPLIT_METHOD: missing or invalid split inputs' using errcode = 'P0001';
    end if;
    if p_method = 'percentage' and v_w <> 10000 then
      raise exception 'PF_PERCENT_TOTAL: percentages must total 100' using errcode = 'P0001';
    end if;
    if v_w <= 0 then
      raise exception 'PF_SPLIT_METHOD: inputs must be positive' using errcode = 'P0001';
    end if;
    -- largest-remainder property: each amount is floor or floor+1 of its exact share
    select count(*) into v_bad
      from jsonb_to_recordset(p_splits) as x (user_id uuid, amount_paise bigint, input_value bigint)
     where abs(x.amount_paise::numeric * v_w - p_amount::numeric * x.input_value) >= v_w;
    if v_bad > 0 then
      raise exception 'PF_SPLIT_METHOD: split is not proportional to its input' using errcode = 'P0001';
    end if;
  end if;
end $$;

-- True if the expense involves anyone who is no longer an active member.
create function private.expense_has_former_member(p_expense uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.expenses e
    left join public.group_members pm
      on pm.group_id = e.group_id and pm.user_id = e.paid_by and pm.status = 'active'
    where e.id = p_expense and pm.id is null
  ) or exists (
    select 1 from public.expense_splits s
    left join public.group_members sm
      on sm.group_id = s.group_id and sm.user_id = s.user_id and sm.status = 'active'
    where s.expense_id = p_expense and sm.id is null
  )
$$;

-- ---------------------------------------------------------------- groups
create function public.create_group(
  p_name text, p_description text default null, p_group_type text default 'other',
  p_start_date date default null, p_end_date date default null, p_photos_album_url text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_onboarded(); v_gid uuid;
begin
  insert into public.groups (name, description, group_type, start_date, end_date, photos_album_url, created_by)
  values (btrim(p_name), nullif(btrim(p_description), ''), coalesce(p_group_type, 'other'),
          p_start_date, p_end_date, nullif(btrim(p_photos_album_url), ''), v_uid)
  returning id into v_gid;
  insert into public.group_members (group_id, user_id, role, added_by) values (v_gid, v_uid, 'admin', v_uid);
  return v_gid;
end $$;

create function public.update_group(
  p_group_id uuid, p_name text, p_description text, p_group_type text,
  p_start_date date, p_end_date date, p_photos_album_url text, p_avatar_url text default null,
  p_status text default 'active'
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_user();
  perform private.lock_group_as_member(p_group_id);
  if not public.is_group_admin(p_group_id) then
    raise exception 'PF_FORBIDDEN: only admins can edit the group' using errcode = 'P0001';
  end if;
  update public.groups g set
    name = btrim(p_name), description = nullif(btrim(p_description), ''),
    group_type = coalesce(p_group_type, g.group_type), start_date = p_start_date, end_date = p_end_date,
    photos_album_url = nullif(btrim(p_photos_album_url), ''), avatar_url = nullif(btrim(p_avatar_url), ''),
    status = coalesce(p_status, g.status)
  where g.id = p_group_id;
end $$;

create function public.add_group_member(p_group_id uuid, p_user_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_user(); v_existing public.group_members;
begin
  perform private.lock_group_as_member(p_group_id);
  if not public.is_group_admin(p_group_id) then
    raise exception 'PF_FORBIDDEN: only admins can add members' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.profiles p
                 where p.id = p_user_id and p.username is not null and p.full_name is not null) then
    raise exception 'PF_USER_NOT_FOUND: that person has not joined yet' using errcode = 'P0001';
  end if;
  select * into v_existing from public.group_members m
   where m.group_id = p_group_id and m.user_id = p_user_id;
  if found and v_existing.status = 'active' then
    raise exception 'PF_ALREADY_MEMBER: already in this group' using errcode = 'P0001';
  elsif found then
    update public.group_members m
       set status = 'active', left_at = null, role = 'member', joined_at = now(), added_by = v_uid
     where m.id = v_existing.id;
  else
    insert into public.group_members (group_id, user_id, role, added_by)
    values (p_group_id, p_user_id, 'member', v_uid);
  end if;
end $$;

create function public.remove_group_member(p_group_id uuid, p_user_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_user(); v_target public.group_members; v_net bigint; v_admins int;
begin
  perform private.lock_group_as_member(p_group_id);
  if p_user_id <> v_uid and not public.is_group_admin(p_group_id) then
    raise exception 'PF_FORBIDDEN: only admins can remove other members' using errcode = 'P0001';
  end if;
  select * into v_target from public.group_members m
   where m.group_id = p_group_id and m.user_id = p_user_id and m.status = 'active';
  if not found then
    raise exception 'PF_NOT_MEMBER: not an active member' using errcode = 'P0001';
  end if;
  select b.net_paise into v_net from private.group_balances_core(array[p_group_id]) b
   where b.user_id = p_user_id;
  if coalesce(v_net, 0) <> 0 then
    raise exception 'PF_BALANCE_NOT_ZERO: settle up before removing this member' using errcode = 'P0001';
  end if;
  if v_target.role = 'admin' then
    select count(*) into v_admins from public.group_members m
     where m.group_id = p_group_id and m.status = 'active' and m.role = 'admin';
    if v_admins <= 1 then
      raise exception 'PF_LAST_ADMIN: make someone else an admin first' using errcode = 'P0001';
    end if;
  end if;
  update public.group_members m set status = 'removed', left_at = now() where m.id = v_target.id;
end $$;

create function public.set_member_role(p_group_id uuid, p_user_id uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_target public.group_members; v_admins int;
begin
  perform private.require_user();
  perform private.lock_group_as_member(p_group_id);
  if not public.is_group_admin(p_group_id) then
    raise exception 'PF_FORBIDDEN: only admins can change roles' using errcode = 'P0001';
  end if;
  if p_role is null or p_role not in ('admin', 'member') then
    raise exception 'PF_ROLE: unknown role' using errcode = 'P0001';
  end if;
  select * into v_target from public.group_members m
   where m.group_id = p_group_id and m.user_id = p_user_id and m.status = 'active';
  if not found then
    raise exception 'PF_NOT_MEMBER: not an active member' using errcode = 'P0001';
  end if;
  if v_target.role = 'admin' and p_role = 'member' then
    select count(*) into v_admins from public.group_members m
     where m.group_id = p_group_id and m.status = 'active' and m.role = 'admin';
    if v_admins <= 1 then
      raise exception 'PF_LAST_ADMIN: a group needs at least one admin' using errcode = 'P0001';
    end if;
  end if;
  update public.group_members m set role = p_role where m.id = v_target.id;
end $$;

-- ---------------------------------------------------------------- expenses
create function public.create_expense(
  p_group_id uuid, p_description text, p_amount_paise bigint, p_paid_by uuid, p_category text,
  p_expense_date date, p_notes text, p_split_method text, p_splits jsonb,
  p_place_name text default null, p_lat numeric default null, p_lng numeric default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_user(); v_status text; v_id uuid;
begin
  v_status := private.lock_group_as_member(p_group_id);
  if v_status <> 'active' then
    raise exception 'PF_ARCHIVED: this group is archived' using errcode = 'P0001';
  end if;
  perform private.validate_splits(p_group_id, p_paid_by, p_amount_paise, p_split_method, p_splits);

  insert into public.expenses (group_id, description, amount_paise, paid_by, category, expense_date,
                               notes, split_method, place_name, lat, lng, created_by)
  values (p_group_id, btrim(p_description), p_amount_paise, p_paid_by, p_category,
          coalesce(p_expense_date, current_date), nullif(btrim(p_notes), ''), p_split_method,
          nullif(btrim(p_place_name), ''), p_lat, p_lng, v_uid)
  returning id into v_id;

  insert into public.expense_splits (expense_id, group_id, user_id, amount_paise, input_value)
  select v_id, p_group_id, x.user_id, x.amount_paise, x.input_value
    from jsonb_to_recordset(p_splits) as x (user_id uuid, amount_paise bigint, input_value bigint);

  perform private.assert_expense_consistent(v_id);
  return v_id;
end $$;

create function public.update_expense(
  p_expense_id uuid, p_description text, p_amount_paise bigint, p_paid_by uuid, p_category text,
  p_expense_date date, p_notes text, p_split_method text, p_splits jsonb,
  p_place_name text default null, p_lat numeric default null, p_lng numeric default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_user(); v_exp public.expenses; v_status text;
begin
  select * into v_exp from public.expenses e where e.id = p_expense_id and e.deleted_at is null;
  if not found then
    raise exception 'PF_NOT_FOUND: expense not found' using errcode = 'P0001';
  end if;
  v_status := private.lock_group_as_member(v_exp.group_id);
  if v_status <> 'active' then
    raise exception 'PF_ARCHIVED: this group is archived' using errcode = 'P0001';
  end if;
  -- re-read under the lock
  select * into v_exp from public.expenses e where e.id = p_expense_id and e.deleted_at is null for update;
  if not found then
    raise exception 'PF_NOT_FOUND: expense not found' using errcode = 'P0001';
  end if;
  if v_exp.created_by <> v_uid and not public.is_group_admin(v_exp.group_id) then
    raise exception 'PF_FORBIDDEN: only the creator or an admin can edit this expense' using errcode = 'P0001';
  end if;
  if private.expense_has_former_member(p_expense_id) then
    raise exception 'PF_FORMER_MEMBER: this expense involves someone who left the group' using errcode = 'P0001';
  end if;
  perform private.validate_splits(v_exp.group_id, p_paid_by, p_amount_paise, p_split_method, p_splits);

  update public.expenses e set
    description = btrim(p_description), amount_paise = p_amount_paise, paid_by = p_paid_by,
    category = p_category, expense_date = coalesce(p_expense_date, e.expense_date),
    notes = nullif(btrim(p_notes), ''), split_method = p_split_method,
    place_name = nullif(btrim(p_place_name), ''), lat = p_lat, lng = p_lng,
    updated_by = v_uid, updated_at = now()
  where e.id = p_expense_id;

  delete from public.expense_splits s where s.expense_id = p_expense_id;
  insert into public.expense_splits (expense_id, group_id, user_id, amount_paise, input_value)
  select p_expense_id, v_exp.group_id, x.user_id, x.amount_paise, x.input_value
    from jsonb_to_recordset(p_splits) as x (user_id uuid, amount_paise bigint, input_value bigint);

  perform private.assert_expense_consistent(p_expense_id);
end $$;

create function public.delete_expense(p_expense_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_user(); v_exp public.expenses;
begin
  select * into v_exp from public.expenses e where e.id = p_expense_id and e.deleted_at is null;
  if not found then
    raise exception 'PF_NOT_FOUND: expense not found' using errcode = 'P0001';
  end if;
  perform private.lock_group_as_member(v_exp.group_id);
  select * into v_exp from public.expenses e where e.id = p_expense_id and e.deleted_at is null for update;
  if not found then
    raise exception 'PF_NOT_FOUND: expense not found' using errcode = 'P0001';
  end if;
  if v_exp.created_by <> v_uid and not public.is_group_admin(v_exp.group_id) then
    raise exception 'PF_FORBIDDEN: only the creator or an admin can delete this expense' using errcode = 'P0001';
  end if;
  if private.expense_has_former_member(p_expense_id) then
    raise exception 'PF_FORMER_MEMBER: this expense involves someone who left the group' using errcode = 'P0001';
  end if;
  update public.expenses e set deleted_at = now(), deleted_by = v_uid, updated_by = v_uid, updated_at = now()
   where e.id = p_expense_id;
end $$;

-- ---------------------------------------------------------------- settlements
create function public.record_settlement(
  p_group_id uuid, p_paid_by uuid, p_paid_to uuid, p_amount_paise bigint,
  p_settled_on date default null, p_notes text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_user(); v_status text; v_net bigint; v_id uuid;
begin
  v_status := private.lock_group_as_member(p_group_id);
  if v_status <> 'active' then
    raise exception 'PF_ARCHIVED: this group is archived' using errcode = 'P0001';
  end if;
  if p_paid_by is null or p_paid_to is null or p_paid_by = p_paid_to then
    raise exception 'PF_SAME_PARTY: payer and payee must be different people' using errcode = 'P0001';
  end if;
  if v_uid <> p_paid_by and v_uid <> p_paid_to and not public.is_group_admin(p_group_id) then
    raise exception 'PF_FORBIDDEN: you can only record payments you made or received' using errcode = 'P0001';
  end if;
  if p_amount_paise is null or p_amount_paise <= 0 or p_amount_paise > 100000000000 then
    raise exception 'PF_AMOUNT: amount must be greater than zero' using errcode = 'P0001';
  end if;
  if (select count(*) from public.group_members m
       where m.group_id = p_group_id and m.status = 'active' and m.user_id in (p_paid_by, p_paid_to)) <> 2 then
    raise exception 'PF_NOT_MEMBER: both people must be active members' using errcode = 'P0001';
  end if;
  select b.net_paise into v_net from private.group_balances_core(array[p_group_id]) b
   where b.user_id = p_paid_by;
  if coalesce(v_net, 0) >= 0 or p_amount_paise > -v_net then
    raise exception 'PF_EXCEEDS_OWED: amount is more than what the payer currently owes' using errcode = 'P0001';
  end if;
  insert into public.settlements (group_id, paid_by, paid_to, amount_paise, settled_on, notes, created_by)
  values (p_group_id, p_paid_by, p_paid_to, p_amount_paise, coalesce(p_settled_on, current_date),
          nullif(btrim(p_notes), ''), v_uid)
  returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------- reads
create function public.group_balances(p_group_id uuid)
returns table (
  user_id uuid, role text, status text,
  paid_paise bigint, owed_paise bigint, sent_paise bigint, received_paise bigint, net_paise bigint
)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform private.require_user();
  if not public.is_group_member(p_group_id) then
    raise exception 'PF_FORBIDDEN: no access to this group' using errcode = 'P0001';
  end if;
  return query
    select b.user_id, m.role, m.status, b.paid_paise, b.owed_paise, b.sent_paise, b.received_paise, b.net_paise
      from private.group_balances_core(array[p_group_id]) b
      join public.group_members m on m.group_id = b.group_id and m.user_id = b.user_id
     order by m.status, b.net_paise desc, b.user_id;
end $$;

create function public.my_group_summaries()
returns table (
  group_id uuid, name text, group_type text, status text, role text,
  member_count int, my_net_paise bigint
)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_uid uuid := private.require_user(); v_gids uuid[];
begin
  select coalesce(array_agg(m.group_id), '{}') into v_gids from public.group_members m
   where m.user_id = v_uid and m.status = 'active';
  return query
    select g.id, g.name, g.group_type, g.status, me.role,
           (select count(*)::int from public.group_members x where x.group_id = g.id and x.status = 'active'),
           coalesce((select b.net_paise from private.group_balances_core(v_gids) b
                      where b.group_id = g.id and b.user_id = v_uid), 0)::bigint
      from public.groups g
      join public.group_members me on me.group_id = g.id and me.user_id = v_uid and me.status = 'active'
     order by g.created_at desc;
end $$;

-- ---------------------------------------------------------------- user search
create function public.search_users(p_query text, p_group_id uuid default null)
returns table (id uuid, full_name text, username text, avatar_url text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_uid uuid := private.require_user(); v_q text; v_like text; v_word text;
begin
  v_q := lower(btrim(coalesce(p_query, '')));
  if char_length(v_q) < 2 or char_length(v_q) > 100 then
    return;
  end if;
  if p_group_id is not null and not public.is_group_member(p_group_id) then
    raise exception 'PF_FORBIDDEN: no access to this group' using errcode = 'P0001';
  end if;
  -- escape LIKE wildcards so "_" and "%" are literal
  v_like := replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_word := '% ' || v_like;
  return query
    select p.id, p.full_name, p.username, p.avatar_url
      from public.profiles p
     where p.id <> v_uid and p.username is not null and p.full_name is not null
       and (
         lower(p.username) like v_like escape '\'
         or lower(p.full_name) like v_like escape '\'
         or lower(p.full_name) like v_word escape '\'
         or (position('@' in v_q) > 0 and exists (
               select 1 from auth.users u where u.id = p.id and lower(u.email) = v_q))
       )
       and (p_group_id is null or not exists (
              select 1 from public.group_members m
               where m.group_id = p_group_id and m.user_id = p.id and m.status = 'active'))
     order by p.username
     limit 20;
end $$;

-- ---------------------------------------------------------------- privileges
-- Supabase grants everything on new objects to anon/authenticated by default. Reset, then grant back.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;

grant select on public.profiles, public.profile_payment_details, public.groups, public.group_members,
  public.expenses, public.expense_splits, public.settlements to authenticated;
grant update (full_name, username, avatar_url) on public.profiles to authenticated;
grant insert (user_id, phone, upi_id), update (phone, upi_id), delete on public.profile_payment_details to authenticated;

grant execute on function
  public.is_group_member(uuid), public.is_group_admin(uuid),
  public.shares_group_with(uuid), public.shares_active_group_with(uuid),
  public.create_group(text, text, text, date, date, text),
  public.update_group(uuid, text, text, text, date, date, text, text, text),
  public.add_group_member(uuid, uuid), public.remove_group_member(uuid, uuid),
  public.set_member_role(uuid, uuid, text),
  public.create_expense(uuid, text, bigint, uuid, text, date, text, text, jsonb, text, numeric, numeric),
  public.update_expense(uuid, text, bigint, uuid, text, date, text, text, jsonb, text, numeric, numeric),
  public.delete_expense(uuid),
  public.record_settlement(uuid, uuid, uuid, bigint, date, text),
  public.group_balances(uuid), public.my_group_summaries(), public.search_users(text, uuid)
  to authenticated;
-- NOTE for future migrations: new functions are executable by PUBLIC by default. Revoke and re-grant explicitly.
