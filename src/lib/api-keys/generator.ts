import { randomBytes, createHash } from 'crypto';

export const API_KEY_PREFIX = 'hisrepo_';
const SECRET_BYTES = 32;

export type GeneratedKey = {
  plaintext: string;
  prefix: string;
  hash: string;
};

export function generateApiKey(): GeneratedKey {
  const secret = randomBytes(SECRET_BYTES).toString('base64url');
  const plaintext = `${API_KEY_PREFIX}${secret}`;
  return {
    plaintext,
    prefix: plaintext.slice(0, API_KEY_PREFIX.length + 8),
    hash: hashApiKey(plaintext),
  };
}

export function hashApiKey(plaintext: string): string {
  return createHash('sha256').update(plaintext).digest('hex');
}

export function isApiKeyFormat(value: string): boolean {
  return value.startsWith(API_KEY_PREFIX) && value.length > API_KEY_PREFIX.length + 16;
}
