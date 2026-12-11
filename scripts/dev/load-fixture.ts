/**
 * LOCAL DB ONLY. Merge a Turtle file into a project.
 *
 *   npm run dev:fixture -- <file.ttl> <projectId>
 */
import { readFileSync } from 'node:fs';
import { prisma } from '../../src/lib/db';
import { parseTurtle } from '../../src/lib/rdf/turtle';
import { ingestSubjects } from '../../src/lib/store/resources';

if (!process.env.DATABASE_URL?.includes('127.0.0.1')) throw new Error('refusing to run against a non-local DB');

async function main() {
  const [file, projectId] = process.argv.slice(2);
  if (!file || !projectId) throw new Error('usage: load-fixture.ts <file.ttl> <projectId>');
  console.log(await ingestSubjects(projectId, parseTurtle(readFileSync(file, 'utf8')), 'local-dev-user'));
}
main().finally(() => prisma.$disconnect());
