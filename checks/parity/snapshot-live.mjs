#!/usr/bin/env node
// Mirrors the live site into <outDir> using the static-host layout
// (posts/<slug>.html), so it can be used as a frozen reference:
//   node checks/parity/snapshot-live.mjs /tmp/live-snapshot
//   node checks/parity/parity.mjs dist --live-dir /tmp/live-snapshot
// Also saves every non-generated file under ./public (so supervirus/* etc. are part
// of the reference); pass a public dir as 4th arg to override.
// Run it BEFORE cutover; once Discourse posts are edited the live HTML moves on.
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { parseSitemap, SITE_ORIGIN } from './lib.mjs';

const out = process.argv[2] && path.resolve(process.argv[2]);
if (!out) {
  console.error('Usage: snapshot-live.mjs <emptyOutDir> [baseUrl]');
  process.exit(2);
}
const base = (process.argv[3] ?? SITE_ORIGIN).replace(/\/$/, '');

const get = async (p) => {
  const res = await fetch(base + p, { signal: AbortSignal.timeout(60000) });
  if (res.status !== 200) throw new Error(`${p}: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
};
const put = (rel, buf) => {
  const f = path.resolve(out, rel);
  if (!f.startsWith(out + path.sep))
    throw new Error(`refusing to write outside outDir: ${rel}`);
  mkdirSync(path.dirname(f), { recursive: true });
  writeFileSync(f, buf);
};

const sitemap = await get('/sitemap.xml');
put('sitemap.xml', sitemap);
const paths = new Set([
  '/',
  '/feed.xml',
  '/robots.txt',
  '/favicon.ico',
  '/headshot.png',
  '/supervirus/index.html'
]);
for (const u of parseSitemap(sitemap.toString('utf8')))
  paths.add(new URL(u).pathname.replace(/\/+$/, '') || '/');
const publicDir = path.resolve(process.argv[4] ?? 'public');
const GENERATED = new Set(['feed.xml', 'sitemap.xml', 'robots.txt']);
const DROPPED = new Set(['sylvershine']); // removed from the site on purpose
const walk = (dir, rel = '') =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? walk(path.join(dir, e.name), `${rel}${e.name}/`)
      : [`${rel}${e.name}`]
  );
if (existsSync(publicDir)) {
  for (const rel of walk(publicDir)) {
    if (!GENERATED.has(rel) && !DROPPED.has(rel.split('/')[0]))
      paths.add(`/${rel}`);
  }
}
for (const p of paths) {
  const rel =
    p === '/'
      ? 'index.html'
      : /\.[a-z0-9]+$/i.test(p)
        ? p.slice(1)
        : `${p.slice(1)}.html`;
  put(rel, await get(p));
  console.log(`saved ${p} -> ${rel}`);
}
