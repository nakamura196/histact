/**
 * CPU of GET /api/projects/{id}/stats without auth, against the local DB.
 *
 *   npx tsx scripts/dev/bench-stats.ts <projectId>... [--n 40]
 *   (DATABASE_URL defaults to the local docker DB on 127.0.0.1:54329)
 *
 * Every iteration runs inside runWithDatabase() with a fresh PrismaClient and
 * connection, as one Worker request does, and reports the median CPU time
 * (process.cpuUsage, user + system) of the process. Node's CPU is not the
 * Workers' CPU, so compare variants with each other, not with `wrangler tail`.
 * `baseline` is the same scope with one `SELECT 1`.
 */
import { prisma, runWithDatabase } from '@/lib/db';
import { statsReport } from '@/lib/store/stats';

const url = process.env.DATABASE_URL ?? 'postgresql://hisrepo:hisrepo@127.0.0.1:54329/hisrepo';
const args = process.argv.slice(2);
const nAt = args.indexOf('--n');
const n = nAt >= 0 ? Number(args.splice(nAt, 2)[1]) : 40;
const projects = args;

async function measure(task: () => Promise<unknown>): Promise<{ cpu: number; wall: number }> {
  const c0 = process.cpuUsage();
  const t0 = performance.now();
  const { close } = await runWithDatabase(url, task);
  const c = process.cpuUsage(c0);
  const wall = performance.now() - t0;
  await close();
  return { cpu: (c.user + c.system) / 1000, wall };
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

async function run(label: string, task: () => Promise<unknown>) {
  for (let i = 0; i < 5; i++) await measure(task);
  const rs: Array<{ cpu: number; wall: number }> = [];
  for (let i = 0; i < n; i++) rs.push(await measure(task));
  console.log(`${label.padEnd(28)} cpu ${median(rs.map((r) => r.cpu)).toFixed(2)} ms  wall ${median(rs.map((r) => r.wall)).toFixed(2)} ms`);
}

async function main() {
  await run('baseline (SELECT 1)', () => prisma.$queryRaw`SELECT 1`);
  for (const id of projects) await run(`stats ${id}`, () => statsReport(id, 20, false));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
