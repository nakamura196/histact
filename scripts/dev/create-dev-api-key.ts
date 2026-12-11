/**
 * LOCAL DB ONLY. Create an API key for a fake user and grant it write access
 * to the given projects, so write APIs can be exercised without GakuNin login.
 *
 *   npm run dev:key -- zzexample zzexample2
 *   curl -H "Authorization: Bearer <printed key>" ...
 */
import { prisma } from '../../src/lib/db';
import { generateApiKey } from '../../src/lib/api-keys/generator';
import { ensureProject } from '../../src/lib/store/resources';

if (!process.env.DATABASE_URL?.includes('127.0.0.1')) throw new Error('refusing to run against a non-local DB');

async function main() {
  const projects = process.argv.slice(2);
  const userId = process.env.DEV_USER_ID ?? 'local-dev-user';
  const key = generateApiKey();
  await prisma.apiKey.create({ data: { userId, hash: key.hash, prefix: key.prefix, label: 'local dev' } });
  for (const projectId of projects) {
    await ensureProject(projectId);
    await prisma.projectMember.upsert({
      where: { projectId_userId: { projectId, userId } },
      create: { projectId, userId, permissions: ['read', 'write', 'admin'], verifiedAt: new Date() },
      update: { permissions: ['read', 'write', 'admin'], verifiedAt: new Date() },
    });
  }
  console.log(key.plaintext);
}
main().finally(() => prisma.$disconnect());
