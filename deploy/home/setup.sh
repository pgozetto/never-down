#!/bin/sh
# Asks for the addresses and your email, and writes .env with new random keys. It never replaces an existing .env.
# "./setup.sh test" needs no domain: the app then opens at http://app.localhost:8080 on the same computer.
set -eu
cd "$(dirname "$0")"
if [ -e .env ]; then echo ".env already exists. Nothing was changed."; exit 1; fi
if [ "${1:-}" = test ]; then
  app=app.localhost storage=videos.localhost before=http:// after=:8080 files=compose.yaml:compose.test.yaml
else
  printf "Address of the app, for example app.mydomain.com: "; read -r app
  printf "Address for the videos, for example videos.mydomain.com: "; read -r storage
  before=https:// after="" files=compose.yaml
fi
printf "Your email, the only one that can sign up: "; read -r email
for d in "$app" "$storage"; do
  echo "$d" | grep -Eq '^[a-z0-9-]+(\.[a-z0-9-]+)+$' || { echo "\"$d\" is not a valid address. Use small letters, without https://"; exit 1; }
done
[ "$app" != "$storage" ] || { echo "The two addresses must be different."; exit 1; }
echo "$email" | grep -Eq '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' || { echo "That email does not look right."; exit 1; }
key() { openssl rand -base64 32; }
word() { openssl rand -hex 24; }
db=$(word)
umask 077
cat > .env <<END
COMPOSE_FILE=$files
APP_DOMAIN=$app
STORAGE_DOMAIN=$storage
APP_URL=$before$app$after
ALLOWED_EMAILS=$email

# The app refuses new videos above this, so the disk never fills up.
STORAGE_LIMIT_GB=28

# From Meta, Google and TikTok. Fill these in, then run: docker compose up -d
META_APP_ID=
META_APP_SECRET=
META_CONFIG_ID=
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
TIKTOK_CLIENT_KEY=
TIKTOK_CLIENT_SECRET=

# Made for this server. Keep a copy of this file in your password manager, and never share it.
DB_PASSWORD=$db
DB_ADMIN_PASSWORD=$(word)
DATABASE_URL=postgres://never_down:$db@db:5432/never_down
STORAGE_ENDPOINT=$before$storage$after
STORAGE_REGION=us-east-1
STORAGE_BUCKET=videos
STORAGE_KEY_ID=$(openssl rand -hex 10)
STORAGE_SECRET=$(word)
AUTH_SECRET=$(key)
TOKEN_ENCRYPTION_KEY=$(key)
CRON_SECRET=$(key)
END
echo "Done. The settings are in $(pwd)/.env"
echo "After you start it, the app opens at $before$app$after"
