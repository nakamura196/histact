// Stand-in for the native 'sharp' module, which cannot load on Workers. Importing it fails,
// so src/lib/attachments/content.ts falls back to serving previews unresized.
throw new Error('sharp is not available on Cloudflare Workers');
