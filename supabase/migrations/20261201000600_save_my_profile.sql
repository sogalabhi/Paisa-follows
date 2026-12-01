-- Fix: users whose auth.users row was created before the profile trigger existed have no public.profiles row,
-- so a plain UPDATE silently changed 0 rows. save_my_profile creates or updates the caller's own row.

-- BACKFILL START
insert into public.profiles (id, full_name, avatar_url)
select u.id,
       nullif(left(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', '')), 80), ''),
       case when coalesce(u.raw_user_meta_data ->> 'avatar_url', u.raw_user_meta_data ->> 'picture') ~ '^https://'
                 and char_length(coalesce(u.raw_user_meta_data ->> 'avatar_url', u.raw_user_meta_data ->> 'picture')) <= 2048
            then coalesce(u.raw_user_meta_data ->> 'avatar_url', u.raw_user_meta_data ->> 'picture') end
  from auth.users u
 where not exists (select 1 from public.profiles p where p.id = u.id);
-- BACKFILL END

-- Upserts the caller's profile (the id always comes from auth.uid(), never from a parameter) and their payment
-- details in one transaction. Empty UPI and phone remove the payment-details row.
create function public.save_my_profile(
  p_full_name text, p_username text, p_upi_id text default null, p_phone text default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := private.require_user();
  v_name  text := btrim(coalesce(p_full_name, ''));
  v_user  text := lower(btrim(coalesce(p_username, '')));
  v_upi   text := nullif(btrim(coalesce(p_upi_id, '')), '');
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_meta  jsonb;
  v_avatar text;
  v_n     bigint;
begin
  if char_length(v_name) not between 1 and 80 then
    raise exception 'PF_PROFILE_INVALID: enter your name' using errcode = 'P0001';
  end if;
  if v_user !~ '^[a-z0-9_]{3,20}$' then
    raise exception 'PF_USERNAME_INVALID: username must be 3 to 20 letters, numbers or underscores' using errcode = 'P0001';
  end if;

  select u.raw_user_meta_data into v_meta from auth.users u where u.id = v_uid;
  v_avatar := coalesce(v_meta ->> 'avatar_url', v_meta ->> 'picture');
  if v_avatar is null or v_avatar !~ '^https://' or char_length(v_avatar) > 2048 then
    v_avatar := null;
  end if;

  begin
    insert into public.profiles (id, full_name, username, avatar_url)
    values (v_uid, v_name, v_user, v_avatar)
    on conflict (id) do update set full_name = excluded.full_name, username = excluded.username;
    get diagnostics v_n = row_count;
  exception when unique_violation then
    raise exception 'PF_USERNAME_TAKEN: that username is taken' using errcode = 'P0001';
  end;
  if v_n <> 1 then
    raise exception 'PF_PROFILE_SAVE: profile was not saved' using errcode = 'P0001';
  end if;

  if v_upi is not null or v_phone is not null then
    insert into public.profile_payment_details (user_id, upi_id, phone)
    values (v_uid, v_upi, v_phone)
    on conflict (user_id) do update set upi_id = excluded.upi_id, phone = excluded.phone;
  else
    delete from public.profile_payment_details d where d.user_id = v_uid;
  end if;
end $$;

revoke all on function public.save_my_profile(text, text, text, text) from public, anon, authenticated;
grant execute on function public.save_my_profile(text, text, text, text) to authenticated;
