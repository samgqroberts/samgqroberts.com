Check it out at [samgqroberts.com](https://samgqroberts.com)!

---

A static [Astro](https://astro.build) site hosted on [Cloudflare Pages](https://pages.cloudflare.com). Blog posts are written in a [Discourse](https://discourse.samgqroberts.com) forum and pulled in at build time.

## Development

Node: see `.node-version`.

```
npm install
npm run dev            # dev server (needs the env vars below)
npm run build          # type-check, then build the static site into dist/
npm run preview        # serve dist/ locally
npm test               # unit tests
npm run lint           # eslint --fix (lint.validateOnly to only check)
```

## Environment variables

- `DISCOURSE_BASE_URL`: base URL of the Discourse instance (set in `.env`).
- `DISCOURSE_API_KEY`: Discourse API key. Never committed: put it in `.env.local` locally and in the Cloudflare Pages project's environment variables.

## Deploying

Cloudflare Pages builds from this repo through its Git integration: build command `npm run build`, output directory `dist`.

The site is static, so **publishing or editing a post on Discourse does not update the site until you redeploy** (retry the latest deployment in the Cloudflare dashboard, or push a commit).

## Checks

See `checks/` for the parity check against the live site (`npm run check:parity -- dist`) and the post-deploy smoke checks (`npm run check:deployed -- <url>`).
