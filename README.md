# Paisa Follows

A free expense-splitting web app for groups (trips, roommates, friends), built for India with INR
amounts. Track who paid, split four ways (equal, percentage, shares, exact amounts), see who owes
whom, and settle up through UPI with the fewest payments. Paisa Follows never moves money itself.

Status: Phases 1 and 2 (auth, groups, expenses, personal expenses, balances, settle-up, search and filters,
analytics, CSV export). Maps come later.

## Principles

- Money is stored as integer paise, never floats.
- Rules are enforced twice: in TypeScript for instant feedback and in Postgres so data cannot go wrong.
- Row Level Security on every table; no service-role key.

## Quick start

See [docs/SETUP.md](docs/SETUP.md) for Supabase, Google OAuth and Vercel setup, and
[docs/LLD.md](docs/LLD.md) for the design (schema, RLS, algorithms, test plan).

```bash
cp .env.example .env.local   # fill in Supabase values
npm install
npm run dev
npm test
```

## Scripts

| command | purpose |
|---|---|
| `npm run dev` | start the dev server |
| `npm run build` | production build |
| `npm run lint` | ESLint |
| `npm test` | unit tests and PGlite database tests |
