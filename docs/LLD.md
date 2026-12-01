# Paisa Follows: Low-Level Design (Phases 1 and 2)

Free expense-splitting web app, India / INR focus. Requirement IDs (FR-xx) refer to the SRS.
Correctness of money logic is the top priority. Every rule below is enforced in two places where
possible: pure TypeScript (for instant UI feedback and unit tests) and Postgres (so a buggy or
malicious client can never write inconsistent data).

## 1. Stack

Next.js (App Router, TypeScript strict, `src/`), Supabase (Postgres, Auth, RLS) via `@supabase/ssr`,
Tailwind CSS, shadcn/ui primitives restyled, lucide-react, Zod, React Hook Form, Vitest,
`@electric-sql/pglite` for database tests, `geist` for fonts. Deploy target: Vercel.

## 2. Folder structure

```
docs/                         LLD, setup guide
supabase/migrations/          Timestamped SQL: schema, RLS, functions (single source of truth for the DB)
src/
  app/                        Next.js App Router
    (auth)/login/             Login page (Google + email magic link)
    auth/callback/            Route handler: exchanges OAuth/magic-link code for a session
    auth/signout/             Route handler (POST): signs out
    onboarding/               First-login profile completion (name, username, optional UPI/phone)
    (app)/                    Authenticated shell (bottom nav on mobile, sidebar on desktop)
      page.tsx                Home: overall balance headline + group list
      groups/new/             Create group
      groups/[groupId]/       Group page: balances, your trip spend, recent expenses, members, settlements
      groups/[groupId]/expenses/            History: search, filters, sort, paging (URL search params)
      groups/[groupId]/expenses/new, [expenseId]/edit
      groups/[groupId]/analytics/           Group analytics (shared expenses only)
      groups/[groupId]/export/              Route handler: CSV of the filtered expenses
      analytics/              Overall "my spending" analytics across my groups
      not-found.tsx, error.tsx, global-error.tsx   Themed 404 and error pages
      groups/[groupId]/settle/ Settle-up screen (suggestions, UPI copy/link, Mark as paid)
      groups/[groupId]/settings/ Edit group, manage members
      profile/                View/edit profile, payment details
  components/
    ui/                       Restyled shadcn-style primitives (button, input, sheet, toast ...)
    app/                      Feature components (expense form, split editor, member row ...)
  lib/
    history/                  URL param parsing (Zod, bad values ignored) and filter <-> RPC argument mapping
    analytics/                Analytics filters, RPC output schemas, percentages, daily series, grey palette
    export/                   CSV builder (pure)
    money/                    Pure TS: paise parse/format, split algorithms, balances, simplify, UPI link
    validation/               Zod schemas shared by client forms and server actions
    supabase/                 Browser/server/middleware client factories
    errors.ts                 Error mapping: DB/Auth errors -> friendly messages (never leaks SQL)
    env.ts                    Zod-validated environment variables (fail fast)
    actions/                  Server actions (the only place the app writes data)
  proxy.ts                    Session refresh + route protection (Next 16 renamed middleware.ts to proxy.ts)
tests/                        Vitest: unit tests (money, validators) and pglite database tests
```

## 3. Money-handling rules (non-negotiable)

1. All amounts are integer **paise**. DB type `bigint`; TS type `number` constrained to safe
   integers (`Number.isSafeInteger`). Intermediate products that may exceed 2^53 use `BigInt`.
   No float appears anywhere in the money path (no `parseFloat`, no `* 100`, no `toFixed`).
2. Upper bound: `MAX_AMOUNT_PAISE = 100_000_000_000` (₹100 crore) per expense / settlement,
   enforced by DB `check` and TS. This keeps sums of tens of thousands of expenses inside
   2^53 so JSON numbers from PostgREST are exact.
3. Input parsing (`parseRupees`): trims; optional leading `₹`; digits with optional grouping commas
   (western `1,200,000` or Indian `12,00,000`; commas elsewhere rejected), optional `.` followed by 1 or
   2 digits. Rejects: empty, more than 2 decimals, negatives, `+`, NaN, Infinity, exponent
   (`1e3`), hex, leading `.`/trailing `.`, spaces inside, anything over the max.
   `0` parses (callers decide whether zero is allowed: expense amounts must be > 0, custom
   split entries may be 0).
4. Output formatting (`formatPaise`): `₹1,200.50`, Indian digit grouping (`₹12,34,567.00`),
   negatives as `-₹450.00`. Always 2 decimals except the headline option `hideZeroPaise`.
5. Splits are stored as concrete paise per participant in `expense_splits.amount_paise`, plus the
   original input in `input_value` (basis points / share count / custom paise; NULL for equal).
6. Balances are computed from rows, never stored (no drift possible).

### Sign convention (stated once, used everywhere)

```
paid      = Σ amount of non-deleted expenses where paid_by = u
owed      = Σ split amounts of non-deleted expenses for u      (a.k.a. "consumed")
sent      = Σ settlement amounts where paid_by = u
received  = Σ settlement amounts where paid_to = u
net       = paid - owed + sent - received
```

`net > 0`: the group owes the user (shown green, "You're owed"). `net < 0`: the user owes the group
(red, "You owe"). A settlement from A to B increases A's net (toward 0 if A was negative) and decreases
B's net (toward 0 if B was positive). Σ net over all members of a group is exactly 0 because every
expense adds `+amount` to the payer and `-Σ splits = -amount` to participants, and every settlement adds
`+x` and `-x`.

## 4. Split algorithms (`src/lib/money/split.ts`)

Common validation for all methods (error codes in parentheses): total is a positive safe integer
≤ max (`INVALID_AMOUNT`); at least one participant (`NO_PARTICIPANTS`); at most 100 participants;
no duplicate user ids (`DUPLICATE_PARTICIPANT`). Participant order is the order the caller passes;
it determines tie-breaks. Membership of participants is checked by the caller (UI) and again by the
database RPC.

**Largest remainder** (core allocator): given total `T` and integer weights `w_i ≥ 0` with
`W = Σ w_i > 0`: `base_i = floor(T·w_i / W)`, `rem_i = (T·w_i) mod W`, `left = T - Σ base_i`
(`0 ≤ left < n`). Give +1 paisa to the `left` participants with the largest `rem_i`; ties broken by
input order (earlier first). All arithmetic in `BigInt`. Postcondition: `Σ amount_i = T`, and
`amount_i ∈ {floor(T·w_i/W), floor(...)+1}`.

- **Equal**: weights all 1. This reduces to: floor division, then the first `T mod n` participants in
  the given order get 1 extra paisa. Example: ₹100 / 3 = 33.34, 33.33, 33.33. A 1-paisa expense split
  2 ways gives 1 and 0, which is allowed (documented decision; zero splits are legal).
  `input_value = NULL`.
- **Percentage**: input is integer basis points per participant (1% = 100 bp, 33.33% = 3333). Each
  `0 ≤ bp ≤ 10000`, `Σ bp = 10000` exactly (`PERCENT_TOTAL`), allocation by largest remainder with
  weights = bp. `input_value = bp`. The UI parses `"33.33"` to 3333 with max 2 decimals.
- **Shares**: positive integers (1..1000 each; `INVALID_SHARES` otherwise), largest remainder with
  weights = shares. `input_value = shares`.
- **Custom**: each amount a non-negative integer paise; `Σ = T` exactly (`CUSTOM_TOTAL`).
  `input_value = amount`.

Database predicate for the same rules (RPC `_validate_splits`, section 7): splits sum to the total,
every split ≥ 0, no duplicates, all participants active members, and per method: equal => max-min ≤ 1;
percentage => Σ input = 10000 and `|amount·10000 - T·bp| < 10000`; shares => inputs > 0 and
`|amount·W - T·share| < W`; custom => `input_value = amount`. The `|...| < W` form is exactly the
"floor or floor+1" property of largest remainder, so any output of the TS allocator passes and any
tampered split fails.

## 5. Balance and debt simplification

**Balances** (`src/lib/money/balances.ts`, mirrored by SQL `private.group_balances_core`): implement
the formulas in section 3 over (members, expenses, splits, settlements), skipping soft-deleted
expenses. TS version exists for tests (cross-checked against SQL on random data) and as an executable
specification; the app reads balances from the SQL function.

**Simplification** (`src/lib/money/simplify.ts`): input `[(userId, net)]` whose sum must be 0 (else it
throws `UNBALANCED`). Greedy: repeatedly take the debtor with the largest debt and the creditor with
the largest credit (ties: lexicographically smaller user id first), transfer `min(debt, credit)`,
update both. Every iteration zeroes at least one party and the last iteration zeroes two, so there are
at most `n - 1` transfers where `n` is the number of members with a non-zero net. Output is
deterministic, uses integer paise only, and applying all transfers as settlements makes every net 0.
It is a heuristic (the true minimum is NP-hard); this is the same trade-off Splitwise makes.
Suggestions are recomputed from current nets on every page load, so recorded settlements and edited
expenses automatically change them.

## 6. Database schema

Everything is in schema `public` unless noted. UUID keys come from `gen_random_uuid()`. All
timestamps are `timestamptz default now()`. `updated_at` is maintained by a `set_updated_at` trigger.

### `profiles`
| column | type | constraints |
|---|---|---|
| id | uuid | PK, FK `auth.users(id)` on delete cascade |
| full_name | text | NULL until onboarding; `char_length(trim(full_name)) between 1 and 80` when set |
| username | text | NULL until onboarding; UNIQUE; `username ~ '^[a-z0-9_]{3,20}$'` (lowercase enforced by regex) |
| avatar_url | text | NULL; `char_length ≤ 2048` |
| created_at, updated_at | timestamptz | not null default now() |

Email is deliberately not copied here: it lives in `auth.users` and is only reachable through the
exact-match branch of `search_users`. FR-04 "email address" is satisfied by the auth user.
A profile is "onboarded" when `username` and `full_name` are both non-null.
Index: unique on `username`; `profiles_username_prefix` on `lower(username) text_pattern_ops`,
`profiles_name_prefix` on `lower(full_name) text_pattern_ops`.

### `profile_payment_details`
| column | type | constraints |
|---|---|---|
| user_id | uuid | PK, FK `profiles(id)` on delete cascade |
| phone | text | NULL; `phone ~ '^\+91[6-9][0-9]{9}$'` |
| upi_id | text | NULL; handle `[a-zA-Z0-9._-]` of length 2..256, `@`, then 2..64 letters. Implemented as regex `^[a-zA-Z0-9._-]+@[a-zA-Z]{2,64}$` plus `char_length(split_part(upi_id,'@',1)) between 2 and 256`, because Postgres regex repetition counts are capped at 255 |
| created_at, updated_at | timestamptz | |

### `groups`
| column | type | constraints |
|---|---|---|
| id | uuid | PK |
| name | text | not null, `char_length(trim(name)) between 1 and 80` |
| description | text | NULL, ≤ 500 chars |
| avatar_url | text | NULL, ≤ 2048 |
| group_type | text | not null default 'other', in (`trip`,`home`,`friends`,`event`,`other`) |
| currency | text | not null default 'INR', `check (currency = 'INR')` in Phase 1 (column exists for later) |
| status | text | not null default 'active', in (`active`,`archived`) |
| start_date, end_date | date | NULL (trip fields); `end_date >= start_date` if both set |
| photos_album_url | text | NULL, ≤ 2048, must start with `http://` or `https://` |
| created_by | uuid | not null FK `profiles(id)` |
| created_at, updated_at | timestamptz | |

### `group_members`
| column | type | constraints |
|---|---|---|
| id | uuid | PK |
| group_id | uuid | not null FK `groups` on delete cascade |
| user_id | uuid | not null FK `profiles` |
| role | text | not null default 'member', in (`admin`,`member`) |
| status | text | not null default 'active', in (`active`,`removed`) |
| joined_at | timestamptz | not null default now() |
| left_at | timestamptz | NULL; `(status='removed') = (left_at is not null)` |
| added_by | uuid | FK `profiles` |
Constraints/indexes: `UNIQUE (group_id, user_id)` (re-adding a removed member reactivates the same row, so
history keys stay stable); index `(user_id) where status='active'`; index `(group_id) where status='active'`.

### `expenses`
| column | type | constraints |
|---|---|---|
| id | uuid | PK, plus `UNIQUE (id, group_id)` (target of composite FK from splits) |
| group_id | uuid | not null FK `groups` |
| description | text | not null, `char_length(trim(description)) between 1 and 200` |
| amount_paise | bigint | not null, `> 0 and <= 100000000000` |
| paid_by | uuid | not null FK `profiles` |
| category | text | not null, in (`food`,`transport`,`stay`,`shopping`,`activities`,`others`) |
| expense_date | date | not null default current_date |
| notes | text | NULL, ≤ 1000 |
| split_method | text | not null, in (`equal`,`percentage`,`shares`,`custom`,`personal`) |
| is_personal | boolean | not null default false; `is_personal = (split_method = 'personal')`; `not is_personal or paid_by = created_by` |
| place_name | text | NULL, ≤ 200 (Phase 3 UI) |
| lat, lng | numeric(9,6) | NULL; both or neither; lat in [-90, 90], lng in [-180, 180] |
| created_by | uuid | not null FK `profiles` |
| created_at | timestamptz | |
| updated_at | timestamptz | |
| updated_by | uuid | NULL FK `profiles` |
| deleted_at | timestamptz | NULL = live; set = soft deleted |
| deleted_by | uuid | NULL; `(deleted_at is null) = (deleted_by is null)` |
Indexes: `(group_id, expense_date desc, created_at desc) where deleted_at is null`; `(paid_by)`.

### `expense_splits`
| column | type | constraints |
|---|---|---|
| expense_id | uuid | not null |
| group_id | uuid | not null; composite FK `(expense_id, group_id) -> expenses(id, group_id)` on delete cascade |
| user_id | uuid | not null FK `profiles` |
| amount_paise | bigint | not null, `>= 0` |
| input_value | bigint | NULL (bp / share count / custom paise), `>= 0` |
PK `(expense_id, user_id)` (duplicates impossible). Index `(group_id, user_id)`.

**Deferred consistency trigger.** Constraint triggers `DEFERRABLE INITIALLY DEFERRED` on `expenses`
(insert, update of amount) and `expense_splits` (insert, update, delete) call
`private.assert_expense_consistent(expense_id)` at COMMIT: the expense must have ≥ 1 split and
`Σ splits = amount_paise`. Therefore even a direct SQL write (for example from a future migration or the
SQL editor) cannot commit a mismatched expense. The RPCs check first to produce a readable error.

### `settlements`
| column | type | constraints |
|---|---|---|
| id | uuid | PK |
| group_id | uuid | not null FK `groups` |
| paid_by, paid_to | uuid | not null FK `profiles`; `check (paid_by <> paid_to)` |
| amount_paise | bigint | not null, `> 0 and <= 100000000000` |
| settled_on | date | not null default current_date |
| notes | text | NULL, ≤ 500 |
| created_by | uuid | not null (recorded by) |
| created_at | timestamptz | |
Index `(group_id, created_at desc)`. Settlements are immutable (no update/delete path in Phase 1).

## 6a. Personal expenses (phase 2)

A personal expense is a private, unsplit expense used to total a person's own trip spending.

- **Representation (decision):** `is_personal = true` and `split_method = 'personal'` (a fifth method, rather than
  "equal with one participant", so it can never be confused with a shared expense that happens to include one
  person). Exactly one split row: the creator, for the full `amount_paise`, `input_value` NULL. `paid_by = created_by`.
- **Enforced in four places:** table checks (`expenses_personal_method`, `expenses_personal_payer`);
  `private.validate_personal` called by `create_expense` / `update_expense` when `p_split_method = 'personal'`
  (`PF_PERSONAL` on any violation); the deferred trigger `assert_expense_consistent` (one split, for the creator;
  the trigger also fires when `is_personal`, `created_by` or `paid_by` change); and the app (`resolveExpense`
  forces payer, participant and method for "Just me", ignoring what the client sent).
- **Private:** the `expenses` SELECT policy is `is_group_member(group_id) and (not is_personal or created_by = auth.uid())`;
  `expense_splits` is visible only when its expense is (the policy subqueries `expenses`, which applies its own RLS).
  The security-definer RPCs filter explicitly and never return someone else's personal rows or count them.
  `update_expense` / `delete_expense` answer `PF_NOT_FOUND` for anyone but the creator, admins included, and an admin
  cannot turn another person's shared expense into that person's personal one (`PF_FORBIDDEN`).
- **No effect on group money:** `private.group_balances_core` skips personal expenses, so `group_balances`,
  `my_group_summaries`, "Total spent", settle-up suggestions, `record_settlement` validation and
  `remove_group_member` are unchanged. The group's expense count uses `is_personal = false`. Group analytics and the
  CSV/history helper treat personal rows as the viewer's own only.
- **My trip spend** (`my_trip_spend(gid)`) = Σ my splits on shared live expenses + Σ my personal live expenses. Shown
  on the group page for the viewer only: "Your trip spend ₹X" with "₹A shared · ₹B personal".
- **Form:** a toggle at the top, "Split with group" / "Just me". "Just me" hides Paid by and Split. Editing can switch
  either way; the RPC enforces the invariants in both directions. Personal rows carry a "Personal" label.
- Known edge: if a member is removed, their personal expenses stay in the database but they no longer have access
  to the group (so cannot see them); re-adding them restores access.

## 7. Postgres functions

Helper functions are `security definer`, `stable`, `set search_path = ''`, and fully qualify every
object. They exist so policies on `group_members` do not recurse into themselves.

| function | purpose |
|---|---|
| `public.is_group_member(gid)` | `auth.uid()` is an active member of `gid` |
| `public.is_group_admin(gid)` | `auth.uid()` is an active admin of `gid` |
| `public.shares_group_with(uid)` | caller is active in a group where `uid` has any membership row (lets members see names of former members on old expenses) |
| `public.shares_active_group_with(uid)` | caller and `uid` are both active in one group (gate for phone/UPI) |
| `private.group_balances_core(gids uuid[])` | set-based balance computation (section 3 formulas); schema `private` is not exposed through the API |
| `private.assert_expense_consistent(eid)` | deferred check described above |
| `private.validate_splits(...)` | shared validation used by create/update expense |
| `private.validate_personal(...)` | validation for 'personal' expenses (phase 2) |
| `private.filtered_expenses(...)` | the one filter predicate behind history, group analytics and CSV (phase 2) |
| `public.handle_new_user()` | trigger on `auth.users` insert: creates the profile (name/avatar from OAuth metadata) |

Client-callable RPCs (all `security definer`, `search_path = ''`, `auth.uid()` required, execute
revoked from `public`/`anon`, granted to `authenticated`). Errors are raised with `errcode 'P0001'`
and a stable machine code as the message prefix (for example `PF_SPLIT_SUM`), mapped to friendly text
in the app.

| RPC | rules |
|---|---|
| `create_group(name, description, group_type, start_date, end_date, photos_album_url)` returns uuid | caller must be onboarded; inserts group and caller as admin in one transaction |
| `update_group(gid, ...)` | admin only; cannot change currency in Phase 1; archived allowed |
| `add_group_member(gid, uid)` | admin only; target must be an onboarded profile; reactivates a removed row; no-op error if already active |
| `remove_group_member(gid, uid)` | caller is admin, or caller = uid (leave). Locks the group row, requires target active, net = 0 exactly (else `PF_BALANCE_NOT_ZERO`), and not the last active admin (`PF_LAST_ADMIN`). Sets status removed + left_at |
| `set_member_role(gid, uid, role)` | admin only; cannot demote the last admin |
| `create_expense(...)` returns uuid | caller is an active member; see validation below |
| `update_expense(eid, ...)` | creator or admin; replaces splits; sets updated_at/by |
| `delete_expense(eid)` | creator or admin; soft delete (`deleted_at`, `deleted_by`) |
| `record_settlement(gid, paid_by, paid_to, amount, date, notes)` returns uuid | see 8 |
| `group_balances(gid)` | members only; rows (user_id, role, status, paid, owed, sent, received, net) for every membership row incl. removed |
| `my_group_summaries()` | caller's groups with member count and caller's net |
| `search_users(q, gid default null)` | see 9 |
| `save_my_profile(full_name, username, upi_id, phone)` | upserts the caller's own `profiles` row (id from `auth.uid()`, so users whose auth row predates the profile trigger can still onboard) and their payment details in one transaction; `PF_USERNAME_TAKEN`, `PF_USERNAME_INVALID`, `PF_PROFILE_INVALID`, `PF_PROFILE_SAVE` (0 rows affected is an error). The migration also backfills profiles for any `auth.users` without one |
| `my_trip_spend(gid)` | members only; (shared_paise, personal_paise) for the caller |
| `search_expenses(gid, scope, q, from, to, category, paid_by, participant, min, max, method, sort, limit, offset)` | members only; jsonb `{total, shared_paise, rows[]}`; see 18 |
| `group_analytics(gid, from, to, category, member)` | members only; jsonb; shared expenses only; see 19 |
| `my_analytics(gid, from, to, category, member)` | caller's own spending across their groups; see 19 |

**Expense RPC validation** (`create_expense` / `update_expense`; also done in TS before the call):
amount in (0, max]; description and category valid; paid_by is an active member; at least one split;
no duplicates; every split user is an active member; each split ≥ 0; Σ splits = amount; per-method
predicate from section 4; place fields both-or-neither. The group row is locked (`FOR UPDATE`) so
concurrent writes serialise. Splits are inserted in the same transaction; the deferred trigger is
the final guard.

**Edits and deletes touching former members.** If the existing expense has a payer or a split user who
is no longer active, `update_expense` and `delete_expense` raise `PF_FORMER_MEMBER`, because changing it
would alter the balance of someone whose balance was frozen at 0 on removal. Re-add the member first.

## 8. Settlement validation (`record_settlement`)

1. Caller authenticated and an active member.
2. Caller must be the payer, the payee, or a group admin (prevents a member forging payments between
   two other people).
3. `paid_by <> paid_to` (`PF_SAME_PARTY`); both active members (`PF_NOT_MEMBER`).
4. `0 < amount <= max` (`PF_AMOUNT`).
5. Group row locked, then payer's current net computed. Payer must currently owe (net < 0) and
   `amount <= -net` (`PF_EXCEEDS_OWED`). The payee's position is deliberately not checked.
6. Insert. Settlements never touch expenses.

Known caveat: the rule is checked when a settlement is recorded. Deleting or editing an expense later can
make an earlier settlement look like an overpayment (the payer's net becomes positive). Totals still sum to 0
and suggestions stay correct; the payer is simply shown as owed. Settlements cannot be voided in Phase 1.

## 9. User search (`search_users`)

Returns only `id, full_name, username, avatar_url`, max 20 rows, excluding the caller and
non-onboarded profiles. Query is trimmed and lowercased; minimum 2 characters (else empty result).
Name/username: prefix match via `like` with `%`, `_` and `\` escaped. Email: only when the query contains
`@` and matches `auth.users.email` exactly (case-insensitive); never partial. If `gid` is provided
the caller must be a member and current active members are excluded. Phone and UPI are never returned.
There is no server-side rate limiting in Phase 1 (known gap; Supabase platform limits apply).

## 10. RLS policies

RLS enabled on every table. Default privileges on Supabase grant everything to `anon`/`authenticated`,
so the migration first `REVOKE ALL` on all tables from both roles and grants back only what is listed.

| table | select | insert | update | delete |
|---|---|---|---|---|
| profiles | `id = auth.uid()` or `shares_group_with(id)` | none (trigger) | own row; column grant only `full_name, username, avatar_url` | none |
| profile_payment_details | `user_id = auth.uid()` or `shares_active_group_with(user_id)` | own | own | own |
| groups | `is_group_member(id)` | none (RPC) | none (RPC) | none |
| group_members | `is_group_member(group_id)` | none (RPC) | none (RPC) | none |
| expenses | `is_group_member(group_id)` and (`not is_personal` or `created_by = auth.uid()`) | none (RPC) | none (RPC) | none |
| expense_splits | `is_group_member(group_id)` and its expense is visible (same rule) | none (RPC) | none (RPC) | none |
| settlements | `is_group_member(group_id)` | none (RPC) | none (RPC) | none |

`anon` has no privileges at all. Because `is_group_member` requires an *active* membership, a removed
member immediately loses access to the group and everything in it.

## 11. Permission matrix

| action | non-member | member | creator of the item | admin |
|---|---|---|---|---|
| read group, members, expenses, settlements, balances | no | yes | yes | yes |
| see another member's phone/UPI | no | yes (active in same group) | | yes |
| edit group details | no | no | | yes |
| add member | no | no | | yes |
| remove member | no | self only (leave) | | yes (any, rules in 7) |
| change member role | no | no | | yes (not last admin) |
| create expense | no | yes | | yes |
| edit / delete expense | no | no | yes | yes (not someone's personal expense) |
| see someone's personal expense | no | no | yes (own only) | no |
| export CSV / view history / analytics | no | yes (own personal rows only) | | yes |
| record settlement | no | only as payer or payee | | yes (any pair) |
| delete group | not in Phase 1 (archive status exists; no UI) | | | |

## 12. Auth, middleware, routing

- `@supabase/ssr` clients: browser (`createBrowserClient`), server (`createServerClient` with
  `next/headers` cookies), middleware (refreshes the session with `getUser()` and writes cookies onto
  the response).
- Middleware matcher covers everything except static assets. Unauthenticated requests to app routes
  redirect to `/login?next=<path>`. The onboarding redirect (authenticated but no username/name yet) happens in the `(app)` layout via
  `requireOnboarded()`, not in the proxy, to avoid a database query on every request. `/login`, `/auth/callback` are public.
- `/auth/callback?code=...&next=...` calls `exchangeCodeForSession`. `next` is accepted only if it
  starts with a single `/` (open-redirect guard).
- Server code (proxy, `requireUser`, server actions, route handlers) identifies the caller with
  `supabase.auth.getClaims()` through `getSessionUser` (`src/lib/supabase/session.ts`), never `getSession()`.
  See section 22 for what that does and does not guarantee. `getUser()` is used only where fresh account data is
  wanted (the email on the profile page).
- Email auth: magic link only. `signInWithOtp` sends the link; it lands on the callback, which exchanges the
  PKCE code for a session (so it must be opened in the same browser). The login screen shows "Check your
  email" with a Resend button (disabled for 60 s) and "Use a different email". There is no code entry and no
  `verifyOtp`. `/login?error=auth` (expired, used, or different browser) shows a friendly explanation.

## 13. Environment variables

| name | scope | notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | public | project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | public | anon (publishable) key; safe in the browser because RLS protects data |
| `NEXT_PUBLIC_SITE_URL` | public | canonical site URL, used for auth redirect URLs. Optional on Vercel: falls back to `VERCEL_PROJECT_PRODUCTION_URL` (production) or `VERCEL_URL` (preview), resolved in `next.config.ts` so it is inlined at build time (`src/lib/site-url.ts`) |

Validated by Zod in `src/lib/env.ts` at import time with a clear multi-line message. No service-role
key exists anywhere in Phase 1; every privileged operation is a `security definer` function with
explicit checks. `.env*.local` is gitignored; `.env.example` is committed with placeholders only.

## 14. Error-handling strategy (FR-13.2)

- All writes go through server actions that return a discriminated union
  `{ ok: true, data } | { ok: false, message, fieldErrors? }`; they never throw to the client.
- Inputs are validated with the shared Zod schemas first (friendly field errors), then the database
  is called. Database errors pass through `toUserMessage(error)` in `src/lib/errors.ts`: known
  `PF_*` codes and a few Postgres codes (`23505` unique violation, `42501`/RLS denial, `23514` check)
  map to fixed friendly strings; anything else becomes "Something went wrong. Please try again."
  The original error is logged server-side with `console.error` (code and name only, no row data,
  no tokens). Raw `error.message`, SQL, hints, details, and stack traces are never sent to the client.
- Unexpected exceptions in rendering hit `error.tsx` boundaries with generic text; `not-found.tsx`
  is shown for groups the user cannot read (same page for "missing" and "forbidden" so existence is
  not leaked).
- Auth failures show generic text ("That link didn't work. Request a new one.").

## 15. UI design rules

Cream `#F7F5F0` background, surface `#FFFFFF`/`#FBFAF7`, text `#1C1C1A`, muted `#6B6B66`, border
`#E2DED6`, red `#B3412E` (you owe), green `#3F7A4A` (you're owed), primary buttons solid black with
cream text. Geist Sans for UI, Geist Mono with `tabular-nums` for every money amount; weights 400 and
600 only. Hairline-divided lists, 4-6 px radius, no shadows/gradients/emoji. Motion: 150 ms fades and
slides for sheets and toasts only, disabled under `prefers-reduced-motion`. Mobile-first with a bottom
nav (Groups, Analytics, Profile; "New group" lives on the Groups screen).

## 16. Settle-up screen

For each suggested transfer (from simplification of current nets): "You pay Rahul ₹450.00" (or
"Rahul pays Priya"), payee UPI ID with Copy button and a "Pay via UPI" link when the payee has one
and the viewer is the payer:
`upi://pay?pa=<upi>&pn=<name>&am=<rupees 2dp>&cu=INR&tn=<note>` with each value percent-encoded
(`encodeURIComponent` plus `!'()*`). `tn` is truncated to 50 code points. Then "Mark as paid" calls
`record_settlement` with the suggested amount. The payee's UPI ID is readable only because RLS allows
it for active co-members.

## 17. Test plan

Unit (Vitest, no DB):
- `paise`: parse (valid: `1200`, `1200.5`, `1,200.50`, `₹12,00,000`, `0.01`; invalid: empty, `-1`, `1e3`,
  `NaN`, `Infinity`, `1.234`, `.5`, `5.`, `1,2,3`, `1 2`, over max), format (Indian grouping, negatives,
  zero), round-trips over random integers.
- `split`: equal (₹100/3, ₹0.01/2, exact), percentage (rounding, totals ≠ 10000, 0%), shares, custom,
  and every validation error; property tests that Σ = total, all ≥ 0, order determinism, and the
  database predicate holds.
- `balances` + `simplify`: hand examples; randomized property tests (random groups, expenses, settlements)
  that nets sum to 0, transfers ≤ n - 1, and applying transfers zeroes every balance; determinism.
- `upi`: link format and encoding (spaces, `&`, `#`, unicode, `@`), truncation, bad amounts.
- validators: username, UPI, phone normalisation, Zod schemas, env validation, error mapping (no leak).

Database (Vitest + PGlite): stub `auth` schema (`auth.users`, `auth.uid()` reading the session
setting `request.jwt.claim.sub`), create `anon` and `authenticated` roles, apply every migration in order, then
switch identity with `set role authenticated` and `set request.jwt.claim.sub`. Cover: profile trigger;
create group; add/remove members and all removal rules; expenses of each split type; tampered splits
rejected (sum, duplicate, non-member, wrong payer, ≤ 0, method-inconsistent); edit; soft delete and
exclusion from balances; former-member rule; settlements valid and every invalid case; Σ net = 0
(including a randomized cross-check against the TS balances function using TS split output); search
privacy (no email leak, prefix only, escaping, self excluded, limit 20); payment details visibility;
RLS (non-member cannot read a group or its expenses; anon sees nothing; direct writes denied; removed
member loses access).

Phase 2 additions. Unit: CSV builder (injection prefixes, quoting, BOM, CRLF, 2-decimal rupees, duplicate names,
personal flag), URL parameter parsing and canonical query strings, analytics shaping (percentages sum to 100 including
huge totals, `<1%`, daily gap fill across month/year/leap boundaries), `resolveExpense`, auth redirect rewrite.
Database (PGlite): personal expenses (shape constraints, RPC validation, trigger, RLS invisibility to other members
and admins, no balance/summary/settlement effect with Σ net = 0, trip spend, switching shared <-> personal),
history (every filter, LIKE escaping, sort, stable paging, privacy of results and counts), analytics (totals match
`group_balances`, filters, empty output, personal exclusion/inclusion, membership checks).

Not testable here: real Supabase Auth (Google OAuth, magic links), PostgREST serialisation, Vercel
runtime, real browsers. PGlite approximates Supabase roles; `auth.users`/`auth.uid()` are stubs.
Those are listed as manual checks in `SETUP.md`.

## 18. Expense history, search and filters (FR-35 to FR-38)

`/groups/:id/expenses` is server-rendered; the filter form is a plain `GET` form, so filtered views are
shareable links that survive refresh. Parameters (all optional): `q`, `from`, `to`, `category`, `paidBy`,
`participant`, `min`, `max` (rupees), `method`, `scope` (`shared` | `personal`), `sort`
(`newest` | `oldest` | `highest` | `lowest`), `page` (25 per page).

- Every parameter is validated on its own with Zod (`src/lib/history/params.ts`): a bad value is ignored, never an
  error and never sent to the database. Dates must be real calendar dates; amounts go through `parseRupees`
  (so `1e3`, negatives and over-limit values are dropped); reversed ranges are swapped; `q` is at most 100
  characters with no control characters; a page past the end shows the last page.
- Filtering, sorting and paging happen in Postgres (`search_expenses`), no 100-row cap. Search is a case-insensitive
  substring match; `\`, `%` and `_` in the term are escaped in SQL so they are literal. Sort ties break on
  `created_at` then `id`, so paging is stable. The function returns the visible total and the shared total for the
  filtered set. Other people's personal expenses are not returned and not counted.
- The group page shows the 15 newest expenses and links to the full history.

## 19. Analytics (FR-39 to FR-45)

All aggregation is SQL over integer paise, returned as one jsonb document and validated by Zod on the way in.
Percentages are computed last, in TypeScript, for display only.

- **Group analytics** (`/groups/:id/analytics`, `group_analytics`): shared expenses only. Total spend = Σ expense
  amounts, expense count, category totals, daily totals, per-member paid / consumed / net, 5 most recent.
  Per-member `net = paid - consumed` over the filtered expenses; settlements are not included (this is spending, not
  the live balance, and the screen says so). Σ paid = Σ consumed = total, and Σ net = 0. The member filter keeps
  expenses that member paid or has a share in, at their full amounts.
- **Overall analytics** (`/analytics`, `my_analytics`): "my spending" across my groups. Each shared expense counts at
  my own split amount, each of my personal expenses at its full amount; an expense is in scope if I have a share, I
  paid it, or it is my personal expense. Shows shared vs personal, categories, daily, cumulative, and a per-group
  paid / consumed / net table. Only the viewer's personal expenses ever appear. Filters: date range, category,
  group, and "spent with" (expenses that person paid or shares). A `group` that is not one of mine is dropped.
- **Percentages:** whole numbers by largest remainder (BigInt), so they always add up to exactly 100; a non-zero
  category that would round to 0 shows "<1%". Zero-amount categories are not listed.
- **Daily series:** days without spending are filled with 0 for spans up to 120 days (honest time axis); longer
  spans plot only days with data. Cumulative is a running integer sum.
- **Charts** (Recharts, `components/app/charts.tsx`): ink for data, greys for secondary series, hairline grid, 2 px
  line, bars at most 24 px with a 4 px rounded data end, no gradients, no animation. Red/green are used only for the
  net column (owe / owed). A donut cannot be made colour-blind-safe from greys alone (the validator rejects a
  grey ramp), so identity is never colour-only: each donut is paired with a table (swatch, name, amount, %), slices
  have a 2 px gap, the ranked bar chart uses one ink colour with names on the axis, and every chart has its numbers
  in a table or list on the page. Chart axes and tooltips format paise for display only.
- Empty states (no expenses, or filters match nothing) replace the charts with a plain message and the next action.

## 20. CSV export (FR-46)

`GET /groups/:id/export?<history filters>` (route handler; active members only, 404 otherwise, 401 signed out).
It uses the same filters as the history screen. Columns: Description, Date, Category, Total amount (INR), Paid by,
Participants, one "Share: <name>" column per person who appears (duplicate names get their username), Split method,
Personal (Yes/No; only the viewer's own personal rows can appear). Amounts are rupees with exactly 2 decimals built
from integer paise. Safety: cells starting with `=`, `+`, `-`, `@`, tab or CR get a leading `'`; fields with commas,
quotes or newlines are quoted with doubled quotes; CRLF line endings; UTF-8 with a BOM so Excel reads the rupee sign and
Indic text; `Content-Disposition: attachment` with an ASCII-only file name; `Cache-Control: private, no-store`.
Capped at 20,000 rows (fetched 1,000 at a time).

## 21. Not-found and error pages

`not-found.tsx` (also for groups or expenses the viewer cannot read, so existence is not leaked), `error.tsx`
(route-level boundary: Try again / Back to Groups, shows only the digest, never the message) and `global-error.tsx`
(replaces the root layout, inline styles). All use the cream theme and link back to Groups.

## 22. Performance (navigation latency)

Production navigations took 5 to 6 seconds because every request made many sequential network round trips, from a
Vercel function that was probably far from Supabase.

- **Region.** `vercel.json` pins functions to `bom1` (Mumbai). The Vercel region should be the one closest to the
  Supabase project (ap-south-1 for a Mumbai project); change both together.
- **Auth check without a round trip.** The proxy and `requireUser` call `getClaims()`. With asymmetric JWT signing
  keys it verifies the token's signature and expiry locally against the cached JWKS and refreshes a token that is about
  to expire; with the legacy shared secret supabase-js silently falls back to asking the Auth server (the old cost, never
  less safe). Trade-off: a session that was revoked server-side (signed out on another device) stays valid here until
  its access token expires (default 1 hour), whereas `getUser()` noticed immediately. This is acceptable because
  nothing in the app is more sensitive than the data RLS already protects: every query and RPC is executed by
  Postgres/PostgREST, which verifies the JWT itself and applies `auth.uid()`, so a forged or expired token cannot read
  or write anything, whatever the app thinks. `userFromClaims` additionally rejects anonymous users, other roles and a
  malformed subject. The redirect rules are the pure `proxyDecision` (tested).
- **No chains.** The `(app)` layout checks onboarding (one profile read) while the page runs its own queries at the same
  time; pages use `requireUser` (claims only) so they do not wait for the profile. Both calls are wrapped in React
  `cache()`, so layout and page share one check per request. Within pages, independent reads use `Promise.all`:
  `loadGroup` reads the group, balances, members, recent expenses, count, settlements and trip spend together, then splits and payment
  details together (2 round trips instead of 6). Pages that need a group plus something else (history, group analytics, edit expense,
  overall analytics) fetch both at once; a non-member's failing RPC is ignored once the group row turns out to be
  missing, so the result is still the not-found page.
- **Prefetch.** All internal links are `next/link` with default prefetching; the only raw anchor is the `upi:` link.
  Nothing is `force-dynamic`. Pages that read the session are necessarily dynamic.
- **Status codes.** Because routes now have `loading.tsx`, the response status is sent before the page's data is known,
  so a not-found page (for example someone else's personal expense) is shown with status 200 and `noindex`, not 404.
  Documented Next.js behaviour; the pages are behind login so there is nothing to index.


## 23. Group invite links

**Data.** `group_invites` (migration `20261201000700_group_invites.sql`): one row per group (`group_id` pk), `token` (unique, 43-char base64url from two `gen_random_uuid()` values, about 244 bits; core Postgres only, so it behaves the same on Supabase and PGlite), `enabled`, `created_by`, `created_at`, `rotated_at`. RLS: select for admins of that group only. No write policies or grants, and `anon` has no grant at all. The token is not a column of `groups`, so no select or embed on `groups` or `group_members` can return it. The app never queries the table directly; it reads the token through `get_or_create_group_invite`.

**RPCs** (all `security definer`, `search_path = ''`, revoked from public/anon/authenticated, then granted):

| RPC | Who | Notes |
| --- | --- | --- |
| `get_or_create_group_invite(gid)` | group admin | returns `(token, enabled)`; creates enabled on first call |
| `reset_group_invite(gid)` | group admin | new token, old link dies; `created_by` becomes the resetting admin ("invited by") |
| `set_group_invite_enabled(gid, bool)` | group admin | keeps the token |
| `preview_group_invite(token)` | anon + authenticated | always one row: `valid`, group name, type, active member count, inviter first name, `already_member`. Unknown, malformed, switched-off or archived is one identical row (`valid = false`, rest null). No ids are returned and tokens cannot be guessed, so it cannot enumerate groups |
| `join_group_via_invite(token)` | authenticated, onboarded | returns group id. Active member: no-op success. Removed member: same row reactivated as `member` (history and balances untouched; their net was 0 when they left). New: inserted as `member` with `added_by` = link creator |

Errors: `PF_INVITE_INVALID` (join with an unknown, off or archived link; deliberately one message), `PF_INVITE_LIMIT`, plus `PF_AUTH`, `PF_NOT_ONBOARDED`, `PF_FORBIDDEN`.

**Abuse guard.** A user can join at most 20 groups per rolling hour (counted from `group_members.joined_at`, any route); the 21st gets `PF_INVITE_LIMIT`. Joining a group you are already in is not counted. Preview has no rate limit; it relies on the token's entropy.

**Flow.** `/invite/[token]` is public (`isPublicPath`, `proxyDecision`).
- Signed out: the page shows name, type, size and inviter, and "Sign in to join" linking to `/login?next=/invite/<token>`. `next` survives the magic-link email, the Google round trip and `/auth/callback` (all use `safeNextPath`), and the stray-`?code=` forwarder (it keeps the path as `next`).
- Fallback cookie `pf_invite` (token only; httpOnly, secure in production, sameSite lax, 7 days): the proxy sets it on a signed-out visit to a well-formed invite URL. If `next` was lost, a signed-in request for `/` with the cookie is redirected once to `/invite/<token>` and the cookie is cleared. Router prefetches never consume it. A signed-in visit to any `/invite/*` clears it; joining, "Not now" and an invalid link clear it too.
- Onboarding: a signed-in user without a profile is sent to `/onboarding?next=/invite/<token>`; `ProfileForm` returns to `next` (any same-site path) after saving.
- Signed in: a confirmation screen with "Join group" and "Not now". Joining is the server action `joinViaInvite` (POST), never a GET side effect, so link-preview crawlers and prefetch cannot join anyone. Success shows the toast "You joined <group>" on the group page. Already a member: "You're already in this group" and "Open group" (the same idempotent action, since preview deliberately returns no group id).
- Metadata: `robots: noindex, nofollow`, `referrer: no-referrer`, and no group details anywhere in metadata or OG tags.

**Settings (admins).** The "Invite link" section streams in separately (Suspense): URL from `NEXT_PUBLIC_SITE_URL`, Copy ("Copied"), Share (Web Share API, else `https://wa.me/?text=...`), on/off switch, and Reset link behind a confirmation sheet. Opening settings as an admin creates the (enabled) link if the group has none.
