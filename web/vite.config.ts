/**
 * Vite config for the HistAct SPA (web/). Build output: web/dist, served by
 * Workers Assets (wrangler.jsonc). In dev, /api is proxied to `wrangler dev`.
 */
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/postcss';

/** Dev only: answers /api/openapi.json from the source (in production it is a build-time asset, see scripts/build/static-assets.ts). */
const openapiDev = (): Plugin => ({
  name: 'histact-openapi-dev',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/api/openapi.json', async (_req, res) => {
      try {
        const mod = await server.ssrLoadModule('@/lib/openapi');
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify((mod as { buildOpenApiDocument: () => unknown }).buildOpenApiDocument()));
      } catch (err) {
        res.statusCode = 500;
        res.end(String(err));
      }
    });
  },
});

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  root: r('.'),
  publicDir: r('../public'),
  plugins: [react(), openapiDev()],
  css: { postcss: { plugins: [tailwind()] } },
  resolve: {
    alias: [
      // /api-docs mounts swagger-ui-react's self-contained bundle (with its own React). Its ES-module
      // build relies on side-effect-only "refractor/registration" modules, which a bundler may drop
      // ("OpenApi3_1Element.refract is not a function" when parsing OpenAPI 3.1).
      { find: /^swagger-ui-standalone$/, replacement: r('../node_modules/swagger-ui-react/swagger-ui-es-bundle.js') },
      { find: /^@\//, replacement: `${r('../src')}/` },
    ],
  },
  define: {
    'process.env.SITE_URL': JSON.stringify(process.env.SITE_URL ?? 'https://histact.ldas.jp'),
    'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV ?? 'production'),
  },
  server: {
    port: Number(process.env.WEB_PORT ?? 5173),
    proxy: { '/api': { target: `http://127.0.0.1:${process.env.WORKER_PORT ?? 8787}`, changeOrigin: false } },
  },
  build: { outDir: r('dist'), emptyOutDir: true, sourcemap: true },
});
