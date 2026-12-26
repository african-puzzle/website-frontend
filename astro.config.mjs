// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  site: 'https://africanpuzzle.com',
  output: 'static',

  i18n: {
    defaultLocale: 'fr',
    locales: ['fr', 'en', 'pcm', 'hi', 'ar'],
    routing: {
      prefixDefaultLocale: true,
      redirectToDefaultLocale: false,
    },
  },

  integrations: [
    sitemap({
      filter: (page) => !['/checkout', '/invite', '/how-it-works', '/comment-ca-marche'].some((p) => page.includes(p)),
      i18n: {
        defaultLocale: 'fr',
        locales: {
          fr: 'fr',
          en: 'en',
          pcm: 'pcm',
          hi: 'hi',
          ar: 'ar',
        },
      },
    }),
  ],

  vite: {
    plugins: [tailwindcss()],
  },
});
