package de.opennoodle.gallery.ui.design.theme

import androidx.compose.ui.graphics.Color
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class KiokuThemeTest {
  @Test
  fun `catalog ships all 101 Omarchy themes with unique ids`() {
    assertEquals(101, KiokuThemeCatalog.themes.size)
    assertEquals(101, KiokuThemeCatalog.themes.map { it.id }.toSet().size)
    assertEquals(KiokuNeutralTheme, KiokuThemeCatalog.byId(""))
    assertEquals(KiokuNeutralTheme, KiokuThemeCatalog.byId("does-not-exist"))
    assertEquals("Tokyo Night", KiokuThemeCatalog.byId("tokyo-night").name)
    assertEquals("Catppuccin", KiokuThemeCatalog.byId("catppuccin").name)
  }

  @Test
  fun `every Omarchy theme maintains WCAG contrast on both light and dark faces`() {
    val all = listOf(KiokuNeutralTheme) + KiokuThemeCatalog.themes
    for (spec in all) {
      val derived = deriveKiokuTheme(spec)
      for (dark in listOf(false, true)) {
        val face = derived.face(dark)
        val scheme = face.toColorScheme()
        assertEquals("${spec.id} dark=$dark", dark, face.isDark)
        assertTrue("${spec.id} dark=$dark ink/surface", wcagContrast(scheme.onSurface, scheme.surface) >= 4.5)
        assertTrue("${spec.id} dark=$dark muted/surface", wcagContrast(scheme.onSurfaceVariant, scheme.surface) >= 4.5)
        assertTrue("${spec.id} dark=$dark accent/surface", wcagContrast(scheme.secondary, scheme.surface) >= 4.5)
        assertTrue("${spec.id} dark=$dark danger/surface", wcagContrast(scheme.error, scheme.surface) >= 4.5)
        assertTrue("${spec.id} dark=$dark primary/onPrimary", wcagContrast(scheme.primary, scheme.onPrimary) >= 4.5)
        assertTrue("${spec.id} dark=$dark glassAlpha=${face.glassSurface.alpha}", face.glassSurface.alpha in 0.75f..0.95f)
        assertEquals(Color.Transparent, scheme.surfaceTint)
      }
    }
  }

  @Test
  fun `kioku shapes toggle between square and 8dp rounded`() {
    assertEquals(kiokuShapes(false).small, kiokuShapes(false).large)
    assertTrue(kiokuShapes(false) != kiokuShapes(true))
  }
}
