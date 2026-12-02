/**
 * PGlite harness: stubs Supabase's auth schema and roles, applies every migration in order,
 * and lets tests act as a given user (RLS applies because we SET ROLE authenticated).
 *
 * Migrations are applied as a NON-superuser owner role, like Supabase's \`postgres\` role. A superuser owner hid a
 * production bug (a deferred trigger firing as \`authenticated\` without rights on schema private), so the owner here
 * only gets the privileges Supabase gives it.
 *
 * Emulation limits: auth.users / auth.uid() are stubs; roles are plain NOLOGIN roles;
 * PostgREST (HTTP, JWT parsing, column-level API behaviour) is not involved.
 */
import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import path from "node:path";

const MIGRATIONS = path.resolve(import.meta.dirname, "../../supabase/migrations");

const AUTH_STUB = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  raw_user_meta_data jsonb not null default '{}'::jsonb
);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to anon, authenticated;
grant usage on schema public to anon, authenticated;
-- Owner of everything the migrations create: not a superuser (Supabase's postgres role isn't either).
create role app_owner nologin nosuperuser;
grant create, usage on schema public to app_owner;
do $$ begin execute format('grant create on database %I to app_owner', current_database()); end $$;
grant usage on schema auth to app_owner;
grant select, references, trigger on auth.users to app_owner;
grant execute on function auth.uid() to app_owner;
-- Supabase default privileges: new public objects are granted to API roles. Mimic them.
alter default privileges for role app_owner in schema public grant all on tables to anon, authenticated;
alter default privileges for role app_owner in schema public grant all on functions to anon, authenticated, public;
`;

export type Row = Record<string, unknown>;

export class TestDb {
  constructor(public db: PGlite) {}

  static async create(): Promise<TestDb> {
    // Return int8 (bigint) as strings so large paise values never lose precision in tests.
    const db = new PGlite({ parsers: { 20: (v: string) => v } });
    await db.exec(AUTH_STUB);
    const files = fs.readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort();
    await db.exec("set role app_owner;");
    for (const f of files) await db.exec(fs.readFileSync(path.join(MIGRATIONS, f), "utf8"));
    await db.exec("reset role;");
    return new TestDb(db);
  }

  /** Superuser (bypasses RLS). For setup and assertions on raw data. */
  async admin<T = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
    await this.db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);");
    return (await this.db.query<T>(sql, params)).rows;
  }

  /** Run as an authenticated user. */
  async as<T = Row>(userId: string, sql: string, params: unknown[] = []): Promise<T[]> {
    await this.db.exec("reset role;");
    await this.db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId]);
    await this.db.exec("set role authenticated;");
    try {
      return (await this.db.query<T>(sql, params)).rows;
    } finally {
      await this.db.exec("reset role;");
    }
  }

  /** Run as the anon role (no JWT). */
  async anon<T = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
    await this.db.exec("reset role; select set_config('request.jwt.claim.sub', '', false); set role anon;");
    try {
      return (await this.db.query<T>(sql, params)).rows;
    } finally {
      await this.db.exec("reset role;");
    }
  }

  /** Error message (or "") from running as a user. */
  async asErr(userId: string, sql: string, params: unknown[] = []): Promise<string> {
    try {
      await this.as(userId, sql, params);
      return "";
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  }

  async createUser(email: string, name: string | null, username: string | null, meta: Row = {}): Promise<string> {
    const rows = await this.admin<{ id: string }>(
      "insert into auth.users (email, raw_user_meta_data) values ($1, $2::jsonb) returning id",
      [email, JSON.stringify({ ...(name ? { full_name: name } : {}), ...meta })],
    );
    const id = rows[0].id;
    if (username) {
      await this.as(id, "update public.profiles set username = $1, full_name = coalesce(full_name, $2) where id = $3", [username, name ?? username, id]);
    }
    return id;
  }
}

export const toGroupJson = (splits: { userId: string; amountPaise: number; inputValue: number | null }[]) =>
  JSON.stringify(splits.map((s) => ({ user_id: s.userId, amount_paise: s.amountPaise, input_value: s.inputValue })));
