package de.opennoodle.gallery.ui.design.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import de.opennoodle.gallery.ui.design.R
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow

/**
 * Derived color roles for one face (light or dark) of a [KiokuThemeSpec].
 * Mirrors `Face` in `web/src/lib/theme/derive.ts` and `mobile/lib/gallery/theme/kioku_theme_derive.dart`.
 */
@Immutable
data class KiokuFacePalette(
  val isDark: Boolean,
  val surface: Color,
  val ink: Color,
  val muted: Color,
  val hairline: Color,
  val chrome: Color,
  val gray: Color,
  val accent: Color,
  val onAccent: Color,
  val danger: Color,
  val glassSurface: Color,
  val glassMuted: Color,
) {
  /**
   * Maps Kioku's color roles onto a Material 3 [ColorScheme]:
   * - Active Border & Inversion: `primary` is `ink` (active chrome inverts to ink fill + surface text),
   *   while `secondary` / `tertiary` hold `accent` (focus rings, selection, cursors).
   * - Hairline Rule: surface containers stay close to `surface` with zero surface-tint wash and `outline` = `hairline`.
   */
  fun toColorScheme(): ColorScheme {
    val low = mixOklab(surface, ink, 0.025)
    val mid = mixOklab(surface, ink, 0.045)
    val high = mixOklab(surface, ink, 0.07)
    val highest = mixOklab(surface, ink, 0.10)
    val errorBg = mixOklab(surface, danger, if (isDark) 0.24 else 0.14)
    val dim = mixOklab(surface, ink, 0.04)

    return if (isDark) {
      darkColorScheme(
        primary = ink,
        onPrimary = surface,
        primaryContainer = chrome,
        onPrimaryContainer = ink,
        inversePrimary = surface,
        secondary = accent,
        onSecondary = onAccent,
        secondaryContainer = chrome,
        onSecondaryContainer = ink,
        tertiary = accent,
        onTertiary = onAccent,
        tertiaryContainer = chrome,
        onTertiaryContainer = ink,
        background = surface,
        onBackground = ink,
        surface = surface,
        onSurface = ink,
        surfaceVariant = highest,
        onSurfaceVariant = muted,
        surfaceTint = Color.Transparent,
        inverseSurface = ink,
        inverseOnSurface = surface,
        error = danger,
        onError = surface,
        errorContainer = errorBg,
        onErrorContainer = danger,
        outline = hairline,
        outlineVariant = hairline,
        scrim = Color.Black,
        surfaceBright = surface,
        surfaceDim = dim,
        surfaceContainerLowest = surface,
        surfaceContainerLow = low,
        surfaceContainer = mid,
        surfaceContainerHigh = high,
        surfaceContainerHighest = highest,
      )
    } else {
      lightColorScheme(
        primary = ink,
        onPrimary = surface,
        primaryContainer = chrome,
        onPrimaryContainer = ink,
        inversePrimary = surface,
        secondary = accent,
        onSecondary = onAccent,
        secondaryContainer = chrome,
        onSecondaryContainer = ink,
        tertiary = accent,
        onTertiary = onAccent,
        tertiaryContainer = chrome,
        onTertiaryContainer = ink,
        background = surface,
        onBackground = ink,
        surface = surface,
        onSurface = ink,
        surfaceVariant = highest,
        onSurfaceVariant = muted,
        surfaceTint = Color.Transparent,
        inverseSurface = ink,
        inverseOnSurface = surface,
        error = danger,
        onError = surface,
        errorContainer = errorBg,
        onErrorContainer = danger,
        outline = hairline,
        outlineVariant = hairline,
        scrim = Color.Black,
        surfaceBright = surface,
        surfaceDim = dim,
        surfaceContainerLowest = surface,
        surfaceContainerLow = low,
        surfaceContainer = mid,
        surfaceContainerHigh = high,
        surfaceContainerHighest = highest,
      )
    }
  }
}

/** Pair of derived light and dark faces for a [KiokuThemeSpec]. */
@Immutable
data class KiokuDerivedTheme(val light: KiokuFacePalette, val dark: KiokuFacePalette) {
  fun face(dark: Boolean): KiokuFacePalette = if (dark) this.dark else light
}

/**
 * Active Kioku visual tokens exposed through [LocalKiokuTokens] when a Kioku theme is enabled
 * (`ThemeSettings.kiokuThemeId != null`). Null when using Gallery's classic Material presets.
 */
@Immutable
data class KiokuVisualTokens(
  val themeId: String,
  val face: KiokuFacePalette,
  val roundedCorners: Boolean = false,
  val tileGapDp: Int = 2,
) {
  val cornerRadiusDp: Int get() = if (roundedCorners) 8 else 0
}

val LocalKiokuTokens = staticCompositionLocalOf<KiokuVisualTokens?> { null }

/** Available Kioku photo grid gap presets (dp): tight (2, default), compact (4), tiled (8). */
val KiokuTileGapChoices = listOf(2, 4, 8)

private val RampPositions = doubleArrayOf(0.0, 0.035, 0.08, 0.14, 0.45, 0.56, 0.66, 0.76, 0.85, 0.925, 1.0)

/**
 * Derives both light and dark [KiokuFacePalette]s from [spec] using OKLab perceptual mixing
 * and WCAG contrast pushing, matching `web/src/lib/theme/derive.ts` and `kioku_theme_derive.dart`.
 */
fun deriveKiokuTheme(spec: KiokuThemeSpec): KiokuDerivedTheme {
  if (spec.id.isEmpty()) {
    return KiokuDerivedTheme(
      light = buildFace(
        isDark = false,
        surface = Color(0xFFFFFFFF),
        ink = Color(0xFF1F1F1F),
        rawAccent = Color(0xFF0B57D0),
      ),
      dark = buildFace(
        isDark = true,
        surface = Color(0xFF131314),
        ink = Color(0xFFE8E6E3),
        rawAccent = Color(0xFF7AA2F7),
      ),
    )
  }

  val hi = if (spec.isLight) (spec.lighterBackground ?: spec.background) else spec.foreground
  val lo = if (spec.isLight) spec.foreground else spec.background
  val ramp = RampPositions.map { t -> mixOklab(hi, lo, t) }

  val lightSurface = if (spec.isLight) spec.background else ramp[0]
  val lightInk = if (spec.isLight) spec.foreground else ramp[10]
  val darkSurface = if (spec.isLight) ramp[10] else spec.background
  val darkInk = if (spec.isLight) ramp[0] else spec.foreground

  return KiokuDerivedTheme(
    light = buildFace(isDark = false, surface = lightSurface, ink = lightInk, rawAccent = spec.accent),
    dark = buildFace(isDark = true, surface = darkSurface, ink = darkInk, rawAccent = spec.accent),
  )
}

private fun buildFace(isDark: Boolean, surface: Color, ink: Color, rawAccent: Color): KiokuFacePalette {
  val accent = pushContrast(rawAccent, surface, 5.2)
  val onAccent = if (wcagContrast(surface, accent) >= 4.5) surface else ink
  val muted = pushContrast(mixOklab(surface, ink, 0.55), surface, 4.6)
  val hairline = mixOklab(surface, ink, 0.13)
  val chrome = mixOklab(surface, ink, 0.045)
  val gray = mixOklab(surface, ink, 0.10)

  val baseDanger = if (isDark) Color(0xFFF06A65) else Color(0xFF9F1A1C)
  val danger = pushContrast(mixOklab(ink, baseDanger, if (isDark) 0.65 else 0.80), surface, 4.6)

  val glassMuted = mixOklab(muted, ink, 0.5)
  val glassAlpha = computeGlassAlpha(surface, glassMuted)

  return KiokuFacePalette(
    isDark = isDark,
    surface = surface,
    ink = ink,
    muted = muted,
    hairline = hairline,
    chrome = chrome,
    gray = gray,
    accent = accent,
    onAccent = onAccent,
    danger = danger,
    glassSurface = surface.copy(alpha = glassAlpha),
    glassMuted = glassMuted,
  )
}

private fun computeGlassAlpha(surface: Color, mutedOnGlass: Color): Float {
  var step = 76
  while (step <= 94) {
    val alpha = step / 100f
    val overWhite = surface.copy(alpha = alpha).compositeOver(Color.White)
    val overBlack = surface.copy(alpha = alpha).compositeOver(Color.Black)
    if (wcagContrast(mutedOnGlass, overWhite) >= 4.6 && wcagContrast(mutedOnGlass, overBlack) >= 4.6) {
      return alpha
    }
    step += 2
  }
  return 0.94f
}

private fun toLinear(c: Double): Double = if (c <= 0.04045) c / 12.92 else ((c + 0.055) / 1.055).pow(2.4)

private fun toGamma(c: Double): Double = if (c <= 0.0031308) 12.92 * c else 1.055 * c.pow(1.0 / 2.4) - 0.055

private fun cbrtSigned(x: Double): Double = if (x < 0.0) -(-x).pow(1.0 / 3.0) else x.pow(1.0 / 3.0)

private data class Oklab(val l: Double, val a: Double, val b: Double)

private fun toOklab(c: Color): Oklab {
  val r = toLinear(c.red.toDouble())
  val g = toLinear(c.green.toDouble())
  val b = toLinear(c.blue.toDouble())
  val l = cbrtSigned(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  val m = cbrtSigned(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  val s = cbrtSigned(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return Oklab(
    l = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    a = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    b = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  )
}

private fun fromOklab(lab: Oklab): Color {
  val l = (lab.l + 0.3963377774 * lab.a + 0.2158037573 * lab.b).pow(3.0)
  val m = (lab.l - 0.1055613458 * lab.a - 0.0638541728 * lab.b).pow(3.0)
  val s = (lab.l - 0.0894841775 * lab.a - 1.2914855480 * lab.b).pow(3.0)
  val r = toGamma(max(0.0, 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)).coerceIn(0.0, 1.0)
  val g = toGamma(max(0.0, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)).coerceIn(0.0, 1.0)
  val b = toGamma(max(0.0, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s)).coerceIn(0.0, 1.0)
  return Color(red = r.toFloat(), green = g.toFloat(), blue = b.toFloat(), alpha = 1f)
}

/** Mixes [a] toward [b] by [t] in OKLab perceptual space. */
fun mixOklab(a: Color, b: Color, t: Double): Color {
  val c1 = toOklab(a)
  val c2 = toOklab(b)
  return fromOklab(
    Oklab(
      l = c1.l + (c2.l - c1.l) * t,
      a = c1.a + (c2.a - c1.a) * t,
      b = c1.b + (c2.b - c1.b) * t,
    ),
  )
}

fun relativeLuminance(c: Color): Double =
  0.2126 * toLinear(c.red.toDouble()) + 0.7152 * toLinear(c.green.toDouble()) + 0.0722 * toLinear(c.blue.toDouble())

fun wcagContrast(a: Color, b: Color): Double {
  val la = relativeLuminance(a)
  val lb = relativeLuminance(b)
  val hi = max(la, lb)
  val lo = min(la, lb)
  return (hi + 0.05) / (lo + 0.05)
}

/** Moves [color] in OKLab lightness away from [against] until WCAG contrast reaches [target]. */
fun pushContrast(color: Color, against: Color, target: Double): Color {
  var lab = toOklab(color)
  val step = if (relativeLuminance(against) > 0.18) -0.01 else 0.01
  var current = fromOklab(lab)
  while (wcagContrast(current, against) < target && lab.l > 0.0 && lab.l < 1.0) {
    lab = lab.copy(l = (lab.l + step).coerceIn(0.0, 1.0))
    current = fromOklab(lab)
  }
  return current
}

val KiokuDisplayFont = FontFamily(
  Font(R.font.bricolage_grotesque_medium, FontWeight.Medium),
  Font(R.font.bricolage_grotesque_semibold, FontWeight.SemiBold),
  Font(R.font.bricolage_grotesque_bold, FontWeight.Bold),
  Font(R.font.bricolage_grotesque_extrabold, FontWeight.ExtraBold),
)

val KiokuBodyFont = FontFamily(
  Font(R.font.mona_sans_regular, FontWeight.Normal),
  Font(R.font.mona_sans_medium, FontWeight.Medium),
  Font(R.font.mona_sans_semibold, FontWeight.SemiBold),
  Font(R.font.mona_sans_bold, FontWeight.Bold),
)

/** Kioku's typography: Bricolage Grotesque Condensed headings, Mona Sans UI/body. */
val KiokuTypography: Typography = Typography().run {
  fun TextStyle.display(weight: FontWeight = FontWeight.Bold, tracking: Float = -0.5f) =
    copy(fontFamily = KiokuDisplayFont, fontWeight = weight, letterSpacing = tracking.sp)

  fun TextStyle.body(weight: FontWeight = fontWeight ?: FontWeight.Normal) =
    copy(fontFamily = KiokuBodyFont, fontWeight = weight)

  copy(
    displayLarge = displayLarge.display(FontWeight.ExtraBold, -1.2f),
    displayMedium = displayMedium.display(FontWeight.Bold, -0.8f),
    displaySmall = displaySmall.display(FontWeight.Bold, -0.6f),
    headlineLarge = headlineLarge.display(FontWeight.Bold, -0.5f),
    headlineMedium = headlineMedium.display(FontWeight.Bold, -0.4f),
    headlineSmall = headlineSmall.display(FontWeight.SemiBold, -0.3f),
    titleLarge = titleLarge.display(FontWeight.Bold, -0.3f),
    titleMedium = titleMedium.body(FontWeight.SemiBold),
    titleSmall = titleSmall.body(FontWeight.SemiBold),
    bodyLarge = bodyLarge.body(FontWeight.Normal),
    bodyMedium = bodyMedium.body(FontWeight.Normal),
    bodySmall = bodySmall.body(FontWeight.Normal),
    labelLarge = labelLarge.body(FontWeight.SemiBold),
    labelMedium = labelMedium.body(FontWeight.Medium),
    labelSmall = labelSmall.body(FontWeight.SemiBold),
  )
}

/** Kioku's Tiled Workspace corners: crisp 0 dp by default, or 8 dp when rounded corners are enabled. */
fun kiokuShapes(rounded: Boolean): Shapes {
  val r = if (rounded) 8.dp else 0.dp
  val shape = RoundedCornerShape(r)
  return Shapes(small = shape, medium = shape, large = shape, extraLarge = shape)
}
