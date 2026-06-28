import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

// Dev-only: mirror Cloudflare Pages' behavior of serving public/404.html (with a
// 404 status) for any path that doesn't match a real file. Vite's default SPA
// fallback otherwise serves index.html for unknown routes — but this app has no
// client-side routing, so an unknown path (e.g. /hello) should be a genuine 404,
// exactly like production. Runs only under `vite dev`; the production build is
// static and Cloudflare serves 404.html itself.
function cloudflareStyle404() {
  return {
    name: 'cloudflare-style-404',
    apply: 'serve',
    configureServer(server) {
      // Returning a function registers this as a "post" hook. Note Vite adds the
      // index.html-serving middleware AFTER post hooks, so we must NOT blindly
      // 404 every HTML navigation — that would swallow "/" (which Vite's html
      // fallback rewrites to /index.html) before it can be served. Instead we
      // only serve 404.html when the request doesn't resolve to a real file.
      return () => {
        server.middlewares.use((req, res, next) => {
          if (req.method !== 'GET' && req.method !== 'HEAD') return next();
          const accept = req.headers.accept || '';
          // Only intercept page navigations (HTML). Asset/module 404s pass
          // through to Vite's normal handling.
          if (!accept.includes('text/html')) return next();

          const root = server.config.root;
          const publicDir = server.config.publicDir;
          // req.url may already be rewritten (e.g. "/" -> "/index.html"). Strip
          // query/hash and decode before resolving against the filesystem.
          const url = (req.url || '/').split('?')[0].split('#')[0];
          let pathname = decodeURIComponent(url);
          if (pathname.endsWith('/')) pathname += 'index.html';

          // If the path maps to a real file (source root or public/), let Vite's
          // normal middlewares serve it. Only genuinely unmatched navigations
          // fall through to the custom 404 page.
          const isFile = (f) => {
            try { return fs.statSync(f).isFile(); } catch { return false; }
          };
          const resolvesToFile =
            isFile(path.join(root, pathname)) ||
            (publicDir && isFile(path.join(publicDir, pathname)));
          if (resolvesToFile) return next();

          const file = path.resolve(root, 'public/404.html');
          let html;
          try { html = fs.readFileSync(file, 'utf8'); } catch { return next(); }
          res.statusCode = 404;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.end(html);
        });
      };
    },
  };
}

export default defineConfig({
  // No client-side routing: unknown paths are real 404s (see plugin above),
  // not SPA fallbacks to index.html.
  appType: 'mpa',
  plugins: [cloudflareStyle404()],
  build: {
    target: 'esnext',
    assetsInlineLimit: 0,
    rollupOptions: {
      external: (id) => id.startsWith('https://'),
    },
  },
  server: {
    port: 5173,
    host: 'localhost',
  },
});
