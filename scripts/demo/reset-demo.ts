/**
 * DEMO / LOCAL ONLY. Wipe project "demo1" in the local DB and load demo-data.ttl.
 * DEMO_PROJECT_ID=<id> loads the same data into another project (IRIs rebased).
 * Also grants the demo user write access (so API-key calls work in the demo).
 * DEMO_DATA=none starts the project empty (use case C: scripts/demo/seed/seed-usecase-c.zsh),
 * DEMO_PROJECT_TITLE=<title> names it (pass the same to the mock RDM).
 *
 *   npm run demo:reset
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { prisma } from '../../src/lib/db';
import { parseTurtle } from '../../src/lib/rdf/turtle';
import { ensureProject, ingestSubjects } from '../../src/lib/store/resources';

if (!process.env.DATABASE_URL?.includes('127.0.0.1')) throw new Error('refusing to run against a non-local DB');
const P = process.env.DEMO_PROJECT_ID ?? 'demo1';
if (!/^[a-z0-9]+$/i.test(P)) throw new Error('DEMO_PROJECT_ID must be alphanumeric');

/** demo-data.ttl for project P. Other projects get their own base IRI and resource UUIDs (ids are global). */
function demoTurtle(): string {
  const text = readFileSync(join(__dirname, 'demo-data.ttl'), 'utf8');
  if (P === 'demo1') return text;
  const ids = new Map<string, string>();
  return text
    .replace('@base <https://api.rdm.nii.ac.jp/v2/nodes/demo1/>', `@base <https://api.rdm.nii.ac.jp/v2/nodes/${P}/>`)
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, (m) => {
      if (!ids.has(m)) ids.set(m, randomUUID());
      return ids.get(m)!;
    });
}

async function main() {
  await prisma.resourceRevision.deleteMany({ where: { resource: { projectId: P } } });
  await prisma.resource.deleteMany({ where: { projectId: P } });
  await prisma.projectMember.deleteMany({ where: { projectId: P } });
  const empty = process.env.DEMO_DATA === 'none';
  if (empty) await ensureProject(P);
  const stats = empty ? { empty: true } : await ingestSubjects(P, parseTurtle(demoTurtle()), 'demouser');
  await prisma.project.update({ where: { id: P }, data: { title: process.env.DEMO_PROJECT_TITLE || '近世村落文書の調査（デモ）' } });
  await prisma.projectMember.create({
    data: { projectId: P, userId: 'demouser', permissions: ['read', 'write', 'admin'], verifiedAt: new Date() },
  });
  console.log(`${P} reset:`, stats);
}
main().finally(() => prisma.$disconnect());
