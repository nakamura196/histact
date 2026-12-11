#!/usr/bin/env node
// Thin launcher so `npm link` / `npx hisrepo` work: registers tsx and runs the TypeScript entry.
import { fileURLToPath } from 'node:url';
import { register as registerEsm } from 'tsx/esm/api';
import { register as registerCjs } from 'tsx/cjs/api';

// The CLI imports shared code from src/ (Excel and RDF conversion), which uses the `@/` path
// alias of the repository's tsconfig.json; point tsx at it wherever the command is run from.
process.env.TSX_TSCONFIG_PATH ??= fileURLToPath(new URL('../../tsconfig.json', import.meta.url));

registerEsm();
registerCjs();
await import('../hisrepo.ts');
