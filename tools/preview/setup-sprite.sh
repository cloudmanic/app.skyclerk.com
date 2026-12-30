#!/bin/bash
#
# Date: 2026-12-29
# Author: Spicer Matthews (spicer@skyclerk.com)
# Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
#
# Runs on the sprite. It fetches the helper programs a sandbox needs beside the app: a file store
# (MinIO), a mail catcher (MailHog) and the public proxy (Caddy). A program that is already there
# is kept, so a later push does not download it again.
set -euo pipefail

BIN=/usr/local/bin
CADDY_VERSION="2.8.4"
MINIO_VERSION="RELEASE.2025-09-07T16-13-09Z"
MC_VERSION="RELEASE.2025-08-13T08-35-41Z"

# fetch downloads one file to a temporary name and moves it into place only when the download is
# whole, so a broken download is never mistaken for an installed program.
fetch() {
	local url="$1" dest="$2"
	[ -x "$dest" ] && return 0
	curl -fsSL --retry 2 --retry-delay 2 --retry-connrefused --connect-timeout 15 --max-time 240 "$url" -o "$dest.part"
	chmod +x "$dest.part"
	mv -f "$dest.part" "$dest"
}

# fetch_caddy does the same for Caddy, which ships inside an archive.
fetch_caddy() {
	[ -x "$BIN/caddy" ] && return 0
	local dir
	dir="$(mktemp -d)"
	curl -fsSL --retry 2 --retry-delay 2 --retry-connrefused --connect-timeout 15 --max-time 240 \
		"https://github.com/caddyserver/caddy/releases/download/v${CADDY_VERSION}/caddy_${CADDY_VERSION}_linux_amd64.tar.gz" -o "$dir/caddy.tgz"
	tar -xzf "$dir/caddy.tgz" -C "$dir" caddy
	chmod +x "$dir/caddy"
	mv -f "$dir/caddy" "$BIN/caddy"
	rm -rf "$dir"
}

sudo chown "$(id -un)" "$BIN"

fetch "https://github.com/minio/minio/releases/download/${MINIO_VERSION}/minio.linux-amd64.${MINIO_VERSION}" "$BIN/minio" &
fetch "https://github.com/minio/mc/releases/download/${MC_VERSION}/mc.linux-amd64.${MC_VERSION}" "$BIN/mc" &
fetch "https://github.com/mailhog/MailHog/releases/download/v1.0.1/MailHog_linux_amd64" "$BIN/mailhog" &
fetch_caddy &

# One failed download fails the whole setup, so a sandbox never starts with a missing part.
for job in $(jobs -p); do
	wait "$job"
done

echo "setup-sprite OK: $("$BIN/caddy" version 2>&1 | head -1)"
