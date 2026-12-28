package de.opennoodle.gallery.ui.design.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import de.opennoodle.gallery.ui.design.components.KiokuThemePicker
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class KiokuThemeComposeTest {
  @get:Rule val compose = createComposeRule()

  @Test
  fun `M12 switching between Material and Kioku themes preserves composition tree and remember state`() {
    var settings by mutableStateOf(ThemeSettings(kiokuThemeId = null))
    val seenTokens = mutableListOf<Any>()
    var activeKioku: KiokuVisualTokens? = null
    var activeSurface = 0

    compose.setContent {
      GalleryTheme(settings) {
        val marker = remember { Any() }
        seenTokens += marker
        activeKioku = LocalKiokuTokens.current
        activeSurface = MaterialTheme.colorScheme.surface.hashCode()
      }
    }

    compose.waitForIdle()
    val initialMarker = seenTokens.first()
    assertNull(activeKioku)

    // Switch Material -> Kioku Tokyo Night
    settings = settings.copy(kiokuThemeId = "tokyo-night", mode = ThemeMode.Dark)
    compose.waitForIdle()
    assertEquals("tokyo-night", activeKioku?.themeId)
    assertSame("switching Material -> Kioku must not recreate composition tree", initialMarker, seenTokens.last())

    // Switch Kioku Tokyo Night -> Kioku Catppuccin Latte
    settings = settings.copy(kiokuThemeId = "catppuccin-latte", mode = ThemeMode.Light)
    compose.waitForIdle()
    assertEquals("catppuccin-latte", activeKioku?.themeId)
    assertSame("switching Kioku -> Kioku must preserve composition tree", initialMarker, seenTokens.last())

    // Switch Kioku -> Material
    settings = settings.copy(kiokuThemeId = null)
    compose.waitForIdle()
    assertNull(activeKioku)
    assertSame("switching Kioku -> Material must not recreate composition tree", initialMarker, seenTokens.last())
    assertNotNull(activeSurface)
  }

  @Test
  fun `KiokuThemePicker expands, filters, and selects themes cleanly with stable keys`() {
    var selected by mutableStateOf<String?>(null)
    compose.setContent {
      GalleryTheme(ThemeSettings(kiokuThemeId = selected)) {
        KiokuThemePicker(
          selectedThemeId = selected,
          onSelectTheme = { selected = it.id },
          onClearKiokuTheme = { selected = null },
        )
      }
    }

    compose.onNodeWithTag("kioku-theme-browse").performClick()
    compose.onNodeWithTag("kioku-theme-search").performTextInput("nord")
    compose.onNodeWithTag("kioku-theme:nord").performClick()
    assertEquals("nord", selected)

    compose.onNodeWithTag("kioku-theme-off").performClick()
    assertNull(selected)
  }
}
