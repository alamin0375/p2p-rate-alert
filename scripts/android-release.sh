#!/bin/sh
# Builds the signed Android app and puts it into download/. Needs the project's signing key, which is
# not part of this repository. Android only installs an update if it is signed with the same key.
#
#   ANDROID_KEY_FILE=... ANDROID_KEY_PASSWORD=... sh scripts/android-release.sh
set -e
cd "$(dirname "$0")/../android"
: "${ANDROID_KEY_FILE:?is missing}" "${ANDROID_KEY_PASSWORD:?is missing}"
./gradlew --quiet assembleRelease
cp app/build/outputs/apk/release/app-release.apk ../download/p2p-rate-alert.apk
cd ..
RELEASE=1 node --test tests/download.test.mjs
