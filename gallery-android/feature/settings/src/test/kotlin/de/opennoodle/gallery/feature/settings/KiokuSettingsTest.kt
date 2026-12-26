package de.opennoodle.gallery.feature.settings

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import de.opennoodle.gallery.core.api.AppSettings
import de.opennoodle.gallery.core.api.ThemeChoice
import de.opennoodle.gallery.ui.design.strings.ProvideStrings
import de.opennoodle.gallery.ui.design.strings.rememberStringsLoader
import de.opennoodle.gallery.ui.design.theme.GalleryTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class KiokuSettingsTest {
  @get:Rule val compose = createComposeRule()

  @Test
  fun `picking an Omarchy theme activates Kioku styling and adopts its native face`() {
    var settings by mutableStateOf(AppSettings())
    compose.setContent {
      ProvideStrings(rememberStringsLoader()) {
        GalleryTheme(settings.themeSettings) {
          PreferencesScreen(settings, hasSpaces = false, onChange = { settings = it(settings) }, onBack = {})
        }
      }
    }

    compose.onNodeWithTag("kioku-theme-browse").performScrollTo()
    compose.onNodeWithTag("kioku-chip:tokyo-night").performScrollTo().performClick()
    assertEquals("tokyo-night", settings.kiokuThemeId)
    assertEquals(ThemeChoice.Dark, settings.theme)
    assertEquals("tokyo-night", settings.themeSettings.kiokuThemeId)

    compose.onNodeWithTag("kioku-rounded").performScrollTo().assertIsOff().performClick().assertIsOn()
    assertTrue(settings.kiokuRoundedCorners)
    assertTrue(settings.themeSettings.kiokuRoundedCorners)

    compose.onNodeWithTag("kioku-gap:8").performScrollTo().performClick()
    assertEquals(8, settings.kiokuTileGap)
    assertEquals(8, settings.themeSettings.kiokuTileGapDp)

    compose.onNodeWithTag("kioku-theme-browse").performScrollTo().performClick()
    compose.onNodeWithTag("kioku-theme-search").performScrollTo().performTextInput("catppuccin latte")
    compose.onNodeWithTag("kioku-theme:catppuccin-latte").performScrollTo().performClick()
    assertEquals("catppuccin-latte", settings.kiokuThemeId)
    assertEquals(ThemeChoice.Light, settings.theme)

    compose.onNodeWithTag("kioku-theme-off").performScrollTo().performClick()
    assertNull(settings.kiokuThemeId)
    assertNull(settings.themeSettings.kiokuThemeId)
  }

  @Test
  fun `justified tiling toggle updates PhotoGridSettings`() {
    var settings by mutableStateOf(AppSettings())
    compose.setContent {
      ProvideStrings(rememberStringsLoader()) {
        GalleryTheme(settings.themeSettings) {
          PhotoGridScreen(settings.photoGrid, hasSpaces = true, onChange = { settings = settings.copy(photoGrid = it(settings.photoGrid)) }, onBack = {})
        }
      }
    }

    assertFalse(settings.photoGrid.justified)
    compose.onNodeWithTag("justified-tiling").performScrollTo().assertIsOff().performClick().assertIsOn()
    assertTrue(settings.photoGrid.justified)
  }
}
