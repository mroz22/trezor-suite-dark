#!/usr/bin/env bash
# Suite Dark: GPG-signs every installer of a release build (.github/workflows/suite-dark-release.yml). The
# auto-updater downloads <installer>.asc next to the installer and verifies it with
# suite-app/desktop-app-main/scripts/app-key.asc before it installs anything. Unlike upstream's gnupg-sign.sh this
# fails when the key is missing or nothing was signed: an unsigned installer in the feed breaks every update.
set -euo pipefail

: "${GPG_KEY:?GPG_KEY (armored private key) is not set}"
: "${GPG_CSC_KEY_PASSWORD:?GPG_CSC_KEY_PASSWORD is not set}"

GNUPGHOME=$(mktemp -d)
export GNUPGHOME
trap 'rm -rf "$GNUPGHOME"' EXIT
printf '%s\n' "$GPG_KEY" | gpg --batch --quiet --import

shopt -s nullglob
files=(suite-app/desktop-app/build-electron/*.{AppImage,zip,dmg,exe})
if [ ${#files[@]} -eq 0 ]; then
    echo "No installers in suite-app/desktop-app/build-electron" >&2
    exit 1
fi

for f in "${files[@]}"; do
    gpg --batch --yes --armor --detach-sig --pinentry-mode loopback --passphrase "$GPG_CSC_KEY_PASSWORD" "$f"
    gpg --batch --verify "$f.asc" "$f"
done
