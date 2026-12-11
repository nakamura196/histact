import { writeFileSync } from 'node:fs';
import { lookup } from '../../../src/lib/bibliography/lookup';
import { parseIdentifier, bibliographyValues } from '../../../src/lib/bibliography';
const UA = { 'User-Agent': 'HistAct/1.0 (+https://histact.ldas.jp)' };
const DOIS = process.argv[2].split(',');
const ISBNS = process.argv[3].split(',');
const out: any[] = [];
async function j(url: string, h: Record<string,string> = {}) { const r = await fetch(url, { headers: { ...UA, ...h } }); if (!r.ok) return null; return r.json().catch(() => null); }
for (const d of DOIS) {
  const row: any = { id: d };
  const ra = await j('https://doi.org/doiRA/' + d); row.ra = ra?.[0]?.RA;
  const csl = await j('https://doi.org/' + d, { Accept: 'application/vnd.citationstyles.csl+json' });
  row.cslKeys = csl ? Object.keys(csl).sort() : null; row.cslType = csl?.type;
  if (row.ra === 'JaLC') { const jl = await j('https://api.japanlinkcenter.org/dois/' + encodeURIComponent(encodeURIComponent(d))); const data = jl?.data; row.jalcKeys = data ? Object.keys(data).sort() : null; row.jalcType = data?.content_type; }
  try { const b = await lookup(parseIdentifier(d)!); row.kind = b.kind; row.source = b.source; row.title = b.title; row.fields = bibliographyValues(b).map((f) => f.field); row.authors = b.authors; row.container = b.containerTitle; } catch (e: any) { row.error = String(e?.reason ?? e?.message); }
  out.push(row); console.log(d, row.ra, row.kind, row.fields?.join(' '), row.error ?? '');
}
for (const i of ISBNS) {
  const row: any = { id: i };
  try { const b = await lookup(parseIdentifier(i)!); row.kind = b.kind; row.source = b.source; row.title = b.title; row.reading = b.titleReading; row.fields = bibliographyValues(b).map((f) => f.field); row.authors = b.authors; } catch (e: any) { row.error = String(e?.reason ?? e?.message); }
  out.push(row); console.log(i, row.source, row.fields?.join(' '), row.error ?? '');
}
writeFileSync('/private/tmp/claude-501/-Users-nakamura-git-ogawa/6cb75e33-b448-4a3e-931b-55b7db03f4c3/scratchpad/measure/result.json', JSON.stringify(out, null, 1));
