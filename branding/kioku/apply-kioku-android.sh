#!/usr/bin/env bash
# Local Omarchy layer: extends Kioku branding to Android on a scratch copy of the checkout, right after
# branding/scripts/apply-branding.sh and branding/kioku/apply-kioku.sh. Never runs on the checkout itself.
#
#   branding/kioku/apply-kioku-android.sh <copy root> [native|flutter|both]
#
# Defaults to `both` (brands native Kotlin `gallery-android/` and legacy Flutter `mobile/` when present).
# Rewrites Android app identity (applicationId, label, deep link & OAuth schemes, download folder, splash color),
# rewrites the phone_app i18n keys to Kioku, enables Kioku visual defaults on native builds, and installs
# Kioku's 5-petal pinwheel assets.
set -euo pipefail

KIOKU_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BRAND="$KIOKU_DIR/brand.json"
ENGINE="$KIOKU_DIR/kioku.mjs"

die() {
  echo "apply-kioku-android: $*" >&2
  exit 1
}

[[ $# -ge 1 && $# -le 2 && -d $1 ]] || die "usage: apply-kioku-android.sh <copy root> [native|flutter|both]"
ROOT="$(cd "$1" && pwd)"
TARGET="${2:-both}"
case "$TARGET" in
  native|flutter|both) ;;
  *) die "target must be native, flutter, or both (got '$TARGET')" ;;
esac

command -v node >/dev/null || die "needs node"
command -v jq >/dev/null || die "needs jq"

[[ ! -f $ROOT/i18n/gallery/en.json ]] \
  || die "$ROOT still has i18n/gallery/en.json: run apply-branding.sh and apply-kioku.sh on a build copy first"

NAME=$(jq -r '.name' "$BRAND")
APP_ID=$(jq -r '.android.application_id' "$BRAND")
SCHEME=$(jq -r '.android.deep_link_scheme' "$BRAND")
ASSETS="$KIOKU_DIR/$(jq -r '.assets.dir' "$BRAND")"

rule() {
  node "$ENGINE" rewrite "$ROOT" "$1" "$2"
}

echo "=== $NAME Android branding ($TARGET): $ROOT ($APP_ID, $SCHEME://) ==="

echo "--- i18n: phone_app strings -> $NAME ---"
node "$ENGINE" i18n-mobile "$ROOT/i18n"

brand_native() {
  [[ -d $ROOT/gallery-android/app ]] || die "$ROOT does not contain gallery-android/app"
  echo "--- Native Kotlin (gallery-android) strings, colors & manifest ---"

  rule gallery-android/app/src/main/res/values/strings.xml 1 <<'RULE'
  <string name="app_name" translatable="false">@NOODLE@</string>
=>
  <string name="app_name" translatable="false">@NAME@</string>
RULE

  rule gallery-android/app/src/debug/res/values/strings.xml 1 <<'RULE'
  <string name="app_name" translatable="false">@NOODLE@ Debug</string>
=>
  <string name="app_name" translatable="false">@NAME@ Debug</string>
RULE

  rule gallery-android/app/src/main/res/values/colors.xml 1 <<'RULE'
  <color name="window">#FBF8FF</color>
=>
  <color name="window">@ANDROID_SPLASH_LIGHT@</color>
RULE

  rule gallery-android/app/src/main/res/values-night/colors.xml 1 <<'RULE'
  <color name="window">#111318</color>
=>
  <color name="window">@ANDROID_SPLASH_DARK@</color>
RULE

  rule gallery-android/app/src/main/AndroidManifest.xml 1 <<'RULE'
      <!-- "Open with": shown from a copy, imported nowhere. -->
      <intent-filter android:label="@string/intent_view_in_app">
        <action android:name="android.intent.action.VIEW" />
        <category android:name="android.intent.category.DEFAULT" />
        <data android:scheme="content" />
        <data android:mimeType="image/*" />
        <data android:mimeType="video/*" />
      </intent-filter>
    </activity>
=>
      <!-- "Open with": shown from a copy, imported nowhere. -->
      <intent-filter android:label="@string/intent_view_in_app">
        <action android:name="android.intent.action.VIEW" />
        <category android:name="android.intent.category.DEFAULT" />
        <data android:scheme="content" />
        <data android:mimeType="image/*" />
        <data android:mimeType="video/*" />
      </intent-filter>
      <!-- Kioku's own scheme stays always enabled on MainActivity even when Noodle Gallery or Immich claims .Links. -->
      <intent-filter>
        <action android:name="android.intent.action.VIEW" />
        <category android:name="android.intent.category.DEFAULT" />
        <category android:name="android.intent.category.BROWSABLE" />
        <data android:scheme="@ANDROID_DEEP_LINK_SCHEME@" />
      </intent-filter>
    </activity>
RULE

  echo "--- Native Kotlin schemes, downloads, license & Kioku defaults ---"

  rule gallery-android/core/model/src/main/kotlin/de/opennoodle/gallery/core/model/DeepLink.kt 1 <<'RULE'
  private val schemes = setOf("immich", "@NOODLE_DEEP_LINK_SCHEME@")
=>
  private val schemes = setOf("immich", "@NOODLE_DEEP_LINK_SCHEME@", "@ANDROID_DEEP_LINK_SCHEME@")
RULE

  rule gallery-android/feature/widget/src/main/kotlin/de/opennoodle/gallery/feature/widget/WidgetView.kt 1 <<'RULE'
  is Route.Asset -> "@NOODLE_DEEP_LINK_SCHEME@://asset?id=${route.id}"
  is Route.Memory -> "@NOODLE_DEEP_LINK_SCHEME@://memory" + route.id?.let { "?id=$it" }.orEmpty()
=>
  is Route.Asset -> "@ANDROID_DEEP_LINK_SCHEME@://asset?id=${route.id}"
  is Route.Memory -> "@ANDROID_DEEP_LINK_SCHEME@://memory" + route.id?.let { "?id=$it" }.orEmpty()
RULE

  rule gallery-android/core/media/src/main/kotlin/de/opennoodle/gallery/core/media/AndroidDeviceLibrary.kt 1 <<'RULE'
    const val FOLDER = "DCIM/@UPSTREAM@/"
=>
    const val FOLDER = "@ANDROID_DOWNLOAD_DIR@/"
RULE

  rule gallery-android/app/src/main/kotlin/de/opennoodle/gallery/app/AppContent.kt 1 <<'RULE'
private val OWN_LICENSE = listOf(License("Gallery", BuildConfig.VERSION_NAME, "GNU Affero General Public License v3.0", "https://github.com/open-noodle/gallery/blob/main/LICENSE"))
=>
private val OWN_LICENSE = listOf(
  License("@NAME@", BuildConfig.VERSION_NAME, "GNU Affero General Public License v3.0", "https://github.com/open-noodle/gallery/blob/main/LICENSE"),
  License("@NOODLE@", BuildConfig.GALLERY_VERSION, "GNU Affero General Public License v3.0", "https://github.com/open-noodle/gallery/blob/main/LICENSE"),
)
RULE

  rule gallery-android/app/src/main/kotlin/de/opennoodle/gallery/app/AppGraph.kt 1 <<'RULE'
  val mapEngine: MapEngine = MapLibreEngine(app, app.cacheDir.resolve("map"), "Gallery/${BuildConfig.VERSION_NAME}")
=>
  val mapEngine: MapEngine = MapLibreEngine(app, app.cacheDir.resolve("map"), "@NAME@/${BuildConfig.VERSION_NAME}")
RULE

  rule gallery-android/app/src/main/kotlin/de/opennoodle/gallery/app/cast/ServerCastMedia.kt 1 <<'RULE'
  private val name: String = "Gallery Cast",
=>
  private val name: String = "@NAME@ Cast",
RULE

  rule gallery-android/core/api/src/main/kotlin/de/opennoodle/gallery/core/api/AppSettings.kt 1 <<'RULE'
object KiokuDefaults {
  val THEME_ID: String? = null
  const val JUSTIFIED: Boolean = false
}
=>
object KiokuDefaults {
  val THEME_ID: String? = ""
  const val JUSTIFIED: Boolean = true
}
RULE

  echo "--- Native Kotlin 5-petal Kioku pinwheel (launcher icon + animated Logo/Brand) ---"
  # Exact 5 petals from branding/kioku/assets/logo-mark.svg pre-transformed into gallery-android's 35x35 viewport,
  # ordered clockwise (bottom-left -> upper-left -> top -> upper-right -> bottom-right) so Swirl animates smoothly.
  cat >"$ROOT/gallery-android/app/src/main/res/drawable/logo.xml" <<'XML'
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="48dp" android:height="48dp" android:viewportWidth="35" android:viewportHeight="35">
  <path android:fillColor="#1E83F7" android:pathData="M14.7345 22.8355c-0.5186 -2.3437 -0.6884 -4.5749 -0.4977 -6.4224c-2.9782 1.3754 -5.8433 3.4991 -7.1284 5.2447c-0.0088 0.0121 -0.0172 0.0237 -0.0247 0.034c-1.8847 2.5944 -0.0307 5.4842 2.1986 7.1033c2.2289 1.6195 5.5503 2.4903 7.4354 -0.1042c0.026 -0.0353 0.0605 -0.0828 0.1019 -0.14C15.9783 27.0965 15.222 25.0388 14.7345 22.8355z" />
  <path android:fillColor="#ED79B5" android:pathData="M6.7419 20.2737c1.1233 -1.2498 2.8465 -2.6042 4.7912 -3.7493c2.0689 -1.2177 4.1382 -2.0684 5.9545 -2.4577c-2.2284 -2.4075 -5.1335 -4.4763 -7.1908 -5.1586c-0.0144 -0.0047 -0.0279 -0.0088 -0.04 -0.013c-3.0498 -0.9907 -5.2252 1.6656 -6.0763 4.2861c-0.8512 2.6205 -0.653 6.0484 2.3968 7.0391C6.6187 20.2337 6.6745 20.2518 6.7419 20.2737z" />
  <path android:fillColor="#FA2921" android:pathData="M16.5457 11.5294c1.7972 1.5912 3.2456 3.2963 4.1777 4.9033c1.6009 -2.8633 2.6707 -6.2656 2.6842 -8.4326c0 -0.0153 0 -0.0293 0 -0.0423c0 -3.2065 -3.1986 -4.4545 -5.954 -4.4545s-5.954 1.2479 -5.954 4.4545c0 0.0437 0 0.1023 0 0.173C13.0355 8.8136 14.8559 10.0336 16.5457 11.5294z" />
  <path android:fillColor="#FFB400" android:pathData="M30.7593 13.1369c-0.8512 -2.6205 -3.0265 -5.2768 -6.0763 -4.2861c-0.0419 0.0135 -0.0977 0.0316 -0.1647 0.0535c-0.1744 1.6712 -0.7721 3.78 -1.6726 5.8493c-0.9577 2.2009 -2.1321 4.1056 -3.3726 5.4884c3.2177 0.6381 6.7842 0.6037 8.8494 -0.053c0.0144 -0.0047 0.0279 -0.0093 0.04 -0.013C31.4124 19.1848 31.6105 15.7569 30.7593 13.1369z" />
  <path android:fillColor="#18C249" android:pathData="M27.8058 21.5244c-1.6433 0.3507 -3.8335 0.434 -6.08 0.2167c-2.3893 -0.2307 -4.5633 -0.7591 -6.2619 -1.5116c0.3874 3.2572 1.5223 6.6387 2.7851 8.4001c0.0088 0.0121 0.0172 0.0237 0.0247 0.034c1.8847 2.5944 5.2061 1.7237 7.4354 0.1042c2.2289 -1.6195 4.0833 -4.5093 2.1986 -7.1033C27.8816 21.629 27.8472 21.5816 27.8058 21.5244z" />
</vector>
XML

  rule gallery-android/ui/design/src/main/kotlin/de/opennoodle/gallery/ui/design/theme/Brand.kt 1 <<'RULE'
  val petals = listOf(Color(0xFF4E82F3), Color(0xFF6FC154), Color(0xFFECB32A), Color(0xFFD72D26), Color(0xFFB17DFF))
=>
  val petals = listOf(Color(0xFF1E83F7), Color(0xFFED79B5), Color(0xFFFA2921), Color(0xFFFFB400), Color(0xFF18C249))
RULE

  cat >"$ROOT/gallery-android/ui/design/src/main/kotlin/de/opennoodle/gallery/ui/design/components/Logo.kt" <<'KOTLIN'
package de.opennoodle.gallery.ui.design.components

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.vector.PathParser
import de.opennoodle.gallery.ui.design.theme.Brand

/**
 * Kioku's 5-petal pinwheel logo petal by petal (matching app/src/main/res/drawable/logo.xml),
 * ordered clockwise in a [SIZE] by [SIZE] box so Swirl and the blooming sign-in animation move each petal cleanly.
 */
object Logo {
  const val SIZE = 35f

  class Petal(val path: Path, val color: Color)

  val petals: List<Petal> by lazy { PATHS.zip(Brand.petals) { d, color -> Petal(PathParser().parsePathString(d).toPath(), color) } }

  private val PATHS = listOf(
    "M14.7345 22.8355c-0.5186 -2.3437 -0.6884 -4.5749 -0.4977 -6.4224c-2.9782 1.3754 -5.8433 3.4991 -7.1284 5.2447c-0.0088 0.0121 -0.0172 0.0237 -0.0247 0.034c-1.8847 2.5944 -0.0307 5.4842 2.1986 7.1033c2.2289 1.6195 5.5503 2.4903 7.4354 -0.1042c0.026 -0.0353 0.0605 -0.0828 0.1019 -0.14C15.9783 27.0965 15.222 25.0388 14.7345 22.8355z",
    "M6.7419 20.2737c1.1233 -1.2498 2.8465 -2.6042 4.7912 -3.7493c2.0689 -1.2177 4.1382 -2.0684 5.9545 -2.4577c-2.2284 -2.4075 -5.1335 -4.4763 -7.1908 -5.1586c-0.0144 -0.0047 -0.0279 -0.0088 -0.04 -0.013c-3.0498 -0.9907 -5.2252 1.6656 -6.0763 4.2861c-0.8512 2.6205 -0.653 6.0484 2.3968 7.0391C6.6187 20.2337 6.6745 20.2518 6.7419 20.2737z",
    "M16.5457 11.5294c1.7972 1.5912 3.2456 3.2963 4.1777 4.9033c1.6009 -2.8633 2.6707 -6.2656 2.6842 -8.4326c0 -0.0153 0 -0.0293 0 -0.0423c0 -3.2065 -3.1986 -4.4545 -5.954 -4.4545s-5.954 1.2479 -5.954 4.4545c0 0.0437 0 0.1023 0 0.173C13.0355 8.8136 14.8559 10.0336 16.5457 11.5294z",
    "M30.7593 13.1369c-0.8512 -2.6205 -3.0265 -5.2768 -6.0763 -4.2861c-0.0419 0.0135 -0.0977 0.0316 -0.1647 0.0535c-0.1744 1.6712 -0.7721 3.78 -1.6726 5.8493c-0.9577 2.2009 -2.1321 4.1056 -3.3726 5.4884c3.2177 0.6381 6.7842 0.6037 8.8494 -0.053c0.0144 -0.0047 0.0279 -0.0093 0.04 -0.013C31.4124 19.1848 31.6105 15.7569 30.7593 13.1369z",
    "M27.8058 21.5244c-1.6433 0.3507 -3.8335 0.434 -6.08 0.2167c-2.3893 -0.2307 -4.5633 -0.7591 -6.2619 -1.5116c0.3874 3.2572 1.5223 6.6387 2.7851 8.4001c0.0088 0.0121 0.0172 0.0237 0.0247 0.034c1.8847 2.5944 5.2061 1.7237 7.4354 0.1042c2.2289 -1.6195 4.0833 -4.5093 2.1986 -7.1033C27.8816 21.629 27.8472 21.5816 27.8058 21.5244z",
  )
}
KOTLIN

  echo "  branded native Kotlin app (gallery-android)"
}

brand_flutter() {
  [[ -f $ROOT/mobile/android/app/build.gradle ]] || die "$ROOT does not contain mobile/android/app/build.gradle"
  command -v rsvg-convert >/dev/null || die "needs rsvg-convert (librsvg)"
  local MAGICK=()
  if command -v magick >/dev/null; then
    MAGICK=(magick)
  elif command -v convert >/dev/null; then
    MAGICK=(convert)
  else
    die "needs ImageMagick (magick or convert)"
  fi

  echo "--- Legacy Flutter Android Gradle & Manifest ---"
  rule mobile/android/app/build.gradle 1 <<'RULE'
    applicationId "@NOODLE_BUNDLE_ID@"
=>
    applicationId "@ANDROID_APP_ID@"
RULE

  rule mobile/android/app/build.gradle 1 <<'RULE'
    resValue "string", "app_name", "@NOODLE@"
=>
    resValue "string", "app_name", "@NAME@"
RULE

  rule mobile/android/app/build.gradle 1 <<'RULE'
        resValue "string", "app_name", "@NOODLE@ PR ${prNumber}"
=>
        resValue "string", "app_name", "@NAME@ PR ${prNumber}"
RULE

  rule mobile/android/app/src/main/AndroidManifest.xml 1 <<'RULE'
  <application android:label="@NOODLE@"
=>
  <application android:label="@NAME@"
RULE

  rule mobile/android/app/src/main/AndroidManifest.xml 4 <<'RULE'
android:label="Upload to @NOODLE@"
=>
android:label="Upload to @NAME@"
RULE

  rule mobile/android/app/src/main/AndroidManifest.xml 2 <<'RULE'
android:label="View in @NOODLE@"
=>
android:label="View in @NAME@"
RULE

  rule mobile/android/app/src/main/AndroidManifest.xml 1 <<'RULE'
        <data android:scheme="@NOODLE_DEEP_LINK_SCHEME@" />
=>
        <data android:scheme="@NOODLE_DEEP_LINK_SCHEME@" />
        <data android:scheme="@ANDROID_DEEP_LINK_SCHEME@" />
RULE

  rule mobile/android/app/src/main/AndroidManifest.xml 1 <<'RULE'
        <data android:scheme="@NOODLE_BUNDLE_ID@" android:pathPrefix="/oauth-callback" />
=>
        <data android:scheme="@NOODLE_BUNDLE_ID@" android:pathPrefix="/oauth-callback" />
        <data android:scheme="@ANDROID_APP_ID@" android:pathPrefix="/oauth-callback" />
RULE

  rule mobile/android/app/src/debug/AndroidManifest.xml 1 <<'RULE'
android:label="@NOODLE@-Debug"
=>
android:label="@NAME@-Debug"
RULE

  rule mobile/android/app/src/main/res/values/strings.xml 1 <<'RULE'
  <string name="memory_widget_description">See memories from @UPSTREAM@.</string>
=>
  <string name="memory_widget_description">See memories from @NAME@.</string>
RULE

  rule mobile/android/app/src/main/res/values-v31/styles.xml 1 <<'RULE'
        <item name="android:windowSplashScreenBackground">#f6f8fe</item>
=>
        <item name="android:windowSplashScreenBackground">@ANDROID_SPLASH_LIGHT@</item>
RULE

  echo "--- Legacy Flutter Dart brand text & schemes ---"
  rule mobile/lib/constants/constants.dart 1 <<'RULE'
const String kAppTitle = '@NOODLE@';
=>
const String kAppTitle = '@NAME@';
RULE

  rule mobile/lib/widgets/common/immich_title_text.dart 1 <<'RULE'
      '@NOODLE@',
=>
      '@NAME@',
RULE

  rule mobile/lib/main.dart 1 <<'RULE'
    if (deepLink.uri.scheme == "immich" || deepLink.uri.scheme == "@NOODLE_DEEP_LINK_SCHEME@") {
=>
    if (deepLink.uri.scheme == "immich" || deepLink.uri.scheme == "@NOODLE_DEEP_LINK_SCHEME@" || deepLink.uri.scheme == "@ANDROID_DEEP_LINK_SCHEME@") {
RULE

  rule mobile/lib/services/download.service.dart 2 <<'RULE'
Platform.isAndroid ? 'DCIM/@UPSTREAM@' : null;
=>
Platform.isAndroid ? '@ANDROID_DOWNLOAD_DIR@' : null;
RULE

  echo "--- Legacy Flutter visual assets (from branding/kioku/assets) ---"
  local LOGO_MARK_SVG="$ASSETS/logo-mark.svg"
  local APP_ICON_PNG="$ASSETS/app-icon.png"
  local INLINE_LIGHT_SVG="$ASSETS/logo-inline-light.svg"
  local INLINE_DARK_SVG="$ASSETS/logo-inline-dark.svg"

  for req in "$LOGO_MARK_SVG" "$APP_ICON_PNG" "$INLINE_LIGHT_SVG" "$INLINE_DARK_SVG"; do
    [[ -f $req ]] || die "missing Kioku asset: $req"
  done

  local TMP
  TMP=$(mktemp -d)
  trap 'rm -rf "$TMP"' RETURN

  rsvg-convert -w 1024 -h 1024 "$LOGO_MARK_SVG" -o "$ROOT/mobile/assets/immich-logo.png"
  cp "$APP_ICON_PNG" "$ROOT/mobile/assets/immich-logo-w-bg.png"
  cp "$APP_ICON_PNG" "$ROOT/mobile/assets/immich-logo-w-bg-android.png"
  for spec in mdpi:48 hdpi:72 xhdpi:96 xxhdpi:144 xxxhdpi:192; do
    local density="${spec%%:*}" px="${spec##*:}"
    "${MAGICK[@]}" "$APP_ICON_PNG" -resize "${px}x${px}" -strip -define png:exclude-chunks=date,time \
      "$ROOT/mobile/android/app/src/main/res/mipmap-${density}/ic_launcher.png"
  done

  rsvg-convert -w 512 -h 512 "$LOGO_MARK_SVG" -o "$TMP/mark-raw.png"
  "${MAGICK[@]}" "$TMP/mark-raw.png" -trim +repage -resize 256x256 "$TMP/fg-mark.png"
  "${MAGICK[@]}" -size 432x432 xc:none "$TMP/fg-mark.png" -gravity center -composite \
    -strip -define png:exclude-chunks=date,time \
    "$ROOT/mobile/android/app/src/main/res/drawable/ic_launcher_foreground.png"
  cp "$ROOT/mobile/android/app/src/main/res/drawable/ic_launcher_foreground.png" \
    "$ROOT/mobile/assets/immich-logo-android-adaptive-icon.png"
  "${MAGICK[@]}" "$ROOT/mobile/android/app/src/main/res/drawable/ic_launcher_foreground.png" \
    -alpha extract -background white -alpha shape \
    -strip -define png:exclude-chunks=date,time \
    "$ROOT/mobile/android/app/src/main/res/drawable/ic_launcher_monochrome.png"

  cp "$INLINE_LIGHT_SVG" "$ROOT/mobile/assets/immich-logo-inline-light.svg"
  cp "$INLINE_DARK_SVG" "$ROOT/mobile/assets/immich-logo-inline-dark.svg"
  rsvg-convert -h 282 "$INLINE_LIGHT_SVG" -o "$ROOT/mobile/assets/immich-text-light.png"
  rsvg-convert -h 282 "$INLINE_DARK_SVG" -o "$ROOT/mobile/assets/immich-text-dark.png"

  "${MAGICK[@]}" "$TMP/mark-raw.png" -trim +repage -resize 480x480 "$TMP/splash-mark.png"
  "${MAGICK[@]}" -size 1152x1152 xc:none "$TMP/splash-mark.png" -gravity center -composite \
    -strip -define png:exclude-chunks=date,time \
    "$ROOT/mobile/assets/immich-splash-android12.png"
  rsvg-convert -w 512 -h 512 "$LOGO_MARK_SVG" -o "$ROOT/mobile/assets/immich-splash.png"

  rsvg-convert -w 96 -h 96 "$LOGO_MARK_SVG" -o "$TMP/notif-base.png"
  "${MAGICK[@]}" "$TMP/notif-base.png" -alpha extract -background white -alpha shape \
    -strip -define png:exclude-chunks=date,time "$TMP/notif-white.png"

  for spec in mdpi:288:192:24 hdpi:432:288:36 xhdpi:576:384:48 xxhdpi:864:576:72 xxxhdpi:1152:768:96; do
    IFS=: read -r density a12_px legacy_px notif_px <<<"$spec"
    local res_dir="$ROOT/mobile/android/app/src/main/res/drawable-${density}"
    local night_dir="$ROOT/mobile/android/app/src/main/res/drawable-night-${density}"
    "${MAGICK[@]}" "$ROOT/mobile/assets/immich-splash-android12.png" -resize "${a12_px}x${a12_px}" \
      -strip -define png:exclude-chunks=date,time "$res_dir/android12splash.png"
    "${MAGICK[@]}" "$ROOT/mobile/assets/immich-splash.png" -resize "${legacy_px}x${legacy_px}" \
      -strip -define png:exclude-chunks=date,time "$res_dir/splash.png"
    "${MAGICK[@]}" "$TMP/notif-white.png" -resize "${notif_px}x${notif_px}" \
      -strip -define png:exclude-chunks=date,time "$res_dir/notification_icon.png"
    if [[ -d "$night_dir" ]]; then
      cp "$res_dir/android12splash.png" "$night_dir/android12splash.png"
      cp "$res_dir/splash.png" "$night_dir/splash.png"
    fi
  done
  echo "  branded legacy Flutter app (mobile)"
}

case "$TARGET" in
  native) brand_native ;;
  flutter) brand_flutter ;;
  both)
    [[ -d $ROOT/gallery-android/app ]] && brand_native
    [[ -f $ROOT/mobile/android/app/build.gradle ]] && brand_flutter
    ;;
esac

echo "=== $NAME Android branding applied ==="
