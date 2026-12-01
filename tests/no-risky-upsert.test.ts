/**
 * `.upsert()` through PostgREST emits `ON CONFLICT DO UPDATE SET <every column>`, which fails with 42501 on any table
 * where `authenticated` has only column-level UPDATE (profiles, profile_payment_details). Use an RPC instead.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const SRC = path.resolve(import.meta.dirname, "../src");

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(d.name) ? [p] : [];
  });
}

describe("app source", () => {
  const files = walk(SRC).map((f) => ({ f, text: fs.readFileSync(f, "utf8") }));

  it("never calls .upsert( (column-level grants make the generated SQL fail)", () => {
    expect(files.filter((x) => /\.upsert\s*\(/.test(x.text)).map((x) => x.f)).toEqual([]);
  });

  it("makes no direct table writes at all: every write is an RPC", () => {
    const direct = files.filter((x) => /\.from\(\s*["'`][\w]+["'`]\s*\)\s*\.(insert|update|delete)\s*\(/.test(x.text.replace(/\s+/g, " ")));
    expect(direct.map((x) => x.f)).toEqual([]);
  });
});
