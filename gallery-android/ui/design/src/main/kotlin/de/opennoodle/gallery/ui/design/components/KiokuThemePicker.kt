package de.opennoodle.gallery.ui.design.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import de.opennoodle.gallery.ui.design.theme.KiokuNeutralTheme
import de.opennoodle.gallery.ui.design.theme.KiokuThemeCatalog
import de.opennoodle.gallery.ui.design.theme.KiokuThemeSpec
import de.opennoodle.gallery.ui.design.theme.KiokuTileGapChoices
import de.opennoodle.gallery.ui.motion.Haptic
import de.opennoodle.gallery.ui.motion.LocalHaptics

private val AllKiokuThemes: List<KiokuThemeSpec> = listOf(KiokuNeutralTheme) + KiokuThemeCatalog.themes

private val FeaturedThemeIds = listOf(
  "", "tokyo-night", "catppuccin", "catppuccin-latte", "gruvbox", "nord",
  "kanagawa", "rose-pine", "everforest", "ethereal", "matte-black", "osaka-jade",
)

private val FeaturedKiokuThemes: List<KiokuThemeSpec> = FeaturedThemeIds.map(KiokuThemeCatalog::byId)

private val TileGapLabels: List<Pair<Int, String>> = listOf(
  2 to "Tight (2 dp)",
  4 to "Compact (4 dp)",
  8 to "Tiled (8 dp)",
).filter { (gap, _) -> gap in KiokuTileGapChoices }

/**
 * Searchable selector for Kioku's built-in neutral palette and all 101 Omarchy desktop themes,
 * plus tile gap choice pills. Lives in `ui:design` so `feature:settings` stays free of raw theme primitives.
 */
@Composable
fun KiokuThemePicker(
  selectedThemeId: String?,
  onSelectTheme: (KiokuThemeSpec) -> Unit,
  onClearKiokuTheme: () -> Unit,
  modifier: Modifier = Modifier,
) {
  val haptics = LocalHaptics.current
  val currentOnSelect by rememberUpdatedState(onSelectTheme)
  val currentOnClear by rememberUpdatedState(onClearKiokuTheme)
  val selectSpec = remember(haptics) {
    { spec: KiokuThemeSpec ->
      haptics.play(Haptic.Tick)
      currentOnSelect(spec)
    }
  }
  val clearTheme = remember(haptics) {
    {
      haptics.play(Haptic.Tick)
      currentOnClear()
    }
  }
  var query by rememberSaveable { mutableStateOf("") }
  var expanded by rememberSaveable { mutableStateOf(false) }

  val filtered = remember(query) {
    val q = query.trim().lowercase()
    if (q.isEmpty()) AllKiokuThemes else AllKiokuThemes.filter { it.name.lowercase().contains(q) || it.id.lowercase().contains(q) }
  }
  val rows = remember(filtered) { filtered.chunked(2) }
  val activeSpec = remember(selectedThemeId) { selectedThemeId?.let(KiokuThemeCatalog::byId) }
  val quickThemes = remember(activeSpec) {
    if (activeSpec != null && FeaturedKiokuThemes.none { it.id == activeSpec.id }) {
      listOf(activeSpec) + FeaturedKiokuThemes
    } else {
      FeaturedKiokuThemes
    }
  }

  Column(modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
      Column(Modifier.weight(1f)) {
        Text("Kioku Omarchy Themes", style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium)
        Text(
          activeSpec?.let { "${it.name} (${if (it.isLight) "Light" else "Dark"})" } ?: "Off — using Material colors",
          style = MaterialTheme.typography.bodyMedium,
          color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
      }
      val shape = MaterialTheme.shapes.small
      if (selectedThemeId != null) {
        Box(
          Modifier.clip(shape)
            .border(1.dp, MaterialTheme.colorScheme.outline, shape)
            .clickable(role = Role.Button, onClick = clearTheme)
            .testTag("kioku-theme-off")
            .padding(horizontal = 10.dp, vertical = 6.dp),
        ) {
          Text("Material", style = MaterialTheme.typography.labelMedium)
        }
      }
    }

    // Horizontal quick-strip of curated/active themes + button to expand all 101
    Row(
      Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).selectableGroup(),
      horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
      for (spec in quickThemes) {
        key(spec.id) {
          KiokuThemeChip(
            spec = spec,
            selected = selectedThemeId == spec.id,
            onSelect = selectSpec,
          )
        }
      }
    }

    val toggleShape = MaterialTheme.shapes.small
    Box(
      Modifier.fillMaxWidth()
        .clip(toggleShape)
        .border(1.dp, MaterialTheme.colorScheme.outline, toggleShape)
        .clickable(role = Role.Button) {
          haptics.play(Haptic.Tick)
          expanded = !expanded
        }
        .testTag("kioku-theme-browse")
        .padding(horizontal = 12.dp, vertical = 10.dp),
      contentAlignment = Alignment.Center,
    ) {
      Text(
        if (expanded) "Hide all ${AllKiokuThemes.size} themes" else "Browse all ${AllKiokuThemes.size} Omarchy themes",
        style = MaterialTheme.typography.labelLarge,
      )
    }

    if (expanded) {
      OutlinedTextField(
        value = query,
        onValueChange = { query = it },
        modifier = Modifier.fillMaxWidth().testTag("kioku-theme-search"),
        singleLine = true,
        placeholder = { Text("Search ${AllKiokuThemes.size} themes…") },
      )
      Column(Modifier.fillMaxWidth().selectableGroup(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        for (pair in rows) {
          key(pair.first().id, pair.getOrNull(1)?.id) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
              for (spec in pair) {
                key(spec.id) {
                  KiokuThemeCard(
                    spec = spec,
                    selected = selectedThemeId == spec.id,
                    onSelect = selectSpec,
                    modifier = Modifier.weight(1f),
                  )
                }
              }
              if (pair.size == 1) Box(Modifier.weight(1f))
            }
          }
        }
      }
    }
  }
}

@Composable
private fun KiokuThemeChip(spec: KiokuThemeSpec, selected: Boolean, onSelect: (KiokuThemeSpec) -> Unit) {
  val onClick = remember(spec, onSelect) { { onSelect(spec) } }
  val shape = MaterialTheme.shapes.small
  val borderColor = if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline
  val bg = if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surface
  val fg = if (selected) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface
  Row(
    Modifier.clip(shape)
      .background(bg)
      .border(if (selected) 2.dp else 1.dp, borderColor, shape)
      .selectable(selected, role = Role.RadioButton, onClick = onClick)
      .testTag("kioku-chip:${spec.id.ifEmpty { "neutral" }}")
      .padding(horizontal = 10.dp, vertical = 7.dp),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(8.dp),
  ) {
    KiokuPaletteSwatch(spec, Modifier.size(18.dp))
    Text(spec.name, style = MaterialTheme.typography.labelMedium, color = fg, maxLines = 1, overflow = TextOverflow.Ellipsis)
  }
}

@Composable
private fun KiokuThemeCard(spec: KiokuThemeSpec, selected: Boolean, onSelect: (KiokuThemeSpec) -> Unit, modifier: Modifier = Modifier) {
  val onClick = remember(spec, onSelect) { { onSelect(spec) } }
  val shape = MaterialTheme.shapes.small
  val borderColor = if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline
  Row(
    modifier.heightIn(min = 44.dp)
      .clip(shape)
      .background(if (selected) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surface)
      .border(if (selected) 2.dp else 1.dp, borderColor, shape)
      .selectable(selected, role = Role.RadioButton, onClick = onClick)
      .testTag("kioku-theme:${spec.id.ifEmpty { "neutral" }}")
      .padding(horizontal = 10.dp, vertical = 8.dp),
    verticalAlignment = Alignment.CenterVertically,
    horizontalArrangement = Arrangement.spacedBy(8.dp),
  ) {
    KiokuPaletteSwatch(spec, Modifier.size(22.dp))
    Text(spec.name, style = MaterialTheme.typography.bodySmall, fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
    if (selected) Icon(Icons.Check, null, Modifier.size(16.dp), tint = MaterialTheme.colorScheme.primary)
  }
}

@Composable
private fun KiokuPaletteSwatch(spec: KiokuThemeSpec, modifier: Modifier = Modifier) {
  val borderColor = MaterialTheme.colorScheme.outline
  Box(modifier.border(1.dp, borderColor).semantics { contentDescription = spec.name }) {
    Canvas(Modifier.fillMaxSize()) {
      val split = size.width * 0.62f
      drawRect(spec.background, size = Size(split, size.height))
      drawRect(spec.foreground, Offset(split, 0f), Size(size.width - split, size.height * 0.5f))
      drawRect(spec.accent, Offset(split, size.height * 0.5f), Size(size.width - split, size.height * 0.5f))
    }
  }
}

/** Compact selector for Kioku photo grid spacing: Tight (2 dp), Compact (4 dp), Tiled (8 dp). */
@Composable
fun KiokuTileGapPicker(
  selectedGapDp: Int,
  onSelectGap: (Int) -> Unit,
  modifier: Modifier = Modifier,
) {
  val haptics = LocalHaptics.current
  val currentOnSelect by rememberUpdatedState(onSelectGap)
  Column(modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
    Text("Tile gap", style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium)
    Row(Modifier.fillMaxWidth().selectableGroup(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
      for ((gap, label) in TileGapLabels) {
        key(gap) {
          val selected = selectedGapDp == gap
          val shape = MaterialTheme.shapes.small
          val onClick = remember(gap, haptics) {
            {
              haptics.play(Haptic.Tick)
              currentOnSelect(gap)
            }
          }
          Box(
            Modifier.weight(1f)
              .height(38.dp)
              .clip(shape)
              .background(if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surface)
              .border(1.dp, if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline, shape)
              .selectable(selected, role = Role.RadioButton, onClick = onClick)
              .testTag("kioku-gap:$gap"),
            contentAlignment = Alignment.Center,
          ) {
            Text(
              label,
              style = MaterialTheme.typography.labelMedium,
              color = if (selected) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface,
              maxLines = 1,
            )
          }
        }
      }
    }
  }
}
