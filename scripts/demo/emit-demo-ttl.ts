/**
 * Write the fictional demo data (demo-data.ttl) as Turtle for one project, for the CLI walkthrough
 * (docs/api/cli-guide.md). No database, no network.
 *
 *   npx tsx scripts/demo/emit-demo-ttl.ts --project <id> -o case.ttl
 *
 * Record ids are global across projects, so the base IRI is rebased to the project and every UUID is
 * replaced by one derived from (project id, old UUID). The same project id always gives the same file.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const P = arg('--project');
const OUT = arg('-o') ?? arg('--out');
if (!P || !OUT) {
  console.error('usage: npx tsx scripts/demo/emit-demo-ttl.ts --project <id> -o <file.ttl>');
  process.exit(2);
}
if (!/^[a-z0-9]+$/i.test(P)) {
  console.error('--project must be alphanumeric');
  process.exit(2);
}

/** A UUID (version 5 layout) derived from the project id and the original UUID. */
function derivedUuid(old: string): string {
  const h = createHash('sha1').update(`histact-demo:${P}:${old.toLowerCase()}`).digest();
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

const graph = `https://api.rdm.nii.ac.jp/v2/nodes/${P}/`;
const text = readFileSync(join(__dirname, 'demo-data.ttl'), 'utf8')
  .replace('@base <https://api.rdm.nii.ac.jp/v2/nodes/demo1/>', `@base <${graph}>`)
  .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, derivedUuid);
writeFileSync(OUT, text);
console.log(`wrote ${OUT}: graph ${graph}`);
