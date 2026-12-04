Check it out at [samgqroberts.com](https://samgqroberts.com)!

---

A static [Astro](https://astro.build) site hosted on [Cloudflare Workers](https://developers.cloudflare.com/workers/static-assets/) as static assets. Blog posts are written in a [Discourse](https://discourse.samgqroberts.com) forum and pulled in at build time.

## Development

Node: see `.node-version`.

```
npm install
npm run dev            # dev server
npm run build          # type-check, then build the static site into dist/
npm run preview        # serve dist/ locally
npm test               # unit tests
npm run lint           # eslint --fix (lint.validateOnly to only check)
```

## Discourse access

The build reads Discourse's public API anonymously, so no secrets or environment variables are needed.

## Deploying

Cloudflare Workers Builds builds from this repo through its Git integration: build command `npm run build`, deploy command `npx wrangler deploy` (production branch `trunk`), and `npx wrangler preview` for other branches (each gets a `*.workers.dev` preview URL). `wrangler.jsonc` serves `dist/` as static assets with no server code; `public/_redirects` makes the trailing-slash redirects permanent.

Run `npm run build && npx wrangler dev` to serve the build locally with Cloudflare's routing.

The site is static, so **publishing or editing a post on Discourse does not update the site until you redeploy** (retry the latest build in the Cloudflare dashboard, or push a commit).

## Checks

See `checks/` for the parity check against the live site (`npm run check:parity -- dist`) and the post-deploy smoke checks (`npm run check:deployed -- <url>`).
