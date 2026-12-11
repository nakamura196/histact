import { AsyncLocalStorage } from 'node:async_hooks';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

// PrismaClient runs with the JS query compiler (engineType = "client"), so it
// needs a driver adapter. We use node-postgres (pg).
//
// Two runtimes share this module:
//
// - Node (scripts, tests, the CLI's local tools): one client for the process, from
//   process.env.DATABASE_URL, as before.
// - Cloudflare Workers (worker/): a TCP connection opened while serving one
//   request cannot be used by another request, so the worker wraps every
//   request (and every cron run) in runWithDatabase(). The client is created
//   lazily on first use inside that scope and closed when the scope ends.
//
// Code everywhere keeps importing `prisma` from here; the proxy picks the
// right client.

function createClient(connectionString: string | undefined): PrismaClient {
  const adapter = new PrismaPg({ connectionString });
  return new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });
}

type Scope = { connectionString: string; client?: PrismaClient; pending: Promise<unknown>[] };
const scopes = new AsyncLocalStorage<Scope>();
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

/**
 * Run `fn` with a request-scoped PrismaClient (Workers). The connection is
 * closed after `fn` settles and after any work started with runInBackground();
 * pass the returned promise of the close to ctx.waitUntil() so the response is
 * not delayed.
 */
export async function runWithDatabase<T>(
  connectionString: string,
  fn: () => Promise<T>
): Promise<{ result: T; close: () => Promise<void> }> {
  const scope: Scope = { connectionString, pending: [] };
  const result = await scopes.run(scope, fn);
  return {
    result,
    close: async () => {
      // Background tasks may start more background tasks; drain until none are left.
      while (scope.pending.length) await Promise.allSettled(scope.pending.splice(0));
      await scope.client?.$disconnect().catch(() => {});
    },
  };
}

/**
 * Run `task` after the response has been sent. Inside a worker request it
 * keeps the request's database connection open until the task settles (the
 * CPU it uses still counts towards the request). Under Node it simply runs
 * detached. Failures are logged, never thrown.
 */
export function runInBackground(label: string, task: () => Promise<unknown>): void {
  const run = Promise.resolve()
    .then(task)
    .catch((err) => console.warn(`background task failed (${label})`, err));
  scopes.getStore()?.pending.push(run);
}

function current(): PrismaClient {
  const scope = scopes.getStore();
  if (scope) {
    scope.client ??= createClient(scope.connectionString);
    return scope.client;
  }
  globalForPrisma.prisma ??= createClient(process.env.DATABASE_URL);
  return globalForPrisma.prisma;
}

export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, prop) {
    const client = current();
    const value = Reflect.get(client, prop, client);
    return typeof value === 'function' ? value.bind(client) : value;
  },
});
