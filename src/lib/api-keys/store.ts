import { prisma } from '@/lib/db';
import type { ApiKeyRecord } from './types';

// Convert a Prisma ApiKey row to the public ApiKeyRecord shape.
// Timestamps stay as ISO strings to keep the API surface identical to the
// previous SPARQL-backed implementation.
function toRecord(row: {
  id: string;
  userId: string;
  prefix: string;
  label: string | null;
  createdAt: Date;
  lastUsedAt: Date | null;
}): ApiKeyRecord {
  return {
    id: row.id,
    userId: row.userId,
    prefix: row.prefix,
    label: row.label,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
  };
}

export async function listApiKeysByUser(userId: string): Promise<ApiKeyRecord[]> {
  const rows = await prisma.apiKey.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
  });
  return rows.map(toRecord);
}

export async function findApiKeyByHash(hash: string): Promise<ApiKeyRecord | null> {
  const row = await prisma.apiKey.findUnique({ where: { hash } });
  return row ? toRecord(row) : null;
}

export async function createApiKey(params: {
  userId: string;
  hash: string;
  prefix: string;
  label: string | null;
}): Promise<ApiKeyRecord> {
  const row = await prisma.apiKey.create({
    data: {
      userId: params.userId,
      hash: params.hash,
      prefix: params.prefix,
      label: params.label,
    },
  });
  return toRecord(row);
}

export async function deleteApiKey(userId: string, id: string): Promise<boolean> {
  // Scope the delete to the owner so a leaked id from another user can't be
  // used to wipe a key. `deleteMany` returns the count without throwing on
  // miss, which is the behaviour the API route expects.
  const result = await prisma.apiKey.deleteMany({ where: { id, userId } });
  return result.count > 0;
}

export async function touchLastUsed(id: string): Promise<void> {
  // Now feasible on Postgres — the previous SPARQL implementation skipped this
  // because Dydra's DELETE+INSERT pattern was unreliable for partial updates.
  await prisma.apiKey.update({
    where: { id },
    data: { lastUsedAt: new Date() },
  });
}
