-- Demo data for trying out the UI. NOT a migration: run it by hand in the Supabase SQL Editor.
--
-- Creates 3 fake users (they can't sign in), a "Coorg trip" group with 8 shared expenses using every
-- split method, one settlement, one personal expense for you, and a "Flat 302" group.
-- You must already have signed up and picked a username. Set it on the next line.
--
-- Remove everything again with supabase/seed/demo-cleanup.sql.

do $$
declare
  my_username constant text := 'sogalabhi';   -- <-- your username
  me    uuid;
  riya  uuid := 'd0000000-0000-4000-8000-000000000001';
  arjun uuid := 'd0000000-0000-4000-8000-000000000002';
  sneha uuid := 'd0000000-0000-4000-8000-000000000003';
  trip  uuid := 'd0000000-0000-4000-8000-0000000000a1';
  flat  uuid := 'd0000000-0000-4000-8000-0000000000a2';
  e     uuid;
begin
  select id into me from public.profiles where username = my_username;
  if me is null then
    raise exception 'No profile with username "%". Sign in, finish onboarding, then set my_username.', my_username;
  end if;
  if exists (select 1 from public.groups where id = trip) then
    raise exception 'Demo data already exists. Run demo-cleanup.sql first.';
  end if;

  -- Fake users. The profile row is created by the on_auth_user_created trigger.
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data,
                          email_confirmed_at, created_at, updated_at,
                          confirmation_token, recovery_token, email_change_token_new, email_change)
  values
    (riya,  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'riya.demo@example.com',
     '{"full_name":"Riya Kapoor"}', '{"provider":"email","providers":["email"]}', now(), now(), now(), '', '', '', ''),
    (arjun, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'arjun.demo@example.com',
     '{"full_name":"Arjun Nair"}',  '{"provider":"email","providers":["email"]}', now(), now(), now(), '', '', '', ''),
    (sneha, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'sneha.demo@example.com',
     '{"full_name":"Sneha Iyer"}',  '{"provider":"email","providers":["email"]}', now(), now(), now(), '', '', '', '');

  update public.profiles set username = 'riya_demo'  where id = riya;
  update public.profiles set username = 'arjun_demo' where id = arjun;
  update public.profiles set username = 'sneha_demo' where id = sneha;

  insert into public.profile_payment_details (user_id, upi_id, phone) values
    (riya,  'riya.kapoor@okicici', '+919800000001'),
    (arjun, 'arjun.nair@oksbi',    null);
  -- Sneha has no UPI ID on purpose, to show that state on Settle up.

  -- Groups
  insert into public.groups (id, name, description, group_type, start_date, end_date, created_by, created_at) values
    (trip, 'Coorg trip', 'Long weekend in the hills', 'trip', '2026-11-20', '2026-11-22', me, '2026-11-18 10:00+05:30'),
    (flat, 'Flat 302',   null,                        'home', null,         null,         me, '2026-10-01 10:00+05:30');

  insert into public.group_members (group_id, user_id, role, added_by) values
    (trip, me, 'admin', me), (trip, riya, 'member', me), (trip, arjun, 'member', me), (trip, sneha, 'member', me),
    (flat, me, 'admin', me), (flat, riya, 'member', me);

  -- 1. Equal, 4 people: ₹14,000 paid by you
  insert into public.expenses (group_id, description, amount_paise, paid_by, category, expense_date, split_method, created_by, created_at)
  values (trip, 'Homestay, 2 nights', 1400000, me, 'stay', '2026-11-20', 'equal', me, '2026-11-20 09:00+05:30') returning id into e;
  insert into public.expense_splits (expense_id, group_id, user_id, amount_paise, input_value) values
    (e, trip, me, 350000, null), (e, trip, riya, 350000, null), (e, trip, arjun, 350000, null), (e, trip, sneha, 350000, null);

  -- 2. Equal, 4 people: ₹3,600 paid by Arjun
  insert into public.expenses (group_id, description, amount_paise, paid_by, category, expense_date, split_method, created_by, created_at)
  values (trip, 'Fuel and tolls', 360000, arjun, 'transport', '2026-11-20', 'equal', arjun, '2026-11-20 11:00+05:30') returning id into e;
  insert into public.expense_splits (expense_id, group_id, user_id, amount_paise, input_value) values
    (e, trip, me, 90000, null), (e, trip, riya, 90000, null), (e, trip, arjun, 90000, null), (e, trip, sneha, 90000, null);

  -- 3. Equal, 4 people: ₹2,480 paid by Riya
  insert into public.expenses (group_id, description, amount_paise, paid_by, category, expense_date, split_method, created_by, created_at)
  values (trip, 'Lunch at Coorg Cuisine', 248000, riya, 'food', '2026-11-20', 'equal', riya, '2026-11-20 14:00+05:30') returning id into e;
  insert into public.expense_splits (expense_id, group_id, user_id, amount_paise, input_value) values
    (e, trip, me, 62000, null), (e, trip, riya, 62000, null), (e, trip, arjun, 62000, null), (e, trip, sneha, 62000, null);

  -- 4. Equal, 4 people: ₹640 paid by Sneha
  insert into public.expenses (group_id, description, amount_paise, paid_by, category, expense_date, split_method, created_by, created_at)
  values (trip, 'Abbey Falls entry and parking', 64000, sneha, 'activities', '2026-11-21', 'equal', sneha, '2026-11-21 09:30+05:30') returning id into e;
  insert into public.expense_splits (expense_id, group_id, user_id, amount_paise, input_value) values
    (e, trip, me, 16000, null), (e, trip, riya, 16000, null), (e, trip, arjun, 16000, null), (e, trip, sneha, 16000, null);

  -- 5. Equal, Riya excluded: ₹6,000 paid by Arjun
  insert into public.expenses (group_id, description, amount_paise, paid_by, category, expense_date, split_method, created_by, created_at)
  values (trip, 'River rafting at Dubare', 600000, arjun, 'activities', '2026-11-21', 'equal', arjun, '2026-11-21 12:00+05:30') returning id into e;
  insert into public.expense_splits (expense_id, group_id, user_id, amount_paise, input_value) values
    (e, trip, me, 200000, null), (e, trip, arjun, 200000, null), (e, trip, sneha, 200000, null);

  -- 6. Exact amounts: ₹3,450 paid by you
  insert into public.expenses (group_id, description, amount_paise, paid_by, category, expense_date, split_method, created_by, created_at)
  values (trip, 'Dinner at Raintree', 345000, me, 'food', '2026-11-21', 'custom', me, '2026-11-21 21:00+05:30') returning id into e;
  insert into public.expense_splits (expense_id, group_id, user_id, amount_paise, input_value) values
    (e, trip, me, 100000, 100000), (e, trip, riya, 85000, 85000), (e, trip, arjun, 90000, 90000), (e, trip, sneha, 70000, 70000);

  -- 7. Shares 2:1 (Riya, Sneha): ₹1,800 paid by Riya
  insert into public.expenses (group_id, description, amount_paise, paid_by, category, expense_date, split_method, created_by, created_at)
  values (trip, 'Coffee and spices', 180000, riya, 'shopping', '2026-11-22', 'shares', riya, '2026-11-22 10:00+05:30') returning id into e;
  insert into public.expense_splits (expense_id, group_id, user_id, amount_paise, input_value) values
    (e, trip, riya, 120000, 2), (e, trip, sneha, 60000, 1);

  -- 8. Percentage 25/25/30/20: ₹1,000 paid by Sneha
  insert into public.expenses (group_id, description, amount_paise, paid_by, category, expense_date, split_method, created_by, created_at)
  values (trip, 'Breakfast at the homestay', 100000, sneha, 'food', '2026-11-22', 'percentage', sneha, '2026-11-22 08:30+05:30') returning id into e;
  insert into public.expense_splits (expense_id, group_id, user_id, amount_paise, input_value) values
    (e, trip, me, 25000, 2500), (e, trip, riya, 25000, 2500), (e, trip, arjun, 30000, 3000), (e, trip, sneha, 20000, 2000);

  -- Personal (only you can see it; doesn't change balances): ₹750
  insert into public.expenses (group_id, description, amount_paise, paid_by, category, expense_date, split_method, is_personal, created_by, created_at)
  values (trip, 'Souvenir for Amma', 75000, me, 'shopping', '2026-11-22', 'personal', true, me, '2026-11-22 16:00+05:30') returning id into e;
  insert into public.expense_splits (expense_id, group_id, user_id, amount_paise, input_value) values (e, trip, me, 75000, null);

  -- Settlement: Sneha paid you ₹2,000
  insert into public.settlements (group_id, paid_by, paid_to, amount_paise, settled_on, notes, created_by, created_at)
  values (trip, sneha, me, 200000, '2026-11-23', 'GPay', sneha, '2026-11-23 10:00+05:30');

  -- Flat 302: ₹2,400 electricity paid by Riya, split equally
  insert into public.expenses (group_id, description, amount_paise, paid_by, category, expense_date, split_method, created_by, created_at)
  values (flat, 'Electricity bill, November', 240000, riya, 'others', '2026-11-28', 'equal', riya, '2026-11-28 19:00+05:30') returning id into e;
  insert into public.expense_splits (expense_id, group_id, user_id, amount_paise, input_value) values
    (e, flat, me, 120000, null), (e, flat, riya, 120000, null);
end $$;

-- Expected after running (Coorg trip): you are owed ₹7,020.00, Arjun is owed ₹1,220.00,
-- Riya owes ₹3,200.00, Sneha owes ₹5,040.00. Flat 302: you owe Riya ₹1,200.00.
