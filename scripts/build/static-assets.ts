/**
 * Writes the generated static files into web/dist (run by `npm run web:build`
 * after `vite build`):
 *   - openapi.json: the OpenAPI 3.1 document. The Worker answers
 *     GET /api/openapi.json by returning this asset, so zod (800 KB) and the
 *     schema code stay out of the Worker bundle and out of its CPU budget.
 *   - sitemap.xml: the public pages (home, about, API reference) in both
 *     languages. Everything else needs a login.
 *   - robots.txt: points crawlers at the sitemap.
 *
 * Usage: tsx scripts/build/static-assets.ts [outDir]   (SITE_URL sets the origin)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildOpenApiDocument } from '../../src/lib/openapi';

const outDir = resolve(process.argv[2] ?? 'web/dist');
const site = (process.env.SITE_URL ?? 'https://histact.ldas.jp').replace(/\/+$/, '');
mkdirSync(outDir, { recursive: true });

writeFileSync(resolve(outDir, 'openapi.json'), JSON.stringify(buildOpenApiDocument()));

// Japanese has no prefix, English is under /en (same URLs as the app).
const publicPages = ['', '/about', '/api-docs'];
const loc = (lang: 'ja' | 'en', page: string) => `${site}${lang === 'en' ? '/en' : ''}${page}` || `${site}/`;
const entry = (lang: 'ja' | 'en', page: string) =>
  [
    '  <url>',
    `    <loc>${page === '' && lang === 'ja' ? `${site}/` : loc(lang, page)}</loc>`,
    `    <xhtml:link rel="alternate" hreflang="ja" href="${page === '' ? `${site}/` : loc('ja', page)}"/>`,
    `    <xhtml:link rel="alternate" hreflang="en" href="${loc('en', page)}"/>`,
    '  </url>',
  ].join('\n');
const sitemap = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
  ...publicPages.flatMap((p) => [entry('ja', p), entry('en', p)]),
  '</urlset>',
  '',
].join('\n');
writeFileSync(resolve(outDir, 'sitemap.xml'), sitemap);
writeFileSync(resolve(outDir, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${site}/sitemap.xml\n`);
console.log(`static assets written to ${outDir}: openapi.json, sitemap.xml, robots.txt`);
