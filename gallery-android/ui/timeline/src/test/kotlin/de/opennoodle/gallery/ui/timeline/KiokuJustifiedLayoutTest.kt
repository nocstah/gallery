package de.opennoodle.gallery.ui.timeline

import de.opennoodle.gallery.core.api.IndexSnapshot
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs

class KiokuJustifiedLayoutTest {
  private fun sampleShapes(n: Int): ShortArray {
    // Realistic mix of 4:3 landscape, 3:4 portrait, 16:9 wide, 1:1 square, and 0 (unknown).
    val ratios = arrayOf(
      4000L to 3000L,
      3000L to 4000L,
      1920L to 1080L,
      1080L to 1920L,
      1000L to 1000L,
      0L to 0L,
    )
    return ShortArray(n) { i ->
      val (w, h) = ratios[i % ratios.size]
      IndexSnapshot.Shape.encode(w, h)
    }
  }

  @Test
  fun `justified rows cover every photo edge-to-edge with consistent row heights and exact hit testing`() {
    val n = 60
    val width = 1080
    val gap = 6f
    val shapes = sampleShapes(n)
    val layout = GridLayout(
      size = n,
      width = width,
      cols = 3,
      gap = gap,
      period = Period.Month,
      arrangement = Arrangement.Flow,
      header = 0f,
      topPad = 100f,
      bottomPad = 80f,
      rtl = false,
      periods = intArrayOf(0),
      shapes = shapes,
      justified = true,
    )

    assertTrue(layout.isJustified)
    assertEquals(0, layout.lead)
    assertTrue(layout.rows(0) in 10..40)

    var seen = 0
    for (r in 0 until layout.rows(0)) {
      val first = layout.rowFirst(r)
      val end = layout.rowEnd(r)
      assertEquals(seen, first)
      assertTrue(end > first)
      val rowY = layout.rowTop(0, r)
      val rowH = layout.rowHeight(0, r)
      assertTrue("positive row height", rowH > 0f)
      var prevRight = -gap
      for (pos in first until end) {
        assertEquals(r, layout.rowOf(pos))
        assertEquals(rowY, layout.top(pos), 0.01)
        assertEquals(rowH, layout.cellHeight(pos), 0.01f)
        val x = layout.left(pos)
        val w = layout.cellWidth(pos)
        assertEquals("gap continuity", prevRight + gap, x, 0.5f)
        assertEquals("hit test center", pos, layout.at(x + w / 2f, rowY + rowH / 2.0, exact = true))
        prevRight = x + w
      }
      // Every full non-trailing row aligns flush to the right edge.
      if (r < layout.rows(0) - 1) {
        assertTrue("row $r right edge $prevRight vs $width", abs(prevRight - width) <= 1.5f)
      }
      seen = end
    }
    assertEquals(n, seen)
    // Points above topPad return -1 for exact hit test.
    assertEquals(-1, layout.at(500f, 10.0, exact = true))
  }

  @Test
  fun `justified layout mirrors cleanly in RTL`() {
    val shapes = sampleShapes(18)
    val width = 900
    val ltr = GridLayout(18, width, 3, 4f, Period.Month, Arrangement.Flow, 0f, 0f, 0f, rtl = false, intArrayOf(0), shapes = shapes, justified = true)
    val rtl = GridLayout(18, width, 3, 4f, Period.Month, Arrangement.Flow, 0f, 0f, 0f, rtl = true, intArrayOf(0), shapes = shapes, justified = true)

    assertEquals(ltr.rows(0), rtl.rows(0))
    for (i in 0 until 18) {
      assertEquals(ltr.cellWidth(i), rtl.cellWidth(i), 0.01f)
      assertEquals(width - ltr.left(i) - ltr.cellWidth(i), rtl.left(i), 0.5f)
      assertEquals(i, rtl.at(rtl.left(i) + rtl.cellWidth(i) / 2f, rtl.top(i) + rtl.cellHeight(i) / 2.0, exact = true))
    }
  }

  @Test
  fun `large justified library builds fast without O(N^2) blowup`() {
    val n = 10_000
    val shapes = sampleShapes(n)
    val startNs = System.nanoTime()
    val layout = GridLayout(n, 1080, 5, 4f, Period.Month, Arrangement.Flow, 0f, 0f, 0f, rtl = false, intArrayOf(0), shapes = shapes, justified = true)
    val elapsedMs = (System.nanoTime() - startNs) / 1_000_000L
    assertTrue("expected < 500ms, took ${elapsedMs}ms", elapsedMs < 500)
    assertTrue(layout.rows(0) > 1000)
    assertEquals(n - 1, layout.rowEnd(layout.rows(0) - 1) - 1)
  }

  @Test
  fun `GridModel activates justified layout on Flow levels 1 and 2 only when enabled`() {
    val n = 40
    val snapshot = IndexSnapshot(
      version = 1L,
      size = n,
      keysHigh = null,
      keysLow = LongArray(n) { it.toLong() + 1L },
      days = IntArray(n) { 20_000 - it / 5 },
      colors = IntArray(n),
      flags = IntArray(n),
      sectionStarts = intArrayOf(0, 5, 10, 15, 20, 25, 30, 35),
      shapes = sampleShapes(n),
    )
    val model = GridModel()
    model.resize(GridMetrics(1080, 2200, 3f))
    model.show(snapshot)

    model.restyle(GridStyle(dayHeadings = false, justified = true))
    assertTrue("level 0 stays 1-col shaped", model.layout(0).isShaped)
    assertTrue("level 1 is justified", model.layout(1).isJustified)
    assertTrue("level 2 is justified", model.layout(2).isJustified)
    assertTrue("level 3+ stays paged square", !model.layout(3).isJustified)

    model.restyle(GridStyle(dayHeadings = true, justified = true))
    assertTrue("dayHeadings disables justified", !model.layout(2).isJustified)
  }

  @Test
  fun `H21 custom tileGapDp never overrides Levels TOUCHING gap on levels 4 to 6`() {
    val n = 200
    val snapshot = IndexSnapshot(
      version = 1L,
      size = n,
      keysHigh = null,
      keysLow = LongArray(n) { it.toLong() + 1L },
      days = IntArray(n) { 20_000 - it / 5 },
      colors = IntArray(n),
      flags = IntArray(n),
      sectionStarts = (0 until n step 5).toList().toIntArray(),
      shapes = sampleShapes(n),
    )
    // Test both a narrow 360 dp phone and a 260 dp split-screen pane with maximum 8 dp Kioku tile gap.
    for (metrics in listOf(GridMetrics(720, 1600, 2f), GridMetrics(520, 1600, 2f))) {
      val model = GridModel()
      model.resize(metrics)
      model.show(snapshot)
      model.restyle(GridStyle(dayHeadings = false, justified = false, gapDp = 8f))
      for (level in 0 until Levels.TOUCHING) {
        val layout = model.layout(level)
        assertEquals("level $level uses custom gap", 8f * metrics.dp, layout.gap, 0.01f)
        assertTrue("level $level positive cell width", layout.cell > 0f)
      }
      for (level in Levels.TOUCHING..Levels.last) {
        val layout = model.layout(level)
        assertEquals("touching level $level always has 0 gap", 0f, layout.gap, 0f)
        assertTrue("touching level $level positive cell width on width=${metrics.width}", layout.cell > 0f)
      }
    }
  }

  @Test
  fun `H23 pinch-zoom from justified level starts without horizontal jump and settles without sideways snap-back`() {
    val n = 400
    val snapshot = IndexSnapshot(
      version = 1L,
      size = n,
      keysHigh = null,
      keysLow = LongArray(n) { it.toLong() + 1L },
      days = IntArray(n) { 20_000 - it / 5 },
      colors = IntArray(n),
      flags = IntArray(n),
      sectionStarts = (0 until n step 5).toList().toIntArray(),
      shapes = sampleShapes(n),
    )
    for (startLevel in listOf(1, 2)) {
      for (across in listOf(0.15f, 0.5f, 0.85f)) {
        val model = GridModel()
        model.resize(PHONE)
        model.show(snapshot)
        model.restyle(GridStyle(dayHeadings = false, justified = true))
        model.snapTo(startLevel)
        model.jumpTo(150)
        model.frame(1f / 60f)

        val x = PHONE.width * across
        val y = PHONE.height * 0.5f
        val layoutBefore = model.layout()
        assertTrue(layoutBefore.isJustified)
        val anchor = layoutBefore.at(x, model.scroll + y, false)
        val beforeLeft = layoutBefore.left(anchor)

        // Start pinching in place: no sudden horizontal jump on first track frame.
        model.pinchBegin(x, y, 600f)
        model.pinchTrack(x, y, 600f, 16L)
        model.frame(1f / 60f)
        val main = (0 until model.drawnCount).map { model.drawn[it] }.first { it.level == startLevel && it.isMain }
        val drawnLeft = main.originX + main.layout.left(anchor) * main.scale
        assertEquals("level $startLevel across $across no jump on pinch start", beforeLeft, drawnLeft, 0.5f)

        // Drift sideways while staying on the same justified level, then release: aside() must return 0 so spring returns to x=0 cleanly without snap-back.
        var t = 16L
        for (k in 1..10) {
          t += 16L
          model.pinchTrack(x + k * 25f, y, 600f, t)
          model.frame(1f / 60f)
        }
        model.pinchEnd(t, cancelled = false)
        var lastOriginX = 0f
        var settled = false
        repeat(240) {
          val wasZooming = model.isZooming
          val more = model.frame(1f / 60f)
          if (wasZooming && model.isZooming) {
            val g = (0 until model.drawnCount).map { model.drawn[it] }.firstOrNull { it.isMain }
            if (g != null) lastOriginX = g.originX
          }
          if (!more) {
            settled = true
            return@repeat
          }
        }
        assertTrue("settled cleanly", settled)
        assertEquals(startLevel, model.settled)
        assertEquals("no snap-back after spring ends", 0f, lastOriginX, 2.5f)
      }
    }
  }

  @Test
  fun `justified layout columnOf and maxCols report per-row indices accurately`() {
    val shapes = sampleShapes(60)
    val layout = GridLayout(60, 1080, 3, 4f, Period.Month, Arrangement.Flow, 0f, 0f, 0f, rtl = false, intArrayOf(0), shapes = shapes, justified = true)
    var maxObserved = 0
    for (r in 0 until layout.rows(0)) {
      val first = layout.rowFirst(r)
      val end = layout.rowEnd(r)
      maxObserved = maxOf(maxObserved, end - first)
      for (pos in first until end) {
        assertEquals(pos - first, layout.columnOf(pos))
        assertTrue(layout.columnOf(pos) < layout.maxCols)
      }
    }
    assertEquals(maxObserved, layout.maxCols)
  }
}
