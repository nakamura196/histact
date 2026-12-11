export type ApiKeyRecord = {
  id: string;
  userId: string;
  prefix: string;
  label: string | null;
  createdAt: string;
  lastUsedAt: string | null;
};

export type ApiKeyWithPlaintext = ApiKeyRecord & {
  plaintext: string;
};
