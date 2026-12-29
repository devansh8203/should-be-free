#!/usr/bin/env bash
set -euo pipefail

# Build a standalone arm64-v8a Android beta APK for Should-Be-Free Expense Tracker.
# Usage: ./scripts/build-android-apk.sh [release|debug]

BUILD_TYPE="${1:-release}"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_DIR="${REPO_ROOT}/apps/expense-tracker"
ANDROID_DIR="${APP_DIR}/android"

export ANDROID_HOME="${ANDROID_HOME:-/opt/android-sdk}"
export ANDROID_SDK_ROOT="${ANDROID_SDK_ROOT:-${ANDROID_HOME}}"
export PATH="${ANDROID_HOME}/cmdline-tools/latest/bin:${ANDROID_HOME}/platform-tools:${PATH}"

echo "==> [1/4] Checking Android SDK at ${ANDROID_HOME}"
if [[ ! -d "${ANDROID_HOME}" ]]; then
  echo "ERROR: Android SDK not found at ${ANDROID_HOME}" >&2
  exit 1
fi

echo "==> [2/4] Running Expo Android prebuild"
cd "${APP_DIR}"
npx expo prebuild --platform android --no-install

echo "==> [3/4] Configuring arm64-v8a Gradle build (${BUILD_TYPE})"
cd "${ANDROID_DIR}"
cat > local.properties <<EOF
sdk.dir=${ANDROID_HOME}
EOF

if [[ "${BUILD_TYPE}" == "debug" ]]; then
  GRADLE_TASK="assembleDebug"
  APK_GLOB="app/build/outputs/apk/debug/*.apk"
else
  GRADLE_TASK="assembleRelease"
  APK_GLOB="app/build/outputs/apk/release/*.apk"
fi

./gradlew "${GRADLE_TASK}" \
  -PreactNativeArchitectures=arm64-v8a \
  --no-daemon \
  --stacktrace

echo "==> [4/4] Locating built APK"
mkdir -p "${REPO_ROOT}/dist"
APK_PATH="$(ls -t ${APK_GLOB} 2>/dev/null | head -n 1 || true)"
if [[ -z "${APK_PATH}" || ! -f "${APK_PATH}" ]]; then
  echo "ERROR: Expected APK not found matching ${APK_GLOB}" >&2
  exit 1
fi

OUT_APK="${REPO_ROOT}/dist/should-be-free-beta-arm64-v8a-${BUILD_TYPE}.apk"
cp "${APK_PATH}" "${OUT_APK}"
ls -lh "${OUT_APK}"
echo "SUCCESS: Built ${OUT_APK}"
