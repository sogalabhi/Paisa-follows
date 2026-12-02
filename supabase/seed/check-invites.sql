-- Live permission check for invite links. Run in the Supabase SQL Editor AFTER 20261201000700_group_invites.sql.
-- It exercises every invite function as the real API roles (authenticated admin, anon, a signed-in non-member),
-- then ROLLS BACK: nothing is saved, and the group's real invite link is not changed.
do $$
declare
  adm record; joiner uuid; tok text; tok2 text; en boolean; pv record; gid uuid; n int;
  procedure_step text;
begin
  -- an admin of some active group, and someone who isn't in that group
  select gm.user_id, gm.group_id into adm
    from public.group_members gm join public.groups g on g.id = gm.group_id
   where gm.role = 'admin' and gm.status = 'active' and g.status = 'active'
   order by gm.joined_at limit 1;
  if adm is null then raise exception 'CHECK SKIPPED: no group admin found'; end if;
  select p.id into joiner from public.profiles p
   where p.username is not null
     and not exists (select 1 from public.group_members x where x.group_id = adm.group_id and x.user_id = p.id and x.status = 'active')
   limit 1;

  -- 1. admin: create, read, switch off/on, reset
  procedure_step := 'admin get_or_create_group_invite';
  perform set_config('request.jwt.claim.sub', adm.user_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', adm.user_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select i.token, i.enabled into tok, en from public.get_or_create_group_invite(adm.group_id) i;
  procedure_step := 'admin reads group_invites table';
  select count(*) into n from public.group_invites where group_id = adm.group_id;
  if n <> 1 then raise exception 'admin cannot see the invite row'; end if;
  procedure_step := 'admin set_group_invite_enabled';
  perform public.set_group_invite_enabled(adm.group_id, false);
  perform public.set_group_invite_enabled(adm.group_id, true);
  procedure_step := 'admin reset_group_invite';
  select i.token into tok2 from public.reset_group_invite(adm.group_id) i;
  if tok2 = tok then raise exception 'reset did not change the token'; end if;
  set constraints all immediate;

  -- 2. anon (signed-out visitor): preview only
  procedure_step := 'anon preview_group_invite';
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;
  select * into pv from public.preview_group_invite(tok2);
  if not pv.valid then raise exception 'anon preview says the fresh link is invalid'; end if;
  select * into pv from public.preview_group_invite(tok);
  if pv.valid then raise exception 'anon preview accepts the old (reset) link'; end if;
  procedure_step := 'anon must NOT read group_invites';
  begin
    select count(*) into n from public.group_invites;
    raise exception 'LEAK: anon can read group_invites';
  exception when insufficient_privilege then null;
  end;

  -- 3. signed-in non-member: preview, then join
  if joiner is not null then
    procedure_step := 'non-member preview + join_group_via_invite';
    reset role;
    perform set_config('request.jwt.claim.sub', joiner::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', joiner, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.group_invites;
    if n <> 0 then raise exception 'LEAK: a non-admin can read invite tokens'; end if;
    gid := public.join_group_via_invite(tok2);
    if gid <> adm.group_id then raise exception 'joined the wrong group'; end if;
    gid := public.join_group_via_invite(tok2);   -- second time is a no-op
    set constraints all immediate;
  end if;

  raise exception 'INVITES OK: admin, anon and join all work with real permissions (rolled back, nothing saved)%',
    case when joiner is null then ' [join step skipped: everyone is already in that group]' else '' end;
exception when others then
  if sqlerrm like 'INVITES OK%' or sqlerrm like 'CHECK SKIPPED%' then raise; end if;
  raise exception 'INVITES FAILED at "%": [%] %', procedure_step, sqlstate, sqlerrm;
end $$;
