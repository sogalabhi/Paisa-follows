-- Production bug: adding an expense failed with 42501 "permission denied for schema private".
--
-- The split-consistency check is a DEFERRED constraint trigger, so it fires at COMMIT, after the security-definer
-- RPC (create_expense etc.) has returned. At that point it runs as the caller's role (`authenticated`), which has no
-- USAGE on schema `private`, so calling private.assert_expense_consistent() was refused. PGlite tests missed it
-- because the test database runs everything under a superuser owner.
--
-- Fix: run the trigger body with its owner's rights, like every other function that touches `private`.
-- Also grant USAGE (name lookup only) on `private` so firing a trigger whose function lives there can never fail on
-- the schema check. This exposes nothing callable: EXECUTE on every private function stays revoked from
-- anon/authenticated, and the schema has no tables.

alter function private.expense_consistency_trigger() security definer;

grant usage on schema private to authenticated;

-- Still nothing in `private` is directly executable by API roles.
revoke all on all functions in schema private from public, anon, authenticated;
