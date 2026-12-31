#!/bin/bash
#
# Date: 2026-12-29
# Author: Spicer Matthews (spicer@skyclerk.com)
# Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
#
# Builds everything a pull request's sandbox runs into one archive: the server, the web app, the
# fonts, the seed and the sprite's own setup files. deploy.sh sends that archive to the sprite.
#
# usage: tools/preview/build.sh <version> <bundle.tgz>
set -euo pipefail

VERSION="${1:?usage: build.sh <version> <bundle.tgz>}"
OUT="${2:?usage: build.sh <version> <bundle.tgz>}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

# The web app, built with the sandbox settings in frontend/.env.preview.
cd "$ROOT/frontend"
[ -d node_modules ] || npm ci
npm run build:preview -- --outDir "$STAGE/frontend" --emptyOutDir

# deploy.sh reads this file back through the public address to prove that the sandbox serves this build.
printf '%s\n' "$VERSION" >"$STAGE/frontend/preview-version.txt"

# The server, for the sprite's Linux. It carries SQLite, which is C code, and it is linked with
# no outside libraries so that it runs whatever the sprite has installed.
cd "$ROOT/backend"
CGO_ENABLED=1 GOOS=linux GOARCH=amd64 go build \
	-tags "netgo osusergo sqlite_omit_load_extension" \
	-ldflags "-s -w -linkmode external -extldflags '-static'" \
	-o "$STAGE/skyclerk" .

cp -R "$ROOT/fonts" "$STAGE/fonts"
cp -R "$ROOT/tools/preview/assets" "$STAGE/assets"
cp "$ROOT/tools/preview/Caddyfile" "$ROOT/tools/preview/setup-sprite.sh" "$ROOT/tools/preview/seed.py" "$STAGE/"

# COPYFILE_DISABLE keeps a Mac from adding its own hidden files to the archive.
COPYFILE_DISABLE=1 tar -czf "$OUT" -C "$STAGE" .
echo "built $OUT ($VERSION, $(du -h "$OUT" | cut -f1))"
