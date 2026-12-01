-- Analytics. Everything is integer paise; percentages are computed in the app, last, for display only.
-- Both functions are security definer with their own membership checks and return one jsonb document.

-- Group analytics: SHARED expenses only (personal expenses never count toward a group's totals).
--   p_member: only expenses that this member paid or has a share in (amounts stay the full expense amounts).
-- Per-member rows: paid (expenses they paid), consumed (their splits) and net = paid - consumed over the
-- filtered expenses. Settlements are deliberately not included; this is spending, not the live balance.
create function public.group_analytics(
  p_group_id uuid, p_from date default null, p_to date default null,
  p_category text default null, p_member uuid default null
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_out jsonb;
begin
  perform private.require_user();
  if not public.is_group_member(p_group_id) then
    raise exception 'PF_FORBIDDEN: no access to this group' using errcode = 'P0001';
  end if;

  with f as (
    select * from private.filtered_expenses(p_group_id, 'shared', null, p_from, p_to, p_category,
                                            null, null, p_member, null, null, null)
  ), cats as (
    select category, sum(amount_paise)::bigint as v, count(*) as n from f group by category
  ), days as (
    select expense_date, sum(amount_paise)::bigint as v, count(*) as n from f group by expense_date
  ), paid as (
    select paid_by as u, sum(amount_paise)::bigint as v from f group by paid_by
  ), cons as (
    select s.user_id as u, sum(s.amount_paise)::bigint as v
      from public.expense_splits s join f on f.id = s.expense_id group by s.user_id
  ), people as (
    select u from paid union select u from cons
  )
  select jsonb_build_object(
    'total_paise', coalesce((select sum(amount_paise) from f), 0),
    'expense_count', (select count(*) from f),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('category', category, 'total_paise', v, 'count', n)
                                             order by v desc, category) from cats), '[]'::jsonb),
    'daily', coalesce((select jsonb_agg(jsonb_build_object('date', expense_date, 'total_paise', v, 'count', n)
                                        order by expense_date) from days), '[]'::jsonb),
    'members', coalesce((select jsonb_agg(jsonb_build_object(
                           'user_id', pe.u, 'paid_paise', coalesce(pa.v, 0), 'consumed_paise', coalesce(co.v, 0),
                           'net_paise', coalesce(pa.v, 0) - coalesce(co.v, 0))
                           order by coalesce(pa.v, 0) - coalesce(co.v, 0) desc, pe.u)
                         from people pe left join paid pa on pa.u = pe.u left join cons co on co.u = pe.u), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(r.j order by r.rn) from (
                 select row_number() over (order by expense_date desc, created_at desc, id) as rn,
                        jsonb_build_object('id', id, 'description', description, 'amount_paise', amount_paise,
                                           'paid_by', paid_by, 'category', category, 'expense_date', expense_date) as j
                   from f order by expense_date desc, created_at desc, id limit 5) r), '[]'::jsonb)
  ) into v_out;
  return v_out;
end $$;

-- My spending across my groups (or one group): what the caller consumed.
--   shared expenses -> the caller's own split amount; personal expenses -> the full amount.
-- An expense is "in scope" if it is the caller's personal expense, or the caller has a split on it, or the caller paid.
-- Filters: date range, category, group, and p_member (expenses that member paid or has a share in).
-- Per-group rows: paid = what the caller paid, consumed = what the caller used; net = paid - consumed
-- (a personal expense adds the same amount to both, so it never changes net).
create function public.my_analytics(
  p_group_id uuid default null, p_from date default null, p_to date default null,
  p_category text default null, p_member uuid default null
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := private.require_user(); v_out jsonb;
begin
  if p_group_id is not null and not public.is_group_member(p_group_id) then
    raise exception 'PF_FORBIDDEN: no access to this group' using errcode = 'P0001';
  end if;

  with base as (
    select e.id, e.group_id, g.name as group_name, e.description, e.amount_paise, e.paid_by, e.category,
           e.expense_date, e.created_at, e.is_personal,
           case when e.is_personal then e.amount_paise
                else coalesce((select s.amount_paise from public.expense_splits s
                                where s.expense_id = e.id and s.user_id = v_uid), 0) end as mine,
           (e.is_personal or exists (select 1 from public.expense_splits s
                                      where s.expense_id = e.id and s.user_id = v_uid)) as has_share
      from public.expenses e
      join public.groups g on g.id = e.group_id
      join public.group_members m on m.group_id = e.group_id and m.user_id = v_uid and m.status = 'active'
     where e.deleted_at is null
       and (not e.is_personal or e.created_by = v_uid)
       and (p_group_id is null or e.group_id = p_group_id)
       and (p_from is null or e.expense_date >= p_from)
       and (p_to is null or e.expense_date <= p_to)
       and (p_category is null or e.category = p_category)
       and (p_member is null or e.paid_by = p_member or exists (
              select 1 from public.expense_splits s where s.expense_id = e.id and s.user_id = p_member))
  ), f as (
    select * from base where has_share or paid_by = v_uid
  ), cats as (
    select category, sum(mine)::bigint as v, count(*) as n from f where mine > 0 group by category
  ), days as (
    select expense_date, sum(mine)::bigint as v, count(*) as n from f where mine > 0 group by expense_date
  ), grp as (
    select group_id, group_name,
           coalesce(sum(amount_paise) filter (where paid_by = v_uid), 0)::bigint as paid,
           sum(mine)::bigint as consumed,
           coalesce(sum(mine) filter (where is_personal), 0)::bigint as personal
      from f group by group_id, group_name
  )
  select jsonb_build_object(
    'total_paise', coalesce((select sum(mine) from f), 0),
    'shared_paise', coalesce((select sum(mine) from f where not is_personal), 0),
    'personal_paise', coalesce((select sum(mine) from f where is_personal), 0),
    'expense_count', (select count(*) from f),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('category', category, 'total_paise', v, 'count', n)
                                             order by v desc, category) from cats), '[]'::jsonb),
    'daily', coalesce((select jsonb_agg(jsonb_build_object('date', expense_date, 'total_paise', v, 'count', n)
                                        order by expense_date) from days), '[]'::jsonb),
    'groups', coalesce((select jsonb_agg(jsonb_build_object(
                          'group_id', group_id, 'name', group_name, 'paid_paise', paid, 'consumed_paise', consumed,
                          'net_paise', paid - consumed, 'personal_paise', personal)
                          order by consumed desc, group_id) from grp), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(r.j order by r.rn) from (
                 select row_number() over (order by expense_date desc, created_at desc, id) as rn,
                        jsonb_build_object('id', id, 'group_id', group_id, 'group_name', group_name,
                                           'description', description, 'amount_paise', amount_paise, 'mine_paise', mine,
                                           'category', category, 'expense_date', expense_date,
                                           'is_personal', is_personal) as j
                   from f order by expense_date desc, created_at desc, id limit 5) r), '[]'::jsonb)
  ) into v_out;
  return v_out;
end $$;

revoke all on function public.group_analytics(uuid, date, date, text, uuid) from public, anon, authenticated;
revoke all on function public.my_analytics(uuid, date, date, text, uuid) from public, anon, authenticated;
grant execute on function public.group_analytics(uuid, date, date, text, uuid) to authenticated;
grant execute on function public.my_analytics(uuid, date, date, text, uuid) to authenticated;
