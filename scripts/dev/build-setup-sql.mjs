#!/usr/bin/env node
// Regenerates supabase/setup.sql (one SQL Editor file for a NEW, empty Supabase project) from supabase/migrations.
// Run after adding a migration:  node scripts/dev/build-setup-sql.mjs
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const dir = new URL('../../supabase/migrations/', import.meta.url);
const files = readdirSync(dir).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
const parts = files.map((f) => `-- ===== ${f} =====\n${readFileSync(new URL(f, dir), 'utf8').trim()}\n`);
const history = files.map((f) => { const [, v, n] = /^(\d+)_(.+)\.sql$/.exec(f); return `  ('${v}', '${n}')`; }).join(',\n');
const out = `-- RJ Power Solutions — complete database setup for a NEW, empty Supabase project.
-- Paste the whole file into Dashboard → SQL Editor → Run. Generated from supabase/migrations by
-- scripts/dev/build-setup-sql.mjs (do not edit by hand).
-- Creates: tables, relationships, functions, RLS policies, API grants, the private "proofs" bucket and the
-- 9 system expense categories. Creates NO users, sites or records.
-- Runs in one transaction: on a database that is already set up it stops at the first table and changes nothing.

begin;

-- migration history table (also referenced by the developer console's schema version)
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);

${parts.join('\n')}
-- ===== migration history (so \`supabase db push\` knows these are applied) =====
insert into supabase_migrations.schema_migrations (version, name) values
${history}
on conflict (version) do nothing;

commit;
`;
writeFileSync(new URL('../../supabase/setup.sql', import.meta.url), out);
console.log(`supabase/setup.sql written (${files.length} migrations)`);
