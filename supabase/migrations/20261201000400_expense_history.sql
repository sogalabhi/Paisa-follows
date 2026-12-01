-- Expense history: server-side search, filters, sort and paging in one place.
-- private.filtered_expenses is the single predicate shared by the history list, CSV export and group analytics.

-- Visible, live expenses of one group that match the filters. Runs as definer but enforces visibility itself:
-- caller must be an active member, and other people's personal expenses are never returned.
--   p_scope        'all' (default) | 'shared' | 'personal'
--   p_q            case-insensitive substring of the description; LIKE wildcards in it are literal
--   p_participant  has a split row for this user
--   p_involved     paid the expense or has a split row for this user
--   p_min / p_max  inclusive amount bounds in paise
--   p_method       equal | percentage | shares | custom | personal
create function private.filtered_expenses(
  p_group_id uuid, p_scope text default 'all', p_q text default null,
  p_from date default null, p_to date default null, p_category text default null,
  p_paid_by uuid default null, p_participant uuid default null, p_involved uuid default null,
  p_min bigint default null, p_max bigint default null, p_method text default null
) returns setof public.expenses
language sql stable security definer set search_path = '' as $$
  select e.*
    from public.expenses e
   where e.group_id = p_group_id
     and public.is_group_member(p_group_id)
     and e.deleted_at is null
     and (not e.is_personal or e.created_by = auth.uid())
     and (coalesce(p_scope, 'all') = 'all'
          or (p_scope = 'shared' and not e.is_personal)
          or (p_scope = 'personal' and e.is_personal))
     and (p_q is null or btrim(p_q) = ''
          or e.description ilike '%' || replace(replace(replace(btrim(p_q), '\', '\\'), '%', '\%'), '_', '\_') || '%' escape '\')
     and (p_from is null or e.expense_date >= p_from)
     and (p_to is null or e.expense_date <= p_to)
     and (p_category is null or e.category = p_category)
     and (p_paid_by is null or e.paid_by = p_paid_by)
     and (p_participant is null or exists (
            select 1 from public.expense_splits s where s.expense_id = e.id and s.user_id = p_participant))
     and (p_involved is null or e.paid_by = p_involved or exists (
            select 1 from public.expense_splits s where s.expense_id = e.id and s.user_id = p_involved))
     and (p_min is null or e.amount_paise >= p_min)
     and (p_max is null or e.amount_paise <= p_max)
     and (p_method is null or e.split_method = p_method)
$$;

-- One page of results plus the totals for the whole filtered set.
--   p_sort 'newest' (default) | 'oldest' | 'highest' | 'lowest'; ties break on created_at then id so paging is stable.
--   p_limit is clamped to 1..1000, p_offset to >= 0.
-- Returns {"total": n, "shared_paise": sum of non-personal amounts, "rows": [expense + splits]}.
create function public.search_expenses(
  p_group_id uuid, p_scope text default 'all', p_q text default null,
  p_from date default null, p_to date default null, p_category text default null,
  p_paid_by uuid default null, p_participant uuid default null,
  p_min bigint default null, p_max bigint default null, p_method text default null,
  p_sort text default 'newest', p_limit int default 50, p_offset int default 0
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 1000);
  v_offset int := greatest(coalesce(p_offset, 0), 0);
  v_sort text := coalesce(p_sort, 'newest');
  v_total bigint; v_shared bigint; v_rows jsonb;
begin
  perform private.require_user();
  if not public.is_group_member(p_group_id) then
    raise exception 'PF_FORBIDDEN: no access to this group' using errcode = 'P0001';
  end if;

  select count(*), coalesce(sum(f.amount_paise) filter (where not f.is_personal), 0)
    into v_total, v_shared
    from private.filtered_expenses(p_group_id, p_scope, p_q, p_from, p_to, p_category, p_paid_by,
                                   p_participant, null, p_min, p_max, p_method) f;

  select coalesce(jsonb_agg(x.j order by x.rn), '[]'::jsonb) into v_rows from (
    select p.rn,
           jsonb_build_object(
             'id', p.id, 'description', p.description, 'amount_paise', p.amount_paise, 'paid_by', p.paid_by,
             'category', p.category, 'expense_date', p.expense_date, 'notes', p.notes,
             'split_method', p.split_method, 'is_personal', p.is_personal, 'created_by', p.created_by,
             'created_at', p.created_at, 'updated_at', p.updated_at, 'updated_by', p.updated_by,
             'splits', coalesce((select jsonb_agg(jsonb_build_object(
                           'user_id', s.user_id, 'amount_paise', s.amount_paise, 'input_value', s.input_value)
                           order by s.user_id)
                         from public.expense_splits s where s.expense_id = p.id), '[]'::jsonb)
           ) as j
      from (
        select f.*, row_number() over (order by
                 case when v_sort = 'oldest'  then f.expense_date end asc,
                 case when v_sort = 'oldest'  then f.created_at end asc,
                 case when v_sort = 'highest' then f.amount_paise end desc,
                 case when v_sort = 'lowest'  then f.amount_paise end asc,
                 case when v_sort <> 'oldest' then f.expense_date end desc,
                 f.created_at desc, f.id) as rn
          from private.filtered_expenses(p_group_id, p_scope, p_q, p_from, p_to, p_category, p_paid_by,
                                         p_participant, null, p_min, p_max, p_method) f
      ) p
     where p.rn > v_offset and p.rn <= v_offset + v_limit
  ) x;

  return jsonb_build_object('total', v_total, 'shared_paise', v_shared, 'rows', v_rows);
end $$;

revoke all on function private.filtered_expenses(uuid, text, text, date, date, text, uuid, uuid, uuid, bigint, bigint, text)
  from public, anon, authenticated;
revoke all on function public.search_expenses(uuid, text, text, date, date, text, uuid, uuid, bigint, bigint, text, text, int, int)
  from public, anon, authenticated;
grant execute on function public.search_expenses(uuid, text, text, date, date, text, uuid, uuid, bigint, bigint, text, text, int, int)
  to authenticated;
