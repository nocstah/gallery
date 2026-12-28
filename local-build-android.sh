#!/usr/bin/env bash
# Local Omarchy layer: build a branded, signed Kioku Android APK from this checkout on a scratch copy.
# Builds the native Kotlin/Compose app (gallery-android/) by default; pass --flutter for the legacy Flutter app.
#
# Never modifies the git checkout. Reuses incremental Gradle caches under $WORK unless --clean is passed.
#
#   ./local-build-android.sh                   # build native release APK (arm64 + armv7 + x64) into ~/.cache/gallery-android-build/out/
#   ./local-build-android.sh --abi arm64       # fast arm64-v8a-only native APK for a modern Android phone
#   ./local-build-android.sh --abi x64         # fast x86_64-only native APK for the local Android emulator
#   ./local-build-android.sh --debug           # build debug APK (installs alongside release as .debug)
#   ./local-build-android.sh --install         # build and install via adb (auto-selects phone, or kioku-pixel emulator)
#   ./local-build-android.sh --install SERIAL  # build and install onto a specific adb device serial
#   ./local-build-android.sh --brand noodle    # build Noodle Gallery branding without the Kioku layer
#   ./local-build-android.sh --flutter         # build legacy Flutter APK (mobile/) instead of native Kotlin
#   ./local-build-android.sh --clean           # wipe scratch build caches before building
set -euo pipefail

SRC="$(cd "$(dirname "$0")" && pwd)"
WORK="${GALLERY_ANDROID_BUILD_DIR:-$HOME/.cache/gallery-android-build}"
OUT_DIR="$WORK/out"
SIGNING_ENV="${KIOKU_ANDROID_SIGNING_ENV:-$HOME/.config/kioku-android/signing.env}"
VERSION="${GALLERY_FORK_VERSION:-$(git -C "$SRC" describe --tags --abbrev=0 --match 'v[0-9]*.[0-9]*.[0-9]*' 2>/dev/null || echo v6.0.0)}"
BRAND="${GALLERY_BRAND:-kioku}"
ENGINE="native"
BUILD_TYPE="release"
ABI_MODE="all"
DO_INSTALL=0
INSTALL_SERIAL=""
DO_CLEAN=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --abi)
      [[ $# -ge 2 ]] || { echo "missing value for --abi (all|arm64|x64|split)" >&2; exit 2; }
      ABI_MODE="$2"
      shift 2
      ;;
    --install)
      DO_INSTALL=1
      if [[ $# -ge 2 && "$2" != --* ]]; then
        INSTALL_SERIAL="$2"
        shift 2
      else
        shift
      fi
      ;;
    --brand)
      [[ $# -ge 2 ]] || { echo "missing value for --brand (kioku|noodle)" >&2; exit 2; }
      BRAND="$2"
      shift 2
      ;;
    --debug)
      BUILD_TYPE="debug"
      shift
      ;;
    --flutter)
      ENGINE="flutter"
      shift
      ;;
    --native)
      ENGINE="native"
      shift
      ;;
    --clean)
      DO_CLEAN=1
      shift
      ;;
    -h|--help)
      sed -n '2,16p' "$0"
      exit 0
      ;;
    *)
      echo "unknown option: $1" >&2
      exit 2
      ;;
  esac
done

case "$BRAND" in
  kioku) [[ -f "$SRC/branding/kioku/brand.json" ]] || BRAND=noodle ;;
  noodle) ;;
  *) echo "BRAND must be kioku or noodle, not '$BRAND'" >&2; exit 1 ;;
esac

# Resolve pinned toolchains deterministically.
JAVA_HOME_PIN="$HOME/.local/share/mise/installs/java/21.0.2"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
export ANDROID_SDK_ROOT="${ANDROID_SDK_ROOT:-$ANDROID_HOME}"
[[ -d "$JAVA_HOME_PIN" ]] && export JAVA_HOME="$JAVA_HOME_PIN"
[[ -d "$ANDROID_HOME" ]] || { echo "Android SDK not found at $ANDROID_HOME" >&2; exit 1; }
export PATH="${JAVA_HOME:+$JAVA_HOME/bin:}$HOME/.local/share/mise/shims:$HOME/.cargo/bin:$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$PATH"

# Load persistent local release keystore (never committed to git).
if [[ "$BUILD_TYPE" == "release" ]]; then
  if [[ -f "$SIGNING_ENV" ]]; then
    # shellcheck disable=SC1090
    source "$SIGNING_ENV"
  fi
  if [[ -z "${KEYSTORE_PATH:-}" || ! -f "$KEYSTORE_PATH" ]]; then
    echo "Signing keystore not found ($SIGNING_ENV). Release APK would fall back to debug key." >&2
    exit 1
  fi
fi

if [[ $DO_CLEAN -eq 1 ]]; then
  echo "Cleaning scratch build directory $WORK/src ..."
  rm -rf "$WORK/src"
fi

mkdir -p "$WORK/src" "$OUT_DIR"

echo "=== Syncing checkout -> $WORK/src ($ENGINE, $BRAND, $VERSION) ==="
rsync -a --delete \
  --exclude '.git' \
  --exclude 'node_modules' \
  --exclude 'web/build' \
  --exclude 'web/.svelte-kit' \
  --exclude 'server/dist' \
  --exclude 'mobile/build' \
  --exclude 'mobile/.dart_tool' \
  --exclude 'mobile/android/.gradle' \
  --exclude 'mobile/android/local.properties' \
  --exclude 'mobile/android/key.jks' \
  --exclude 'mobile/generated' \
  --exclude 'native/target' \
  --exclude 'gallery-android/.gradle' \
  --exclude 'gallery-android/.kotlin' \
  --exclude 'gallery-android/build' \
  --exclude 'gallery-android/*/build' \
  --exclude 'gallery-android/*/*/build' \
  "$SRC/" "$WORK/src/"

echo "=== Applying Noodle branding ($VERSION) ==="
(cd "$WORK/src" && FORK_VERSION="$VERSION" ./branding/scripts/apply-branding.sh >"$WORK/branding.log" 2>&1) \
  || { echo "apply-branding failed, see $WORK/branding.log" >&2; tail -25 "$WORK/branding.log" >&2; exit 1; }

if [[ "$BRAND" == "kioku" ]]; then
  echo "=== Applying Kioku web + Android ($ENGINE) branding ==="
  {
    "$WORK/src/branding/kioku/apply-kioku.sh" "$WORK/src"
    "$WORK/src/branding/kioku/verify-kioku.sh" "$WORK/src"
    "$WORK/src/branding/kioku/apply-kioku-android.sh" "$WORK/src" "$ENGINE"
  } >"$WORK/kioku-android.log" 2>&1 \
    || { echo "Kioku branding failed, see $WORK/kioku-android.log" >&2; tail -30 "$WORK/kioku-android.log" >&2; exit 1; }
fi

VERSION_NAME="${VERSION#v}"
VERSION_CODE=$(( $(date +%s) / 60 ))

if [[ "$BRAND" == "kioku" ]]; then
  APP_ID="$(jq -r '.android.application_id' "$SRC/branding/kioku/brand.json")"
else
  APP_ID="$(jq -r '.mobile.bundle_id' "$SRC/branding/config.json")"
fi
# Both native and Flutter Gradle configs set `debug { applicationIdSuffix = ".debug" }`, so Gradle always receives
# the base APP_ID while INSTALLED_APP_ID tracks the final package ID for logging.
INSTALLED_APP_ID="$APP_ID"
if [[ "$BUILD_TYPE" == "debug" ]]; then
  INSTALLED_APP_ID="${APP_ID}.debug"
fi

if [[ "$ENGINE" == "native" ]]; then
  GRADLE_ARGS=(--no-daemon)
  OUT_SUFFIX=""
  case "$ABI_MODE" in
    all)
      CHECK_ABIS=(arm64-v8a armeabi-v7a x86_64)
      ;;
    arm64)
      GRADLE_ARGS+=(-Pgallery.abis=arm64-v8a)
      CHECK_ABIS=(arm64-v8a)
      OUT_SUFFIX="-arm64"
      ;;
    x64)
      GRADLE_ARGS+=(-Pgallery.abis=x86_64)
      CHECK_ABIS=(x86_64)
      OUT_SUFFIX="-x64"
      ;;
    *)
      echo "native build supports --abi all|arm64|x64 (got '$ABI_MODE')" >&2
      exit 2
      ;;
  esac

  if [[ "$BUILD_TYPE" == "debug" ]]; then
    TASKS=(:app:assembleDebug :app:nativeAlignmentCheckDebug)
    BUILT_APK="$WORK/src/gallery-android/app/build/outputs/apk/debug/app-debug.apk"
    OUT_SUFFIX="${OUT_SUFFIX}-debug"
  else
    TASKS=(:app:assembleRelease :app:nativeAlignmentCheckRelease :app:releaseContentsCheckRelease)
    BUILT_APK="$WORK/src/gallery-android/app/build/outputs/apk/release/app-release.apk"
  fi

  echo "=== Building native Kotlin $BRAND APK ($INSTALLED_APP_ID, $VERSION_NAME, code $VERSION_CODE, $BUILD_TYPE, abi=$ABI_MODE) ==="
  (
    cd "$WORK/src/gallery-android"
    export GALLERY_ANDROID_APPLICATION_ID="$APP_ID"
    export GALLERY_ANDROID_VERSION_NAME="$VERSION_NAME"
    export GALLERY_ANDROID_VERSION_CODE="$VERSION_CODE"
    export GALLERY_VERSION="$VERSION_NAME"
    if [[ "$BUILD_TYPE" == "release" ]]; then
      export GALLERY_PREVIEW_KEYSTORE="$KEYSTORE_PATH"
      export GALLERY_PREVIEW_KEYSTORE_PASSWORD="$ANDROID_STORE_PASSWORD"
      export GALLERY_PREVIEW_KEY_ALIAS="$ALIAS"
      export GALLERY_PREVIEW_KEY_PASSWORD="$ANDROID_KEY_PASSWORD"
    fi
    ./gradlew "${GRADLE_ARGS[@]}" "${TASKS[@]}"
  )
else
  # Legacy Flutter build path (--flutter)
  FLUTTER_VER="$(awk '/^[[:space:]]*flutter:[[:space:]]*/ { print $2; exit }' "$SRC/mobile/pubspec.yaml")"
  FLUTTER_BIN_DIR="$HOME/.local/share/mise/installs/aqua-flutter-flutter/$FLUTTER_VER/flutter/bin"
  [[ -x "$FLUTTER_BIN_DIR/flutter" ]] || { echo "Flutter $FLUTTER_VER not found at $FLUTTER_BIN_DIR" >&2; exit 1; }
  export PATH="$FLUTTER_BIN_DIR:$PATH"

  if [[ -d "$SRC/mobile/generated/openapi" && ! -d "$WORK/src/mobile/generated/openapi" ]]; then
    mkdir -p "$WORK/src/mobile/generated"
    cp -a "$SRC/mobile/generated/openapi" "$WORK/src/mobile/generated/openapi"
  fi
  if [[ "$BUILD_TYPE" == "release" ]]; then
    install -m 600 "$KEYSTORE_PATH" "$WORK/src/mobile/android/key.jks"
    trap 'rm -f "$WORK/src/mobile/android/key.jks"' EXIT
  else
    rm -f "$WORK/src/mobile/android/key.jks"
  fi

  export MISE_TRUSTED_CONFIG_PATHS="$WORK/src:$SRC"
  for cfg in "$WORK/src/mise.toml" "$WORK/src/mobile/mise.toml" "$WORK/src/native/mise.toml"; do
    [[ -f "$cfg" ]] && mise trust "$cfg" >/dev/null
  done

  echo "=== Preparing Flutter dependencies & branded i18n/codegen ==="
  (
    cd "$WORK/src"
    if [[ ! -d mobile/generated/openapi/lib ]]; then
      (cd open-api && bash ./bin/generate-dart-sdk.sh)
    fi
    cd mobile
    flutter pub get --enforce-lockfile
    node ./scripts/build_runner_patch.mjs
    rm -rf ../i18n/gallery/merged
    node ../i18n/gallery/merge.mjs
    dart run easy_localization:generate -S ../i18n/gallery/merged
    dart format lib/generated/codegen_loader.g.dart >/dev/null
    dart run bin/generate_keys.dart
    dart format lib/generated/translations.g.dart >/dev/null
    if [[ ! -f lib/routing/router.gr.dart ]]; then
      dart run drift_dev make-migrations
      dart run build_runner build --delete-conflicting-outputs
      dart format lib/routing/router.gr.dart >/dev/null
      ls pigeon/*.dart | xargs -n1 -P4 -I{} dart run pigeon --input {}
      dart format lib/platform/ >/dev/null
    fi
  )

  BUILD_ARGS=(apk "--$BUILD_TYPE" --build-name="$VERSION_NAME" --build-number="$VERSION_CODE")
  CHECK_ABIS=()
  OUT_SUFFIX="-flutter"
  case "$ABI_MODE" in
    all) CHECK_ABIS=(arm64-v8a armeabi-v7a) ;;
    arm64) BUILD_ARGS+=(--target-platform android-arm64); CHECK_ABIS=(arm64-v8a); OUT_SUFFIX="-flutter-arm64" ;;
    x64) BUILD_ARGS+=(--target-platform android-x64); CHECK_ABIS=(x86_64); OUT_SUFFIX="-flutter-x64" ;;
    split) BUILD_ARGS+=(--split-per-abi); CHECK_ABIS=(arm64-v8a) ;;
    *) echo "invalid --abi '$ABI_MODE'" >&2; exit 2 ;;
  esac
  if [[ "$BUILD_TYPE" == "debug" ]]; then
    OUT_SUFFIX="${OUT_SUFFIX}-debug"
  fi

  echo "=== Building $BUILD_TYPE legacy Flutter $BRAND APK ($INSTALLED_APP_ID, $VERSION_NAME, code $VERSION_CODE, abi=$ABI_MODE) ==="
  (
    cd "$WORK/src/mobile"
    if [[ "$BUILD_TYPE" == "release" ]]; then
      export ALIAS ANDROID_KEY_PASSWORD ANDROID_STORE_PASSWORD
    fi
    flutter build "${BUILD_ARGS[@]}"
  )

  APK_DIR="$WORK/src/mobile/build/app/outputs/flutter-apk"
  if [[ "$ABI_MODE" == "split" ]]; then
    BUILT_APK="$APK_DIR/app-arm64-v8a-${BUILD_TYPE}.apk"
    cp "$APK_DIR"/app-*-"${BUILD_TYPE}".apk "$OUT_DIR/"
  else
    BUILT_APK="$APK_DIR/app-${BUILD_TYPE}.apk"
  fi
fi

[[ -f "$BUILT_APK" ]] || { echo "Expected APK not found at $BUILT_APK" >&2; exit 1; }

echo "=== Verifying 16 KB ELF page alignment ==="
python3 - "$BUILT_APK" "${CHECK_ABIS[@]}" <<'PY'
import struct, sys, zipfile
apk = sys.argv[1]
required_abis = sys.argv[2:]
with zipfile.ZipFile(apk) as z:
    names = set(z.namelist())
    for abi in required_abis:
        libs = [n for n in names if n.startswith(f"lib/{abi}/") and n.endswith(".so")]
        if not libs:
            print(f"ERROR: no native libs for {abi} in {apk}", file=sys.stderr)
            sys.exit(1)
        print(f"OK: {abi} ({len(libs)} native libs)")
    bad = []
    for name in sorted(names):
        if not name.endswith(".so") or not any(f"/lib/{a}/" in f"/{name}" for a in ("arm64-v8a", "x86_64")):
            continue
        b = z.read(name)
        phoff = struct.unpack_from("<Q", b, 0x20)[0]
        phentsize, phnum = struct.unpack_from("<HH", b, 0x36)
        aligns = [
            struct.unpack_from("<Q", b, phoff + i * phentsize + 48)[0]
            for i in range(phnum)
            if struct.unpack_from("<I", b, phoff + i * phentsize)[0] == 1
        ]
        align = min(aligns)
        if align < 16384:
            print(f"BAD {align:>6} {name}", file=sys.stderr)
            bad.append(name)
    if bad:
        print(f"ERROR: {len(bad)} 64-bit native libs not 16 KB aligned", file=sys.stderr)
        sys.exit(1)
    print("OK: all 64-bit native libraries are 16 KB page-aligned")
PY

FINAL_APK="$OUT_DIR/${BRAND}-${VERSION}${OUT_SUFFIX}.apk"
cp "$BUILT_APK" "$FINAL_APK"
ln -sfn "$(basename "$FINAL_APK")" "$OUT_DIR/${BRAND}-latest.apk"
echo "Built $BUILD_TYPE $ENGINE APK: $FINAL_APK ($(du -h "$FINAL_APK" | cut -f1))"

if [[ $DO_INSTALL -eq 1 ]]; then
  if [[ -z "$INSTALL_SERIAL" ]]; then
    PHYS=$(adb devices | awk 'NR>1 && $2=="device" && $1 !~ /^emulator-/ { print $1; exit }')
    if [[ -n "$PHYS" ]]; then
      INSTALL_SERIAL="$PHYS"
    elif adb devices | awk 'NR>1 && $2=="device" && $1=="emulator-5554" { found=1 } END { exit !found }'; then
      INSTALL_SERIAL="emulator-5554"
    else
      echo "No physical phone or kioku-pixel (emulator-5554) found. Pass --install <serial> explicitly." >&2
      adb devices -l >&2
      exit 1
    fi
  fi
  echo "=== Installing onto $INSTALL_SERIAL ==="
  adb -s "$INSTALL_SERIAL" install -r "$FINAL_APK"
  echo "Installed $INSTALLED_APP_ID on $INSTALL_SERIAL"
fi
