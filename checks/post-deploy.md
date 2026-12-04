# Post-deploy checklist (Cloudflare Workers preview)

Run after every preview deploy, and again on the production domain after cutover.

```
npm run check:deployed -- <preview URL from the Cloudflare build, *.workers.dev> [post-slug]
npm run check:deployed -- http://127.0.0.1:8787 [post-slug]            # local: npx wrangler dev
npm run check:deployed -- https://samgqroberts.com [post-slug] --production   # after cutover
npm run check:parity -- dist                       # file-level, before deploying
```

`checks/post-deploy.sh` automates everything marked **[auto]**. Items marked **[manual]**
need a browser. The script prints WARN for things it cannot decide; read them.

Baseline for "correct" is today's Vercel behaviour, noted per item.

## HTTP behaviour

1. **[auto] `/posts/<slug>` returns 200 directly, no redirect.** Vercel: 200. Workers (`html_handling: auto-trailing-slash`) serves
   `posts/<slug>.html` at the extensionless URL, or `posts/<slug>/index.html` only via a
   trailing-slash redirect; the second layout would 308 `/posts/x` to `/posts/x/` and change
   every canonical URL and the RSS guids' targets. Check with `curl -sI`, no `-L`.
2. **[auto] `/posts/<slug>/` is acceptable as 200 or 308 to the slashless URL.** Vercel: 308 to slashless. Workers defaults to 307, so `public/_redirects` makes it 308.
3. **[auto] `/supervirus` ends at a working game.** Vercel: 308 to `/supervirus/index.html`. `public/_redirects`
   308s `/supervirus` to `/supervirus/`, which serves `index.html`.
   The check is behavioural: following redirects must end in 200 at a URL ending in `/` or `/index.html`
   (the page uses relative `<script src="crafty.js">`/`app.js`, which break otherwise), and both scripts
   must return 200 resolved from that URL. **[manual]** open it and confirm the game starts (no console errors).
4. **[auto] Unknown paths return a real 404.** Vercel: 404. Workers serves `dist/404.html` with a 404 only because
   `wrangler.jsonc` sets `not_found_handling: 404-page`; `dist/404.html` is also
   asserted by the parity script. The 404 body will differ from Next's; **[manual]** check it looks acceptable.
5. **[auto] Sylvershine is gone**: `/sylvershine/` and `/sylvershine/index.html` return 404 (feature dropped
   on purpose; no COOP/COEP headers or `_headers` needed).
6. **[auto] `/feed.xml`, `/robots.txt`, `/favicon.ico`, `/headshot.png`, `/sitemap.xml`** return 200 with
   sensible content types (Vercel: `application/xml`, `text/plain`, `image/vnd.microsoft.icon`, `image/png`).
7. **[auto] Feed is well-formed XML** (`xmllint --noout`) and atom:link points at `/feed.xml`.
   **[manual]** paste the preview feed URL into a feed reader/validator (https://validator.w3.org/feed/)
   once; confirm the existing entries are not re-announced as new (guids unchanged).

## Page behaviour (browser)

8. **[manual] Discourse comments load on a post.** The embed script (`https://discourse.samgqroberts.com/javascripts/embed.js`,
   topic id from the page) is injected client-side into `#discourse-comments`. Discourse only embeds
   from allowed hosts (Admin > Customize > Embedding), so on a `*.workers.dev` preview the iframe may show an
   error or stay blank **legitimately**. To verify properly, either add the preview host to Discourse's
   embeddable hosts temporarily, or do the check on production right after cutover. Also confirm
   the topic id matches the post (open comments on 2 different posts; each must show its own thread).
   Browser console must not show CSP/mixed-content errors.
9. **[manual] Mobile nav menu** (viewport < 700px, or devtools device mode):
   a. the menu icon (top right) opens the link list; clicking it again closes it;
   b. with the menu open, clicking/tapping anywhere outside the menu closes it;
   c. clicking inside the menu (e.g. on a link's padding) does not close it before navigation;
   d. clicking the menu icon while open does not close-then-reopen (the original code special-cases this);
   e. at >= 700px the menu is a left sidebar, always visible, and the icon is hidden.
10. **[manual] Code highlighting renders**: open `/posts/adapting-my-rust-terminal-ui-game-to-run-in-the-browser`
    and `/posts/merchant` (Rust/other code blocks). Tokens are coloured (github theme), no raw `<span` text
    visible, no double-escaped entities (`&amp;lt;`), JS-disabled view still shows coloured code
    (highlighting is build-time).
11. **[manual] Heading anchors**: hover a heading; a `#` link appears; clicking it updates the URL hash,
    and loading `/posts/<slug>#<id>` scrolls to the heading (today that scroll is done client-side in
    a `useEffect`; with static ids the browser does it natively, but verify it works with the sticky/
    layout CSS and for ids that appear only after load).
12. **[manual] Layout/fonts**: Work Sans loads, headshot shows, sidebar/top-bar layout matches production at
    375px, 800px and 1200px (take side-by-side screenshots; CSS-module class hashes will differ, which is fine).
13. **Analytics (Cloudflare Web Analytics, replaces GTM).** **[auto]** served HTML must not reference
    `googletagmanager` / `GTM-MNR86CN`. **[auto, production only: `--production`]** served HTML contains
    `static.cloudflareinsights.com/beacon.min.js`; Cloudflare injects it at the edge for the proxied domain, so it is absent on
    `*.workers.dev` previews and until Web Analytics is enabled for samgqroberts.com. **[manual]** after cutover, confirm visits appear in the
    Cloudflare dashboard.
14. **[manual] Social previews**: view source on a post; `og:url`, `og:image` present. Today `og:url` is the
    relative `/posts/<slug>` and `og:image` is `/headshot.png` (relative, which scrapers generally ignore). Making
    them absolute is an improvement and will show up (intentionally) as a difference only if the parity
    check is changed to compare raw values; it currently resolves both against https://samgqroberts.com.

## Cutover-only

15. **[manual]** DNS/TLS for `samgqroberts.com` and `www` (if used) as custom domains on the Worker; old Vercel project kept until
    verified; RSS subscribers' URL (`/feed.xml`) unchanged; `/sitemap.xml` still resolves.
16. **[manual]** Rebuild trigger: posts are fetched from Discourse at build time, so confirm a
    deploy hook / scheduled build exists (decision: manual "retry build" in the Cloudflare dashboard after publishing).
