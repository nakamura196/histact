/**
 * DEMO / LOCAL ONLY. Empty the demo project (no records, no form settings) for the
 * manual's use-case videos, which enter a research story from scratch.
 * The demo user stays a member with write access.
 *
 *   DEMO_PROJECT_ID=demo1 npx tsx scripts/manual/reset-empty.ts   (with the local DATABASE_URL)
 */
import { prisma } from '../../src/lib/db';
import { ensureProject } from '../../src/lib/store/resources';

if (!process.env.DATABASE_URL?.includes('127.0.0.1')) throw new Error('refusing to run against a non-local DB');
const P = process.env.DEMO_PROJECT_ID ?? 'demo1';
if (!/^[a-z0-9]+$/i.test(P)) throw new Error('DEMO_PROJECT_ID must be alphanumeric');

async function main() {
  await ensureProject(P);
  await prisma.resourceRevision.deleteMany({ where: { resource: { projectId: P } } });
  await prisma.resource.deleteMany({ where: { projectId: P } });
  await prisma.projectMember.deleteMany({ where: { projectId: P } });
  await prisma.project.update({ where: { id: P }, data: { title: process.env.DEMO_PROJECT_TITLE ?? '近世村落文書の調査（デモ）' } });
  await prisma.projectMember.create({
    data: { projectId: P, userId: 'demouser', permissions: ['read', 'write', 'admin'], verifiedAt: new Date() },
  });
  console.log(`${P} emptied`);
}
main().finally(() => prisma.$disconnect());
