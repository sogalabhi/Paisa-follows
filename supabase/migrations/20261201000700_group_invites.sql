-- Group invite links. One link per group; admins create, reset and switch it off. Anyone holding the link can
-- preview it, and a signed-in, onboarded user can join through it.
--
-- Token: two gen_random_uuid() values (about 244 random bits) as 32 bytes, base64url, 43 characters. This uses
-- only core Postgres, so it works on Supabase (where pgcrypto lives in the "extensions" schema) and in PGlite alike.

create table public.group_invites (
  group_id    uuid primary key references public.groups (id) on delete cascade,
  token       text not null,
  enabled     boolean not null default true,
  created_by  uuid not null references public.profiles (id),
  created_at  timestamptz not null default now(),
  rotated_at  timestamptz,
  constraint group_invites_token_key unique (token),
  constraint group_invites_token_format check (token ~ '^[A-Za-z0-9_-]{43}$')
);

alter table public.group_invites enable row level security;

-- Only admins of that group can read the token. No insert/update/delete policies, and no write grants: all writes
-- go through the RPCs below. The token is never in `groups`, so no embed or select on groups can reach it.
create policy group_invites_select_admin on public.group_invites for select to authenticated
  using (public.is_group_admin(group_id));

revoke all on public.group_invites from public, anon, authenticated;
grant select on public.group_invites to authenticated;

-- ---------------------------------------------------------------- helpers
create function private.new_invite_token() returns text
language sql volatile set search_path = '' as $$
  select translate(
    rtrim(encode(decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex'), 'base64'), '='),
    '+/', '-_')
$$;

-- Admin check shared by the three admin RPCs. Locks the group row so concurrent calls line up.
create function private.lock_group_as_admin(p_gid uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.lock_group_as_member(p_gid);
  if not public.is_group_admin(p_gid) then
    raise exception 'PF_FORBIDDEN: only admins can manage the invite link' using errcode = 'P0001';
  end if;
end $$;

-- ---------------------------------------------------------------- admin RPCs
create function public.get_or_create_group_invite(p_group_id uuid)
returns table (token text, enabled boolean)
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_user();
begin
  perform private.lock_group_as_admin(p_group_id);
  insert into public.group_invites as i (group_id, token, created_by)
  values (p_group_id, private.new_invite_token(), v_uid)
  on conflict (group_id) do nothing;
  return query select i.token, i.enabled from public.group_invites i where i.group_id = p_group_id;
end $$;

-- A new token: the old link stops working at once. "Invited by" becomes the admin who made the new link.
create function public.reset_group_invite(p_group_id uuid)
returns table (token text, enabled boolean)
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_user();
begin
  perform private.lock_group_as_admin(p_group_id);
  insert into public.group_invites as i (group_id, token, created_by)
  values (p_group_id, private.new_invite_token(), v_uid)
  on conflict (group_id) do update
    set token = private.new_invite_token(), created_by = v_uid, rotated_at = now();
  return query select i.token, i.enabled from public.group_invites i where i.group_id = p_group_id;
end $$;

create function public.set_group_invite_enabled(p_group_id uuid, p_enabled boolean)
returns table (token text, enabled boolean)
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := private.require_user();
begin
  if p_enabled is null then
    raise exception 'PF_INVITE_INVALID: enabled must be true or false' using errcode = 'P0001';
  end if;
  perform private.lock_group_as_admin(p_group_id);
  insert into public.group_invites as i (group_id, token, enabled, created_by)
  values (p_group_id, private.new_invite_token(), p_enabled, v_uid)
  on conflict (group_id) do update set enabled = p_enabled;
  return query select i.token, i.enabled from public.group_invites i where i.group_id = p_group_id;
end $$;

-- ---------------------------------------------------------------- preview (anon + authenticated)
-- Always returns exactly one row. An unknown, switched-off or archived-group link is one generic row
-- (valid = false, everything else null), so the answer says nothing about which case it was. It returns no ids.
-- Tokens carry ~244 random bits, so they cannot be guessed or enumerated.
create function public.preview_group_invite(p_token text)
returns table (valid boolean, group_name text, group_type text, member_count integer,
               inviter_first_name text, already_member boolean)
language plpgsql stable security definer set search_path = '' as $$
declare v_gid uuid; v_by uuid;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then
    return query select false, null::text, null::text, null::integer, null::text, null::boolean;
    return;
  end if;
  select i.group_id, i.created_by into v_gid, v_by
    from public.group_invites i join public.groups g on g.id = i.group_id
   where i.token = p_token and i.enabled and g.status = 'active';
  if not found then
    return query select false, null::text, null::text, null::integer, null::text, null::boolean;
    return;
  end if;
  return query
    select true, g.name, g.group_type,
           (select count(*)::integer from public.group_members m where m.group_id = v_gid and m.status = 'active'),
           nullif(split_part(btrim(coalesce(p.full_name, '')), ' ', 1), ''),
           coalesce((select true from public.group_members m
                      where m.group_id = v_gid and m.user_id = auth.uid() and m.status = 'active'), false)
      from public.groups g left join public.profiles p on p.id = v_by
     where g.id = v_gid;
end $$;

-- ---------------------------------------------------------------- join
-- Abuse guard: at most 20 group joins per user per rolling hour (any way of joining counts, since the check reads
-- joined_at). The 21st is rejected with PF_INVITE_LIMIT. Rejoining a group you are already in is free.
create function public.join_group_via_invite(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_onboarded();
  v_gid uuid; v_by uuid; v_existing public.group_members; v_recent int; v_was_member boolean;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then
    raise exception 'PF_INVITE_INVALID: this invite link does not work' using errcode = 'P0001';
  end if;
  -- One generic error for unknown, switched-off and archived, so the failure reveals nothing about the group.
  select g.id, i.created_by into v_gid, v_by
    from public.group_invites i join public.groups g on g.id = i.group_id
   where i.token = p_token and i.enabled and g.status = 'active'
     for update of g;
  if not found then
    raise exception 'PF_INVITE_INVALID: this invite link does not work' using errcode = 'P0001';
  end if;

  select * into v_existing from public.group_members m where m.group_id = v_gid and m.user_id = v_uid;
  v_was_member := found;
  if v_was_member and v_existing.status = 'active' then
    return v_gid; -- already in: idempotent, and not counted against the limit
  end if;

  select count(*) into v_recent from public.group_members m
   where m.user_id = v_uid and m.joined_at > now() - interval '1 hour';
  if v_recent >= 20 then
    raise exception 'PF_INVITE_LIMIT: too many groups joined recently' using errcode = 'P0001';
  end if;

  if v_was_member then
    -- Previously removed (their balance was 0 then). Reactivate the same row, so every expense, split and
    -- settlement that references them stays attached. Admin rights are not restored.
    update public.group_members m
       set status = 'active', left_at = null, role = 'member', joined_at = now(), added_by = v_by
     where m.id = v_existing.id;
  else
    insert into public.group_members (group_id, user_id, role, added_by) values (v_gid, v_uid, 'member', v_by);
  end if;
  return v_gid;
end $$;

-- ---------------------------------------------------------------- privileges
-- New functions are executable by PUBLIC by default (and Supabase also grants API roles): revoke, then grant.
revoke all on function private.new_invite_token(), private.lock_group_as_admin(uuid) from public, anon, authenticated;
revoke all on function
  public.get_or_create_group_invite(uuid), public.reset_group_invite(uuid),
  public.set_group_invite_enabled(uuid, boolean), public.preview_group_invite(text),
  public.join_group_via_invite(text)
  from public, anon, authenticated;
grant execute on function
  public.get_or_create_group_invite(uuid), public.reset_group_invite(uuid),
  public.set_group_invite_enabled(uuid, boolean), public.join_group_via_invite(text)
  to authenticated;
grant execute on function public.preview_group_invite(text) to anon, authenticated;
