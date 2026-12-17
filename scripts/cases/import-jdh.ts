/**
 * Unified validator, Turtle emitter, and local-DB loader for JDH case studies.
 *
 * Usage:
 *   npx tsx scripts/cases/import-jdh.ts --all --check
 *   npx tsx scripts/cases/import-jdh.ts --case jdh-inscriptions-as-data --check
 *   npx tsx scripts/cases/import-jdh.ts --case jdh-inscriptions-as-data --emit-ttl case.ttl [--project <id>]
 *   npx tsx scripts/cases/import-jdh.ts --all --emit-ttl ./out-ttl/
 *
 *   # Local Postgres only (127.0.0.1, project IDs must start with zz):
 *   env DATABASE_URL=postgresql://hisrepo:hisrepo@127.0.0.1:54329/hisrepo \
 *       DIRECT_URL=postgresql://hisrepo:hisrepo@127.0.0.1:54329/hisrepo \
 *       npx tsx scripts/cases/import-jdh.ts --all
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildJdhCase, JDH_CASE_SLUGS, loadJdhCaseDir, type CaseSlug } from './lib/jdh-builder';

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  if (i < 0) return undefined;
  const v = process.argv[i + 1];
  if (!v || v.startsWith('--')) throw new Error(`${name} needs a value`);
  return v;
}

const ALL = process.argv.includes('--all');
const CHECK_ONLY = process.argv.includes('--check');
const CASE_ARG = flag('--case');
const EMIT_TTL = flag('--emit-ttl');
const PROJECT_OVERRIDE = flag('--project');
const LOCALE = (process.env.CASE_LOCALE === 'ja' ? 'ja' : 'en') as 'ja' | 'en';

if (!ALL && !CASE_ARG) {
  console.error(`Specify --all or --case <slug>. Available slugs: ${JDH_CASE_SLUGS.join(', ')}`);
  process.exit(2);
}
if (ALL && PROJECT_OVERRIDE) {
  console.error('--project cannot be combined with --all');
  process.exit(2);
}

const slugs: CaseSlug[] = ALL
  ? [...JDH_CASE_SLUGS]
  : (() => {
      if (!(JDH_CASE_SLUGS as readonly string[]).includes(CASE_ARG!)) {
        throw new Error(`unknown case "${CASE_ARG}". Available: ${JDH_CASE_SLUGS.join(', ')}`);
      }
      return [CASE_ARG as CaseSlug];
    })();

async function main() {
  const built = slugs.map((slug) => {
    const dir = join(__dirname, slug);
    const { caseFile, refs } = loadJdhCaseDir(dir);
    return { slug, data: buildJdhCase(caseFile, refs, slugs.length === 1 ? PROJECT_OVERRIDE : undefined) };
  });

  for (const { slug, data } of built) {
    console.log(
      `[${slug}] project ${data.projectId}: ${data.subjects.length} records (${data.curatedCount} curated + ${data.referenceCount} cited works), ${data.citingLinkCount} citing links`
    );
    console.log(' ', data.countsByType);
  }

  if (CHECK_ONLY) return;

  if (EMIT_TTL) {
    const { serializeTurtle } = await import('../../src/lib/rdf/serialize');
    if (built.length === 1 && EMIT_TTL.endsWith('.ttl')) {
      const sorted = [...built[0].data.subjects].sort((a, b) => (a.uri < b.uri ? -1 : a.uri > b.uri ? 1 : 0));
      writeFileSync(EMIT_TTL, await serializeTurtle(sorted));
      console.log(`wrote ${EMIT_TTL}: ${sorted.length} subjects, graph ${built[0].data.graphUri}`);
      return;
    }
    mkdirSync(EMIT_TTL, { recursive: true });
    for (const { slug, data } of built) {
      const sorted = [...data.subjects].sort((a, b) => (a.uri < b.uri ? -1 : a.uri > b.uri ? 1 : 0));
      const outPath = join(EMIT_TTL, `${slug}.ttl`);
      writeFileSync(outPath, await serializeTurtle(sorted));
      console.log(`wrote ${outPath}: ${sorted.length} subjects, graph ${data.graphUri}`);
    }
    return;
  }

  if (!process.env.DATABASE_URL?.includes('127.0.0.1')) {
    throw new Error('refusing to run against a non-local DB (DATABASE_URL must point at 127.0.0.1)');
  }
  for (const { data } of built) {
    if (!/^zz[a-z0-9]*$/.test(data.projectId)) {
      throw new Error(`local DB load requires project id starting with zz: ${data.projectId}`);
    }
  }

  const { prisma } = await import('../../src/lib/db');
  const { ensureProject, ingestSubjects } = await import('../../src/lib/store/resources');
  const { installStandardProfiles, createProfile } = await import('../../src/lib/store/profiles');
  const { parseProfileInput } = await import('../../src/lib/store/profile-input');
  const { STANDARD_PROFILES, standardProfileInput } = await import('../../src/lib/profiles/standard/profiles');

  try {
    for (const { slug, data } of built) {
      const P = data.projectId;
      await prisma.resourceRevision.deleteMany({ where: { resource: { projectId: P } } });
      await prisma.resource.deleteMany({ where: { projectId: P } });
      await prisma.projectMember.deleteMany({ where: { projectId: P } });
      await ensureProject(P);
      await prisma.project.update({ where: { id: P }, data: { title: data.projectTitle } });
      for (const sp of STANDARD_PROFILES) {
        const body = standardProfileInput(
          { ...sp, fields: [...sp.fields, { template: 'recordSource' }, { template: 'sourceLocator' }] },
          LOCALE
        );
        const parsed = parseProfileInput(body, { requireTargetClass: true });
        if (!parsed.ok) throw new Error(`profile ${sp.id}: ${parsed.errors[0].message}`);
        await createProfile(P, parsed.value, 'case-import');
      }
      await installStandardProfiles(P, 'case-import', { locale: LOCALE });
      const stats = await ingestSubjects(P, data.subjects, 'case-import');
      await prisma.projectMember.create({
        data: { projectId: P, userId: 'demouser', permissions: ['read', 'write', 'admin'], verifiedAt: new Date() },
      });
      console.log(`[${slug}] loaded into local DB project ${P}:`, stats);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
