import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';
import { createApiRouter } from './src/server/api.ts';

function apiPlugin(): Plugin {
  const router = createApiRouter();
  return {
    name: 'vestmind-api-plugin',
    configureServer(server) {
      server.middlewares.use('/api', (req, res, next) => {
        const response = res as typeof res & {
          status: (code: number) => typeof response;
          json: (body: unknown) => typeof response;
        };
        response.status = (code: number) => {
          response.statusCode = code;
          return response;
        };
        response.json = (body: unknown) => {
          if (!response.headersSent) response.setHeader('Content-Type', 'application/json; charset=utf-8');
          response.end(JSON.stringify(body));
          return response;
        };
        (router as any)(req, res, next);
      });
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), apiPlugin()],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
