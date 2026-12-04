#!/usr/bin/env bash
# Post-deploy smoke checks against a deployed URL (e.g. a Cloudflare Workers preview).
# Covers HTTP-level behaviour a file-level parity check cannot see.
# Usage: checks/post-deploy.sh <base-url> [post-slug] [--production]
#   --production  also require the Cloudflare Web Analytics beacon in the served HTML
#                 (Cloudflare injects it at the edge once enabled; absent on previews).
#   Exit 0: no FAIL. WARN lines need a human look (see checks/post-deploy.md).
set -u
PRODUCTION=0
POSITIONAL=()
for a in "$@"; do
  if [ "$a" = "--production" ]; then PRODUCTION=1; else POSITIONAL+=("$a"); fi
done
BASE="${POSITIONAL[0]:-}"
[ -n "$BASE" ] || { echo "usage: $0 <base-url> [post-slug] [--production]" >&2; exit 2; }
BASE="${BASE%/}"
SLUG="${POSITIONAL[1]:-}"
FAILS=0
ok()   { echo "  PASS  $*"; }
bad()  { echo "  FAIL  $*"; FAILS=$((FAILS + 1)); }
warn() { echo "  WARN  $*"; }

# status_of <path> -> "<code> <num_redirects> <content-type>" (does NOT follow redirects)
head_of() { curl -s -o /dev/null -I -w '%{http_code}|%{redirect_url}|%{content_type}' --max-time 30 "$BASE$1"; }
body_of() { curl -sL --max-time 30 "$BASE$1"; }
expect_status() { # path expected-regex label
  local out code; out=$(head_of "$1"); code=${out%%|*}
  if [[ "$code" =~ ^($2)$ ]]; then ok "$3 -> $code"; else bad "$3: expected $2, got $out"; fi
}

echo "Target: $BASE"

echo "[basics]"
expect_status "/" 200 "/"
expect_status "/feed.xml" 200 "/feed.xml"
expect_status "/robots.txt" 200 "/robots.txt"
expect_status "/sitemap.xml" "200|301|302|307|308" "/sitemap.xml (live serves 200)"
expect_status "/favicon.ico" 200 "/favicon.ico"
expect_status "/headshot.png" 200 "/headshot.png"

if [ -z "$SLUG" ]; then
  SLUG=$(body_of "/sitemap.xml" | grep -o '/posts/[^<"]*' | head -1 | sed 's#/posts/##; s#/$##')
  [ -z "$SLUG" ] && SLUG=$(body_of "/" | grep -o 'href="/posts/[^"]*"' | head -1 | sed 's#href="/posts/##; s#/\?"$##')
fi
[ -n "$SLUG" ] || { bad "could not determine a post slug (pass one as 2nd arg)"; exit 1; }

echo "[post routing] slug=$SLUG"
out=$(head_of "/posts/$SLUG"); code=${out%%|*}
if [ "$code" = 200 ]; then ok "/posts/$SLUG served directly (200, no redirect)"; else bad "/posts/$SLUG expected 200 with no redirect, got $out"; fi
out=$(head_of "/posts/$SLUG/")
case "${out%%|*}" in
  200) ok "/posts/$SLUG/ -> 200" ;;
  301|308) ok "/posts/$SLUG/ -> ${out%%|*} to $(cut -d'|' -f2 <<<"$out")" ;;
  *) bad "/posts/$SLUG/ unexpected: $out" ;;
esac

echo "[post content]"
html=$(body_of "/posts/$SLUG")
for needle in 'discourse-embed-container' 'id="discourse-comments"' '<h1' '<title>'; do
  if grep -qF "$needle" <<<"$html"; then ok "post HTML contains $needle"; else bad "post HTML lacks $needle"; fi
done
if grep -q 'class="heading-anchor"' <<<"$html"; then ok "heading anchors present in static HTML"; else warn "no heading anchors in this post (ok only if it has no headings)"; fi
if grep -q 'hljs-' <<<"$html"; then ok "highlighted code present (hljs spans)"; else warn "no hljs spans in this post (ok only if it has no code blocks); try a post with code, e.g. adapting-my-rust-terminal-ui-game-to-run-in-the-browser"; fi
if grep -qi 'googletagmanager\|GTM-MNR86CN' <<<"$html"; then bad "served HTML still references Google Tag Manager (replaced by Cloudflare Web Analytics)"; else ok "no Google Tag Manager reference"; fi
if [ "$PRODUCTION" = 1 ]; then
  if grep -qF 'static.cloudflareinsights.com/beacon.min.js' <<<"$html"; then ok "Cloudflare Web Analytics beacon present (production)"; else bad "Cloudflare Web Analytics beacon (static.cloudflareinsights.com/beacon.min.js) missing from production HTML; enable Web Analytics for samgqroberts.com in Cloudflare"; fi
else
  if grep -qF 'static.cloudflareinsights.com/beacon.min.js' <<<"$html"; then ok "Cloudflare Web Analytics beacon present"; else echo "  SKIP  Cloudflare Web Analytics beacon (production-only; pass --production)"; fi
fi
if grep -q 'embed.js\|DiscourseEmbed' <<<"$html"; then ok "Discourse embed bootstrap present in HTML"; else warn "Discourse embed bootstrap not in HTML (fine if inside an external JS file; verify in browser)"; fi

echo "[404 behaviour]"
rnd="does-not-exist-$RANDOM$RANDOM"
expect_status "/$rnd" 404 "unknown top-level path"
expect_status "/posts/$rnd" 404 "unknown post slug"
# Without a 404.html (and not_found_handling: 404-page) unknown paths would not return a real 404.
if [ "$(head_of "/$rnd" | cut -d'|' -f1)" = 200 ]; then echo "        ^ likely missing dist/404.html (not_found_handling must be 404-page)"; fi

echo "[/supervirus]"
# Behavioural: follow redirects from /supervirus; the final URL must end in / or /index.html
# (the game page uses relative crafty.js/app.js) and return 200.
final=$(curl -sL --max-time 30 -o /tmp/.supervirus.$$ -w '%{http_code} %{url_effective}' "$BASE/supervirus")
fcode=${final%% *}; furl=${final#* }
if [ "$fcode" = 200 ]; then ok "/supervirus resolves to 200 at $furl"; else bad "/supervirus final status $final"; fi
case "$furl" in
  */|*/index.html) ok "final URL ends in / or /index.html (relative script URLs resolve correctly)" ;;
  *) bad "final URL $furl would resolve relative scripts against the wrong directory" ;;
esac
case "$furl" in */) fbase="$furl" ;; *) fbase="${furl%/*}/" ;; esac
nsrc=0
for src in $(grep -o '<script src="[^"]*"' /tmp/.supervirus.$$ | sed 's/.*src="//; s/"$//'); do
  nsrc=$((nsrc + 1))
  c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 30 "$fbase$src")
  if [ "$c" = 200 ]; then ok "supervirus subresource $src -> 200 (resolved from $fbase)"; else bad "supervirus subresource $src -> $c (resolved from $fbase)"; fi
done
[ "$nsrc" -ge 2 ] || bad "expected crafty.js and app.js script tags in the supervirus page, found $nsrc"
rm -f /tmp/.supervirus.$$

echo "[removed features]"
expect_status "/sylvershine/" 404 "/sylvershine/ is gone (dropped on purpose)"
expect_status "/sylvershine/index.html" 404 "/sylvershine/index.html is gone"

echo "[feed]"
feed=$(body_of "/feed.xml")
grep -q '<atom:link href="'"$BASE"'/feed.xml"\|<atom:link href="https://samgqroberts.com/feed.xml"' <<<"$feed" && ok "atom:link points at /feed.xml" || bad "atom:link does not point at /feed.xml"
if command -v xmllint >/dev/null; then
  xmllint --noout - <<<"$feed" 2>/dev/null && ok "feed is well-formed XML" || bad "feed is NOT well-formed XML (xmllint)"
else warn "xmllint not installed; feed well-formedness not checked"; fi

echo
if [ "$FAILS" -eq 0 ]; then echo "RESULT: OK (review WARN lines and the manual list in checks/post-deploy.md)"; else echo "RESULT: $FAILS FAIL"; fi
[ "$FAILS" -eq 0 ]
