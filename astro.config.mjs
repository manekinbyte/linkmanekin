// @ts-check
import { defineConfig } from 'astro/config';
import vercel from '@astrojs/vercel';
import tailwindcss from '@tailwindcss/vite';
import { loadEnv } from 'vite';

const publicEnv = loadEnv(
  process.env.NODE_ENV || 'production',
  process.cwd(),
  'PUBLIC_',
);

// https://astro.build/config
export default defineConfig({
  output: 'static',
  adapter: vercel({ imageService: true }),
  // All mutating CMS routes enforce proxy-aware verifySameOrigin() in src/lib/cms-auth.ts.
  security: { checkOrigin: false },
  site:
    process.env.PUBLIC_SITE_URL ||
    publicEnv.PUBLIC_SITE_URL ||
    'https://jualmanekin.com',
  vite: {
    plugins: [tailwindcss()],
    server: {
      watch: {
        ignored: [
          '**/src/data/homepage.json',
          '**/src/data/homepage.json.*.tmp',
          '**/src/data/*-cms.json',
          '**/src/data/*-cms.json.*.tmp',
          '**/public/uploads/homepage/**',
        ],
      },
    },
  },
});
