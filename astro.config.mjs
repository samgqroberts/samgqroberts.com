import { defineConfig } from 'astro/config';

// Static output for Cloudflare Pages. `format: 'file'` emits dist/posts/<slug>.html,
// which Pages serves at /posts/<slug> with no trailing-slash redirect.
export default defineConfig({
  site: 'https://samgqroberts.com',
  output: 'static',
  trailingSlash: 'never',
  build: { format: 'file' }
});
