-- Personal expenses: a private, unsplit expense that only its creator can see.
-- Shape: is_personal = true, split_method = 'personal', paid_by = created_by, and exactly one
-- split (the creator, for the full amount). They never touch group balances (see group_balances_core).
-- This migration only adds objects and replaces functions; earlier migrations are untouched.

-- ---------------------------------------------------------------- columns and constraints
alter table public.expenses add column is_personal boolean not null default false;

alter table public.expenses drop constraint expenses_method;
alter table public.expenses add constraint expenses_method
  check (split_method in ('equal', 'percentage', 'shares', 'custom', 'personal'));
-- the flag and the method can never disagree
alter table public.expenses add constraint expenses_personal_method
  check (is_personal = (split_method = 'personal'));
-- a personal expense is paid by the person who created it
alter table public.expenses add constraint expenses_personal_payer
  check (not is_personal or paid_by = created_by);

-- Used by "my trip spend" and analytics.
create index expenses_personal_owner on public.expenses (group_id, created_by)
  where is_personal and deleted_at is null;

-- ---------------------------------------------------------------- deferred consistency trigger
-- Same check as before, plus: a personal expense has exactly one split, for its creator, for the full amount.
create or replace function private.assert_expense_consistent(p_expense uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_amount   bigint;
  v_personal boolean;
  v_creator  uuid;
  v_sum      bigint;
  v_cnt      int;
  v_only     uuid;
begin
  select e.amount_paise, e.is_personal, e.created_by into v_amount, v_personal, v_creator
    from public.expenses e where e.id = p_expense;
  if not found then
    return; -- expense no longer exists (hard delete cascade)
  end if;
  select coalesce(sum(s.amount_paise), 0), count(*), min(s.user_id::text)::uuid into v_sum, v_cnt, v_only
    from public.expense_splits s where s.expense_id = p_expense;
  if v_cnt = 0 then
    raise exception 'PF_NO_PARTICIPANTS: expense has no splits' using errcode = 'P0001';
  end if;
  if v_sum <> v_amount then
    raise exception 'PF_SPLIT_SUM: splits (%) do not add up to the amount (%)', v_sum, v_amount
      using errcode = 'P0001';
  end if;
  if v_personal and (v_cnt <> 1 or v_only <> v_creator) then
    raise exception 'PF_PERSONAL: a personal expense is split only with its creator' using errcode = 'P0001';
  end if;
end $$;

-- Also re-check when the personal flag, creator or payer change without the amount changing.
drop trigger expenses_consistency on public.expenses;
create constraint trigger expenses_consistency
  after insert or update of amount_paise, is_personal, created_by, paid_by on public.expenses
  deferrable initially deferred
  for each row execute function private.expense_consistency_trigger();

-- ---------------------------------------------------------------- privacy (RLS)
-- Other members can never read someone else's personal expense or its split row.
drop policy expenses_select on public.expenses;
create policy expenses_select on public.expenses for select to authenticated
  using (public.is_group_member(group_id) and (not is_personal or created_by = (select auth.uid())));

-- The subquery on expenses is itself filtered by the policy above, so a split is visible
-- exactly when its expense is.
drop policy expense_splits_select on public.expense_splits;
create policy expense_splits_select on public.expense_splits for select to authenticated
  using (
    public.is_group_member(public.expense_splits.group_id)
    and exists (
      select 1 from public.expenses e
       where e.id = public.expense_splits.expense_id and e.group_id = public.expense_splits.group_id)
  );

-- ---------------------------------------------------------------- balances ignore personal expenses
create or replace function private.group_balances_core(p_gids uuid[])
returns table (
  group_id uuid, user_id uuid,
  paid_paise bigint, owed_paise bigint, sent_paise bigint, received_paise bigint, net_paise bigint
)
language sql stable security definer set search_path = '' as $$
  with paid as (
    select e.group_id, e.paid_by as user_id, sum(e.amount_paise) as v
    from public.expenses e
    where e.deleted_at is null and not e.is_personal and e.group_id = any (p_gids)
    group by e.group_id, e.paid_by
  ), owed as (
    select e.group_id, s.user_id, sum(s.amount_paise) as v
    from public.expense_splits s
    join public.expenses e on e.id = s.expense_id
    where e.deleted_at is null and not e.is_personal and e.group_id = any (p_gids)
    group by e.group_id, s.user_id
  ), sent as (
    select st.group_id, st.paid_by as user_id, sum(st.amount_paise) as v
    from public.settlements st where st.group_id = any (p_gids)
    group by st.group_id, st.paid_by
  ), recv as (
    select st.group_id, st.paid_to as user_id, sum(st.amount_paise) as v
    from public.settlements st where st.group_id = any (p_gids)
    group by st.group_id, st.paid_to
  )
  select m.group_id, m.user_id,
         coalesce(p.v, 0)::bigint, coalesce(o.v, 0)::bigint,
         coalesce(s.v, 0)::bigint, coalesce(r.v, 0)::bigint,
         (coalesce(p.v, 0) - coalesce(o.v, 0) + coalesce(s.v, 0) - coalesce(r.v, 0))::bigint
  from public.group_members m
  left join paid p on p.group_id = m.group_id and p.user_id = m.user_id
  left join owed o on o.group_id = m.group_id and o.user_id = m.user_id
  left join sent s on s.group_id = m.group_id and s.user_id = m.user_id
  left join recv r on r.group_id = m.group_id and r.user_id = m.user_id
  where m.group_id = any (p_gids)
$$;

-- ---------------------------------------------------------------- personal validation
create function private.validate_personal(
  p_uid uuid, p_paid_by uuid, p_amount bigint, p_splits jsonb
) returns void
language plpgsql stable security definer set search_path = '' as $$
declare v_n int; v_ok int;
begin
  if p_amount is null or p_amount <= 0 or p_amount > 100000000000 then
    raise exception 'PF_AMOUNT: amount must be greater than zero' using errcode = 'P0001';
  end if;
  if p_paid_by is distinct from p_uid then
    raise exception 'PF_PERSONAL: a personal expense is paid by you' using errcode = 'P0001';
  end if;
  if p_splits is null or jsonb_typeof(p_splits) <> 'array' or jsonb_array_length(p_splits) <> 1 then
    raise exception 'PF_PERSONAL: a personal expense is split only with you' using errcode = 'P0001';
  end if;
  select count(*), count(*) filter (where x.user_id = p_uid and x.amount_paise = p_amount and x.input_value is null)
    into v_n, v_ok
    from jsonb_to_recordset(p_splits) as x (user_id uuid, amount_paise bigint, input_value bigint);
  if v_ok <> 1 then
    raise exception 'PF_PERSONAL: a personal expense is split only with you' using errcode = 'P0001';
  end if;
end $$;

-- ---------------------------------------------------------------- create / update / delete
-- Same signatures as before (so existing grants stay). p_split_method = 'personal' selects the personal path.
create or replace function public.create_expense(
  p_group_id uuid, p_description text, p_amount_paise bigint, p_paid_by uuid, p_category text,
  p_expense_date date, p_notes text, p_split_method text, p_splits jsonb,
  p_place_name text default null, p_lat numeric default null, p_lng numeric default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_user(); v_status text; v_id uuid;
  v_personal boolean := (p_split_method = 'personal');
begin
  v_status := private.lock_group_as_member(p_group_id);
  if v_status <> 'active' then
    raise exception 'PF_ARCHIVED: this group is archived' using errcode = 'P0001';
  end if;
  if v_personal then
    perform private.validate_personal(v_uid, p_paid_by, p_amount_paise, p_splits);
  else
    perform private.validate_splits(p_group_id, p_paid_by, p_amount_paise, p_split_method, p_splits);
  end if;

  insert into public.expenses (group_id, description, amount_paise, paid_by, category, expense_date,
                               notes, split_method, is_personal, place_name, lat, lng, created_by)
  values (p_group_id, btrim(p_description), p_amount_paise, p_paid_by, p_category,
          coalesce(p_expense_date, current_date), nullif(btrim(p_notes), ''), p_split_method, v_personal,
          nullif(btrim(p_place_name), ''), p_lat, p_lng, v_uid)
  returning id into v_id;

  insert into public.expense_splits (expense_id, group_id, user_id, amount_paise, input_value)
  select v_id, p_group_id, x.user_id, x.amount_paise, x.input_value
    from jsonb_to_recordset(p_splits) as x (user_id uuid, amount_paise bigint, input_value bigint);

  perform private.assert_expense_consistent(v_id);
  return v_id;
end $$;

create or replace function public.update_expense(
  p_expense_id uuid, p_description text, p_amount_paise bigint, p_paid_by uuid, p_category text,
  p_expense_date date, p_notes text, p_split_method text, p_splits jsonb,
  p_place_name text default null, p_lat numeric default null, p_lng numeric default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_user(); v_exp public.expenses; v_status text;
  v_personal boolean := (p_split_method = 'personal');
begin
  select * into v_exp from public.expenses e where e.id = p_expense_id and e.deleted_at is null;
  -- someone else's personal expense does not exist as far as the caller is concerned (even for admins)
  if not found or (v_exp.is_personal and v_exp.created_by <> v_uid) then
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
  -- an admin editing someone else's shared expense cannot turn it into that person's personal expense
  if v_personal and v_exp.created_by <> v_uid then
    raise exception 'PF_FORBIDDEN: only the person who added an expense can make it personal' using errcode = 'P0001';
  end if;
  if private.expense_has_former_member(p_expense_id) then
    raise exception 'PF_FORMER_MEMBER: this expense involves someone who left the group' using errcode = 'P0001';
  end if;
  if v_personal then
    perform private.validate_personal(v_uid, p_paid_by, p_amount_paise, p_splits);
  else
    perform private.validate_splits(v_exp.group_id, p_paid_by, p_amount_paise, p_split_method, p_splits);
  end if;

  update public.expenses e set
    description = btrim(p_description), amount_paise = p_amount_paise, paid_by = p_paid_by,
    category = p_category, expense_date = coalesce(p_expense_date, e.expense_date),
    notes = nullif(btrim(p_notes), ''), split_method = p_split_method, is_personal = v_personal,
    place_name = nullif(btrim(p_place_name), ''), lat = p_lat, lng = p_lng,
    updated_by = v_uid, updated_at = now()
  where e.id = p_expense_id;

  delete from public.expense_splits s where s.expense_id = p_expense_id;
  insert into public.expense_splits (expense_id, group_id, user_id, amount_paise, input_value)
  select p_expense_id, v_exp.group_id, x.user_id, x.amount_paise, x.input_value
    from jsonb_to_recordset(p_splits) as x (user_id uuid, amount_paise bigint, input_value bigint);

  perform private.assert_expense_consistent(p_expense_id);
end $$;

create or replace function public.delete_expense(p_expense_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_user(); v_exp public.expenses;
begin
  select * into v_exp from public.expenses e where e.id = p_expense_id and e.deleted_at is null;
  if not found or (v_exp.is_personal and v_exp.created_by <> v_uid) then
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

-- ---------------------------------------------------------------- my trip spend
-- Caller's own spend in one group: their share of shared expenses + their personal expenses.
-- Personal expenses of other people are never included (only the caller's own are summed).
create function public.my_trip_spend(p_group_id uuid)
returns table (shared_paise bigint, personal_paise bigint)
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := private.require_user();
begin
  if not public.is_group_member(p_group_id) then
    raise exception 'PF_FORBIDDEN: no access to this group' using errcode = 'P0001';
  end if;
  return query
    select
      coalesce((select sum(s.amount_paise) from public.expense_splits s
                  join public.expenses e on e.id = s.expense_id
                 where e.group_id = p_group_id and e.deleted_at is null and not e.is_personal
                   and s.user_id = v_uid), 0)::bigint,
      coalesce((select sum(e.amount_paise) from public.expenses e
                 where e.group_id = p_group_id and e.deleted_at is null and e.is_personal
                   and e.created_by = v_uid), 0)::bigint;
end $$;

-- ---------------------------------------------------------------- privileges
-- New functions are executable by PUBLIC by default: revoke, then grant explicitly.
revoke all on function private.validate_personal(uuid, uuid, bigint, jsonb) from public, anon, authenticated;
revoke all on function public.my_trip_spend(uuid) from public, anon, authenticated;
grant execute on function public.my_trip_spend(uuid) to authenticated;
