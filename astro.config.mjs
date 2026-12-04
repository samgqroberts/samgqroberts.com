import { defineConfig } from 'astro/config';

// Static output served as Cloudflare Workers static assets (see wrangler.jsonc).
// `format: 'file'` emits dist/posts/<slug>.html, served at /posts/<slug> with no redirect.
export default defineConfig({
  site: 'https://samgqroberts.com',
  output: 'static',
  trailingSlash: 'never',
  build: { format: 'file' }
});
