-- Removes everything created by supabase/seed/demo.sql, including anything you added inside the two demo
-- groups. Your own account is not touched.
do $$
declare
  demo_groups uuid[] := array['d0000000-0000-4000-8000-0000000000a1', 'd0000000-0000-4000-8000-0000000000a2']::uuid[];
  demo_users  uuid[] := array['d0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000002',
                              'd0000000-0000-4000-8000-000000000003']::uuid[];
begin
  delete from public.settlements   where group_id = any (demo_groups);
  delete from public.expenses      where group_id = any (demo_groups);   -- splits cascade
  delete from public.group_members where group_id = any (demo_groups);
  delete from public.groups        where id = any (demo_groups);
  delete from auth.users           where id = any (demo_users);          -- profiles + payment details cascade
end $$;
