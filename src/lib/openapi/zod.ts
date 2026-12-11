/**
 * The single place that extends zod with `.openapi()`. Every file under
 * src/lib/openapi imports `z` from here so the extension is always applied
 * before any schema is declared.
 */
import { extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';

extendZodWithOpenApi(z);

export { z };
