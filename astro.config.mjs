import { defineConfig } from 'astro/config';
import tailwind from '@astrojs/tailwind';
import sitemap from '@astrojs/sitemap';

const SITE_URL = 'https://portal-calculadoras.tovalentin03.workers.dev';

export default defineConfig({
  site: SITE_URL,
  integrations: [tailwind(), sitemap()],
  trailingSlash: 'always',
  build: {
    inlineStylesheets: 'auto',
  },
  compressHTML: true,
  prefetch: true,
});