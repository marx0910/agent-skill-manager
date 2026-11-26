import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { defaultLocale, locales } from './src/locales/index.mjs';

const { copy } = locales[defaultLocale];

export default defineConfig({
  plugins: [react(), {
    name: 'app-metadata',
    transformIndexHtml(html) {
      return {
        html: html.replace('%APP_LOCALE%', defaultLocale),
        tags: [
          { tag: 'title', children: copy.app.name, injectTo: 'head' },
          { tag: 'meta', attrs: { name: 'description', content: copy.app.description }, injectTo: 'head' },
          { tag: 'meta', attrs: { name: 'application-name', content: copy.app.name }, injectTo: 'head' },
        ],
      };
    },
  }],
});
