#!/bin/sh
# Copies Convex server settings from Vercel's environment to the Convex deployment during the
# Vercel build, so Vercel is the one place they are set. Only names in this list are copied, and
# only when they have a value. Values are never printed.
set -e
[ -n "$CONVEX_DEPLOY_KEY" ] || exit 0
for name in KONTAR_APP_URL KONTAR_CLIENT_ID KONTAR_CLIENT_SECRET KONTAR_REDIRECT_URI KONTAR_TOKEN_KEY \
            KONTAR_OWNER_FEED_KEY_ID KONTAR_OWNER_FEED_SECRET AMSQUARE_PLATFORM_OWNER_EMAIL SITE_URL; do
  value=$(printenv "$name" || true)
  if [ -n "$value" ]; then
    npx convex env set "$name" "$value" >/dev/null && echo "convex env: $name set" || echo "convex env: could not set $name"
  fi
done
