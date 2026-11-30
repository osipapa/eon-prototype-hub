// supabaseStore against a stand-in for the supabase-js query chain: which
// columns each read asks for, since prototype_html is the expensive one.
import { assert, assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { createHtmlCache } from "./cache.ts";
import { sha256Hex } from "./lib.ts";
import { supabaseStore } from "./store.ts";

type Row = { id: string; slug: string; title: string; prototype_html: string | null; html_version: number; controls: unknown[]; defaults: Record<string, unknown> };

function fakeDb(row: Row) {
  const selects: string[] = [];
  const read = async (fields: string) => {
    const out: Record<string, unknown> = {};
    for (const field of fields.split(",")) {
      if (field === "html_bytes") out[field] = new TextEncoder().encode(row.prototype_html ?? "").length;
      else if (field === "html_sha256") out[field] = row.prototype_html == null ? null : await sha256Hex(row.prototype_html);
      else out[field] = row[field as keyof Row];
    }
    return out;
  };
  const db = {
    from: () => ({
      select(fields: string) {
        selects.push(fields);
        let match = true;
        const query = {
          eq: (column: string, value: unknown) => { match &&= row[column as keyof Row] === value; return query; },
          maybeSingle: async () => ({ data: match ? await read(fields) : null, error: null }),
        };
        return query;
      },
      update(patch: Partial<Row>) {
        let match = true;
        const query = {
          eq: (column: string, value: unknown) => { match &&= row[column as keyof Row] === value; return query; },
          select: () => {
            if (!match) return Promise.resolve({ data: [], error: null });
            Object.assign(row, patch);
            row.html_version += 1;
            return Promise.resolve({ data: [{ html_version: row.html_version }], error: null });
          },
        };
        return query;
      },
    }),
  };
  const downloads = () => selects.filter((fields) => fields.split(",").includes("prototype_html")).length;
  return { db: db as unknown as SupabaseClient, selects, downloads };
}

const row = (html: string | null): Row => ({ id: "p1", slug: "home", title: "Home", prototype_html: html, html_version: html == null ? 0 : 1, controls: [], defaults: {} });

Deno.test("meta never asks for the HTML", async () => {
  const { db, downloads } = fakeDb(row("<p>a</p>"));
  const meta = await supabaseStore(db, "u1", createHtmlCache()).meta("home");
  assertEquals(meta, { id: "p1", slug: "home", title: "Home", html_version: 1, controls: [], defaults: {}, size: 8, sha256: await sha256Hex("<p>a</p>") });
  assertEquals(downloads(), 0);
  assertEquals(await supabaseStore(db, "u1", createHtmlCache()).meta("nope"), null);
});

Deno.test("the HTML is downloaded once, then reused while its checksum matches", async () => {
  const { db, downloads } = fakeDb(row("<p>a</p>"));
  const cache = createHtmlCache();
  const first = await supabaseStore(db, "u1", cache).get("home");
  assertEquals(first?.prototype_html, "<p>a</p>");
  assertEquals(first?.sha256, await sha256Hex("<p>a</p>"));
  // A later request: its own store, the same worker cache.
  const second = await supabaseStore(db, "u1", cache).get("home");
  assertEquals(second?.prototype_html, "<p>a</p>");
  assertEquals(second?.html_version, 1);
  assertEquals(downloads(), 1);
});

Deno.test("a teammate's save changes the checksum, so the HTML is downloaded again", async () => {
  const data = row("<p>a</p>");
  const { db, downloads } = fakeDb(data);
  const cache = createHtmlCache();
  await supabaseStore(db, "u1", cache).get("home");
  data.prototype_html = "<p>theirs</p>";
  data.html_version = 2;
  const next = await supabaseStore(db, "u1", cache).get("home");
  assertEquals(next?.prototype_html, "<p>theirs</p>");
  assertEquals(next?.html_version, 2);
  assertEquals(downloads(), 2);
});

Deno.test("after a save, the next read starts from what was saved without a download", async () => {
  const { db, downloads } = fakeDb(row("<p>a</p>"));
  const cache = createHtmlCache();
  const store = supabaseStore(db, "u1", cache);
  const before = await store.get("home");
  assertEquals(await store.swap(before!.id, "<p>b</p>", 1), 2);
  assertEquals(await store.swap(before!.id, "<p>stale</p>", 1), null);
  const after = await supabaseStore(db, "u1", cache).get("home");
  assertEquals(after?.prototype_html, "<p>b</p>");
  assertEquals(after?.html_version, 2);
  assertEquals(downloads(), 1);
});

Deno.test("a prototype with no HTML reads as null, and a missing one as not found", async () => {
  const { db } = fakeDb(row(null));
  const store = supabaseStore(db, "u1", createHtmlCache());
  const empty = await store.get("home");
  assert(empty && empty.prototype_html === null);
  assertEquals(await store.get("nope"), null);
});
