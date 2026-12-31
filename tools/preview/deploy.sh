#!/bin/bash
#
# Date: 2026-12-29
# Author: Spicer Matthews (spicer@skyclerk.com)
# Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
#
# Puts one build of Skyclerk on a pull request's sprite (a small cloud sandbox from sprites.dev).
# The first run makes the sprite and seeds it. A later run swaps in the new build and keeps the data.
# Every step is safe to repeat, so the same path serves both.
#
# usage: PREVIEW_VERSION=<version> SPRITES_TOKEN=<token> tools/preview/deploy.sh <sprite> <bundle.tgz>
set -euo pipefail

SPRITE="${1:?usage: deploy.sh <sprite> <bundle.tgz>}"
BUNDLE="${2:?usage: deploy.sh <sprite> <bundle.tgz>}"
: "${SPRITES_TOKEN:?SPRITES_TOKEN must be set}"
: "${PREVIEW_VERSION:?PREVIEW_VERSION must be set}"

API="https://api.sprites.dev/v1/sprites"
APP=/srv/skyclerk
DATA=/data/skyclerk

# sapi sends one request to the Sprites API with the token.
sapi() { curl -sS --max-time 120 -H "Authorization: Bearer $SPRITES_TOKEN" "$@"; }

# fail stops the deploy with a message that GitHub shows as an error.
fail() {
	echo "::error::$*"
	exit 1
}

# run_on_sprite runs a bash script on the sprite and prints what it printed. The reply carries
# framing bytes around the text, so only printable text is kept.
run_on_sprite() {
	local seconds="$1" script="$2"
	printf '%s' "$script" | sapi --max-time "$seconds" --data-binary @- "$API/$SPRITE/exec?cmd=bash&stdin=true" | tr -dc '[:print:]\n'
}

# confirmed runs a script on the sprite until its output holds the marker word. A call to the sprite
# can drop without an answer, so the marker is the only proof that the script finished.
confirmed() {
	local marker="$1" what="$2" seconds="$3" script="$4" out try
	for try in 1 2 3; do
		out="$(run_on_sprite "$seconds" "$script" 2>&1 || true)"
		if printf '%s' "$out" | grep -q "$marker"; then
			return 0
		fi
		echo "  $what: no confirmation (try $try of 3): $(printf '%s' "$out" | tail -c 400)"
		sleep 3
	done
	fail "$what did not finish on $SPRITE"
}

# service_put tells the sprite how to run one long-lived program.
service_put() { sapi -H "Content-Type: application/json" -X PUT -d "$2" "$API/$SPRITE/services/$1" >/dev/null; }

# service does start or stop. A stop of a program that is not there is not an error.
service() { sapi -X POST "$API/$SPRITE/services/$1/$2" >/dev/null 2>&1 || true; }

# service_delete forgets a program, so the next service_put can give it new settings.
service_delete() { sapi -X DELETE "$API/$SPRITE/services/$1" >/dev/null 2>&1 || true; }

# public_url prints the sprite's web address. A new sprite gets its address a moment after it is made.
public_url() {
	local url
	for _ in $(seq 1 30); do
		url="$(sapi "$API/$SPRITE" | python3 -c 'import sys,json;print(json.load(sys.stdin).get("url") or "")' 2>/dev/null || true)"
		if [ -n "$url" ]; then
			printf '%s' "$url"
			return 0
		fi
		sleep 2
	done
	return 1
}

# upload_bundle copies the build archive to the sprite. An upload can time out, so it gets three tries.
upload_bundle() {
	for _ in 1 2 3; do
		if sprite exec -s "$SPRITE" --file "$BUNDLE:/tmp/skyclerk-preview.tgz" -- true; then
			return 0
		fi
		echo "  upload timed out, trying again"
		sleep 3
	done
	fail "the build did not upload to $SPRITE"
}

# app_service prints the settings the server runs with. Everything it would reach outside the sprite
# in production points at a stand-in on the sprite: MinIO for files and MailHog for email. Stripe has
# no key, so no card is ever charged.
app_service() {
	PUB="$1" python3 - <<'PY'
import json, os
pub = os.environ["PUB"]
app, data = "/srv/skyclerk/current", "/data/skyclerk"
env = {
    "APP_ENV": "local", "GIN_MODE": "release", "HTTP_PORT": "8081", "HTTP_LOG_REQUESTS": "true", "HOME": "/home/sprite",
    "SITE_URL": pub, "SITE_DOMAIN": pub.split("://", 1)[1], "APP_URL": pub, "REGISTER_URL": pub + "/register", "LOCAL_IP": "127.0.0.1",
    "DB_PATH": data + "/skyclerk.db", "CACHE_DIR": data + "/cache",
    "FRONTEND_DIR": app + "/frontend", "FONT_PATH": app + "/fonts",
    # Long enough that a sandbox never reaches the paywall while its pull request is open.
    "TRIAL_DAY_COUNT": "90",
    # Not a secret: the sandbox holds sample data only.
    "ENCRYPTION_KEY": "skyclerk-preview-sandbox-key-032",
    "MAIL_DRIVER": "smtp", "MAIL_HOST": "127.0.0.1", "MAIL_PORT": "1025",
    "OBJECT_ENDPOINT": "127.0.0.1:9000", "OBJECT_INSECURE": "true", "OBJECT_BUCKET": "skyclerk",
    "OBJECT_ACCESS_KEY_ID": "minioadmin", "OBJECT_SECRET_ACCESS_KEY": "minioadmin123",
    "OBJECT_BASE_URL": pub + "/minio/skyclerk",
    # Cloudflare's test keys: the sign-up check always passes in the browser and hands back this token.
    "TURNSTILE_SITE_KEY": "1x00000000000000000000AA", "TURNSTILE_SECRET_KEY": "1x0000000000000000000000000000000AA",
    "TURNSTILE_TEST_TOKEN": "XXXX.DUMMY.TOKEN.XXXX",
}
print(json.dumps({"cmd": app + "/skyclerk", "args": [], "needs": [], "env": env}))
PY
}

# check_public asks the public address which build it serves. Everything on the sprite can pass while
# the link a reviewer gets is dead or old, so this is asked from here, the way a reviewer's browser would.
check_public() {
	local url="$1" got=""
	for _ in $(seq 1 12); do
		got="$(curl -sS --max-time 10 "$url/preview-version.txt" 2>/dev/null | tr -dc '[:print:]' || true)"
		if [ "$got" = "$PREVIEW_VERSION" ]; then
			echo "public address serves $got"
			return 0
		fi
		sleep 5
	done
	fail "$url serves '${got:0:80}', not this build '$PREVIEW_VERSION'"
}

echo "::group::Sprite $SPRITE"
code="$(sapi -o /dev/null -w '%{http_code}' "$API/$SPRITE" || true)"
case "$code" in
200) echo "sprite exists, updating it" ;;
404)
	echo "making the sprite"
	sapi -H "Content-Type: application/json" -X POST -d "{\"name\":\"$SPRITE\"}" "$API" >/dev/null
	;;
*) fail "the Sprites API answered HTTP $code for $SPRITE" ;;
esac
PUB="$(public_url)" || fail "$SPRITE has no public address"
echo "address: $PUB"
echo "::endgroup::"

echo "::group::Upload and unpack the build"
upload_bundle
# The archive is removed once it is unpacked, so a repeat of this script skips the unpack and only checks the result.
confirmed INSTALL_OK "unpack the build" 900 "
set -e
sudo mkdir -p $APP $DATA/cache /data/minio
sudo chown -R \"\$(id -un)\" $APP /data
if [ -f /tmp/skyclerk-preview.tgz ]; then
	rm -rf $APP/next && mkdir $APP/next
	tar -xzf /tmp/skyclerk-preview.tgz -C $APP/next
	rm -f /tmp/skyclerk-preview.tgz
fi
dir=$APP/next; [ -d \$dir ] || dir=$APP/current
bash \$dir/setup-sprite.sh
[ -x \$dir/skyclerk ] && echo INSTALL_OK
"
echo "::endgroup::"

echo "::group::Swap in the build"
service skyclerk stop
service caddy stop
# A database with no seed marker belongs to a seed that stopped half way, so it is removed and the seed starts again.
confirmed SWAP_OK "swap in the build" 120 "
pkill -f $APP/current/skyclerk 2>/dev/null || true
sleep 1
if [ -d $APP/next ]; then
	rm -rf $APP/current && mv $APP/next $APP/current
fi
[ -f $DATA/seeded ] || rm -f $DATA/skyclerk.db*
grep -qx '$PREVIEW_VERSION' $APP/current/frontend/preview-version.txt && echo SWAP_OK
"
echo "::endgroup::"

echo "::group::Start the services"
service_put minio '{"cmd":"/usr/local/bin/minio","args":["server","/data/minio","--address",":9000","--console-address",":9001"],"needs":[],"env":{"MINIO_ROOT_USER":"minioadmin","MINIO_ROOT_PASSWORD":"minioadmin123","HOME":"/home/sprite"}}'
service minio start
# The web app shows receipts straight from the file store, so anyone may read the bucket.
# shellcheck disable=SC2016
confirmed BUCKET_OK "make the file bucket" 180 '
for i in $(seq 1 60); do
	/usr/local/bin/mc alias set local http://localhost:9000 minioadmin minioadmin123 >/dev/null 2>&1 && break
	sleep 1
done
/usr/local/bin/mc mb --ignore-existing local/skyclerk >/dev/null 2>&1
/usr/local/bin/mc anonymous set download local/skyclerk >/dev/null 2>&1 && echo BUCKET_OK
'
service_put mailhog '{"cmd":"/usr/local/bin/mailhog","args":[],"needs":[],"env":{"MH_UI_WEB_PATH":"mailhog"}}'
service mailhog start
service_delete skyclerk
service_put skyclerk "$(app_service "$PUB")"
service skyclerk start
service_put caddy "{\"cmd\":\"/usr/local/bin/caddy\",\"args\":[\"run\",\"--config\",\"$APP/current/Caddyfile\",\"--adapter\",\"caddyfile\"],\"needs\":[],\"http_port\":8080}"
service caddy start
echo "::endgroup::"

echo "::group::Seed the sample accounts"
confirmed SEED_OK "seed the sample accounts" 600 "python3 $APP/current/seed.py"
echo "::endgroup::"

echo "::group::Check the public address"
# A new sprite's address asks for a Sprites sign-in until it is made public.
sapi -H "Content-Type: application/json" -X PUT -d '{"url_settings":{"auth":"public"}}' "$API/$SPRITE" >/dev/null
check_public "$PUB"
echo "::endgroup::"

echo "url=$PUB" >>"${GITHUB_OUTPUT:-/dev/stdout}"
