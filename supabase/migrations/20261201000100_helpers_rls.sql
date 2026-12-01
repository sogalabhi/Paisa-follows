-- Helper functions (security definer, empty search_path) and Row Level Security.

-- ---------------------------------------------------------------- helpers
-- Definer helpers avoid recursive policies on group_members.
create function public.is_group_member(gid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.group_members m
    where m.group_id = gid and m.user_id = auth.uid() and m.status = 'active'
  )
$$;

create function public.is_group_admin(gid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.group_members m
    where m.group_id = gid and m.user_id = auth.uid() and m.status = 'active' and m.role = 'admin'
  )
$$;

-- Caller is active in a group where uid has any membership row (former members stay visible).
create function public.shares_group_with(uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.group_members me
    join public.group_members them on them.group_id = me.group_id
    where me.user_id = auth.uid() and me.status = 'active' and them.user_id = uid
  )
$$;

-- Both caller and uid are active in one group (gate for phone / UPI).
create function public.shares_active_group_with(uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.group_members me
    join public.group_members them on them.group_id = me.group_id
    where me.user_id = auth.uid() and me.status = 'active'
      and them.user_id = uid and them.status = 'active'
  )
$$;

-- ---------------------------------------------------------------- balances core
-- net = paid - owed + sent - received. One row per membership row (active and removed).
-- Lives in schema private: not reachable through the API; used by RPCs and views.
create function private.group_balances_core(p_gids uuid[])
returns table (
  group_id uuid, user_id uuid,
  paid_paise bigint, owed_paise bigint, sent_paise bigint, received_paise bigint, net_paise bigint
)
language sql stable security definer set search_path = '' as $$
  with paid as (
    select e.group_id, e.paid_by as user_id, sum(e.amount_paise) as v
    from public.expenses e
    where e.deleted_at is null and e.group_id = any (p_gids)
    group by e.group_id, e.paid_by
  ), owed as (
    select e.group_id, s.user_id, sum(s.amount_paise) as v
    from public.expense_splits s
    join public.expenses e on e.id = s.expense_id
    where e.deleted_at is null and e.group_id = any (p_gids)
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

-- ---------------------------------------------------------------- RLS
alter table public.profiles enable row level security;
alter table public.profile_payment_details enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.expenses enable row level security;
alter table public.expense_splits enable row level security;
alter table public.settlements enable row level security;

-- profiles: self, or anyone I share (or shared) a group with. Updates: own row only.
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.shares_group_with(id));
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- phone / UPI: self, or users who are both active in one group.
create policy ppd_select on public.profile_payment_details for select to authenticated
  using (user_id = (select auth.uid()) or public.shares_active_group_with(user_id));
create policy ppd_insert_own on public.profile_payment_details for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy ppd_update_own on public.profile_payment_details for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy ppd_delete_own on public.profile_payment_details for delete to authenticated
  using (user_id = (select auth.uid()));

-- group data: members (active) can read. No write policies: all writes go through RPCs.
create policy groups_select on public.groups for select to authenticated
  using (public.is_group_member(id));
create policy group_members_select on public.group_members for select to authenticated
  using (public.is_group_member(group_id));
create policy expenses_select on public.expenses for select to authenticated
  using (public.is_group_member(group_id));
create policy expense_splits_select on public.expense_splits for select to authenticated
  using (public.is_group_member(group_id));
create policy settlements_select on public.settlements for select to authenticated
  using (public.is_group_member(group_id));
