package de.opennoodle.gallery.ui.timeline

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.os.Looper
import android.view.KeyEvent
import android.view.View
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.FrameLayout
import androidx.test.ext.junit.runners.AndroidJUnit4
import de.opennoodle.gallery.core.api.IndexSnapshot
import de.opennoodle.gallery.core.api.TileFlags
import de.opennoodle.gallery.core.api.pinnedCount
import de.opennoodle.gallery.core.image.TileTier
import de.opennoodle.gallery.ui.timeline.overview.CardPlaces
import de.opennoodle.gallery.ui.timeline.overview.CardScroll
import de.opennoodle.gallery.ui.timeline.overview.CardSizes
import de.opennoodle.gallery.ui.timeline.overview.CardsView
import de.opennoodle.gallery.ui.timeline.overview.FakeCovers
import de.opennoodle.gallery.ui.timeline.overview.OverviewIndex
import de.opennoodle.gallery.ui.timeline.overview.PlainOverviewWords
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowChoreographer
import java.time.LocalDate
import java.util.concurrent.TimeUnit

/** Regression coverage for Kioku Android timeline hardening: H20 (pinned order), H23 (justified tiers/warming), and M15 (D-pad & selection shrink). */
@RunWith(AndroidJUnit4::class)
@Config(qualifiers = "w411dp-h900dp-420dpi")
class KiokuHardeningTimelineTest {
  private lateinit var activity: Activity
  private lateinit var frame: FrameLayout
  private lateinit var view: TimelineView
  private lateinit var canvas: Canvas
  private val fake = FakePictures(now = { time })
  private var time = 10_000L
  private val selection = RowSelection()

  @Before
  fun setUp() {
    activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    frame = FrameLayout(activity)
    view = TimelineView(activity).also { made ->
      made.clock = { time }
      made.pictures = fake.pictures
      made.words = PlainGridWords
      made.selection = selection
      made.setRoom(80f, 60f, 220f, 315f)
      frame.addView(made, FrameLayout.LayoutParams(WIDTH, HEIGHT))
    }
    activity.setContentView(frame)
    shadowOf(Looper.getMainLooper()).idle()
    ShadowChoreographer.setPaused(true)
    ShadowChoreographer.setFrameDelay(java.time.Duration.ofMillis(16))
    canvas = Canvas(Bitmap.createBitmap(WIDTH, HEIGHT, Bitmap.Config.ARGB_8888))
    frame.measure(View.MeasureSpec.makeMeasureSpec(WIDTH, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(HEIGHT, View.MeasureSpec.EXACTLY))
    view.measure(View.MeasureSpec.makeMeasureSpec(WIDTH, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(HEIGHT, View.MeasureSpec.EXACTLY))
    view.layout(0, 0, WIDTH, HEIGHT)
  }

  private fun frames(count: Int = 1) = repeat(count) {
    time += 16
    view.computeScroll()
    view.draw(canvas)
    shadowOf(Looper.getMainLooper()).idleFor(16, TimeUnit.MILLISECONDS)
  }

  private fun day(text: String) = LocalDate.parse(text).toEpochDay().toInt()

  /**
   * Album snapshot with 3 leading out-of-order pinned photos (indices 0..2: 2021-07-04, 2023-05-01, 2025-03-10),
   * followed by chronological NewestFirst photos starting at index 3 (including same day 2025-03-10, 2025-02, 2024-12, 2023-05, 2021-07).
   */
  private fun pinnedAlbumSnapshot(perChronoMonth: Int = 10): IndexSnapshot {
    val days = ArrayList<Int>()
    val flags = ArrayList<Int>()
    // Leading pinned items 0..2 with dates that collide with later chronological months AND with index 3.
    for (d in listOf("2021-07-04", "2023-05-01", "2025-03-10")) {
      days += day(d)
      flags += TileFlags.ON_SERVER or TileFlags.PINNED
    }
    val months = listOf("2025-03-10", "2025-02-14", "2024-12-20", "2023-05-01", "2021-07-04")
    for (m in months) {
      repeat(perChronoMonth) {
        days += day(m)
        flags += TileFlags.ON_SERVER
      }
    }
    return snapshotOf(LongArray(days.size) { it + 1L }, flags.toIntArray()) { days[it] }
  }

  private fun children(): List<Int> = ArrayList<Int>().also(view.nodes::visible)
  private fun node(id: Int): AccessibilityNodeInfo = view.accessibilityNodeProvider.createAccessibilityNodeInfo(id)!!

  @Test
  fun `H20 pinned prefix preserves monotonic periodStarts, chips, GridNodes virtual IDs, and ScrubTrack years`() {
    val list = pinnedAlbumSnapshot(perChronoMonth = 10)
    assertEquals(3, list.pinnedCount())

    // periodStarts groups [0, 3) into one leading pinned run and starts chronological periods cleanly at 3 (even though days[2] == days[3]).
    assertArrayEquals(intArrayOf(0, 3, 13, 23, 33, 43), periodStarts(list, Period.Day))
    assertArrayEquals(intArrayOf(0, 3, 13, 23, 33, 43), periodStarts(list, Period.Month))
    assertArrayEquals(intArrayOf(0, 3, 23, 33, 43), periodStarts(list, Period.Year))

    // Level 3 Flow (7 cols): indices 0..2 are pinned on row 0, and index 3 (first real month 2025-03) ALSO lies on row 0.
    // chips() must skip pinned mark 0 and NOT drop the first real month chip 2025-03!
    view.snapTo(3)
    view.submit(list)
    frames(4)
    val chips = view.painter.chips(view.model.layout(), list)
    assertTrue("first real month chip is present", chips.isNotEmpty())
    val firstChipPos = view.model.layout().marks[chips.first().mark]
    assertEquals("first chip starts at chronological index 3 (2025-03)", 3, firstChipPos)
    assertEquals(LocalDate.of(2025, 3, 10), LocalDate.ofEpochDay(list.days[firstChipPos].toLong()))
    val chipPeriods = chips.map { periodOf(list.days[view.model.layout().marks[it.mark]], Period.Month) }
    assertEquals("chip months are unique and strictly descending", chipPeriods.distinct().sortedDescending(), chipPeriods)

    // ScrubTrack.years() must never emit duplicate years (2021/2023) from the leading pinned prefix.
    val track = ScrubTrack(view.model.layout(), list, view.model.maxScroll())
    val scrubYears = track.years().map { it.first }
    assertEquals(listOf(2025, 2024, 2023, 2021), scrubYears)

    // GridNodes must emit strictly unique virtual view IDs across Headings, Flow (levels 3 & 4), and Gaps (level 6).
    for ((headings, level) in listOf(true to 2, false to 3, false to 4, true to 6)) {
      view.setStyle(GridStyle(dayHeadings = headings))
      view.snapTo(level)
      frames(2)
      val visible = children()
      assertEquals("no duplicate TalkBack virtual IDs (headings=$headings level=$level): $visible", visible.distinct(), visible)
      // Verify every virtual node populates cleanly without throwing.
      visible.forEach { node(it) }
    }

    // With dayHeadings on, section 0 is a single Pinned heading separate from the 2025-03-10 chronological heading.
    view.setStyle(GridStyle(dayHeadings = true))
    view.snapTo(2)
    frames(2)
    val headingNodes = children().map { it to node(it) }.filter { it.second.isHeading }
    assertTrue(headingNodes.size >= 2)
    assertTrue("first heading is Pinned", headingNodes[0].second.contentDescription.toString().startsWith("Pinned, 3 photos"))
    assertNotEquals("pinned heading has distinct virtual ID", headingNodes[0].first, headingNodes[1].first)
  }

  @Test
  fun `H20 OverviewIndex, CardPlaces, CardScroll, and CardsView produce unique chronological cards with leading pinned items`() {
    val list = pinnedAlbumSnapshot(perChronoMonth = 6)
    val index = OverviewIndex.of(list)

    // Pinned prefix 0..2 is excluded from chronological spans; every month/year is unique and strictly ordered.
    assertEquals(listOf(2025, 2024, 2023, 2021), index.years.map { it.year })
    assertEquals(5, index.months.size)
    assertEquals(index.months.map { it.month }.distinct().sortedDescending(), index.months.map { it.month })
    assertEquals(3, index.months.first().start)
    assertEquals(-1, index.monthAt(0))
    assertEquals(-1, index.monthAt(2))
    assertEquals(0, index.monthAt(3))
    assertEquals(0, index.yearAt(3))
    // days(month) must never throw out-of-bounds for any month.
    for (m in index.months.indices) {
      val md = index.days(m)
      assertEquals(index.months[m].count, md.counts.sum())
    }

    val sizes = CardSizes(2.625f, 1f)
    val width = WIDTH - 2 * sizes.side
    val monthPlaces = CardPlaces.months(index, sizes, width, 1, 300f)
    val yearPlaces = CardPlaces.years(index, sizes, width, 1, 300f)
    assertEquals("unique month/heading card keys", monthPlaces.cards.map { it.key }.distinct().size, monthPlaces.cards.size)
    assertEquals("unique year card keys", yearPlaces.cards.map { it.key }.distinct().size, yearPlaces.cards.size)
    assertEquals(-1, monthPlaces.indexOfPhoto(0))
    assertTrue(monthPlaces.indexOfPhoto(3) >= 0)

    // CardScroll handles switching from pinned position 0 and deleting the active card cleanly.
    val scroll = CardScroll { idx, cols -> CardPlaces.months(idx, sizes, width, cols, 300f) }
    scroll.show(index, 1, 2, HEIGHT.toFloat(), 300f, 200f, position = 0)
    assertEquals(0f, scroll.y, 0f)
    assertEquals(2025 * 12 + 2, scroll.first()!!.key)

    // CardsView renders, produces unique TalkBack IDs, and deduplicated scrub years.
    val cardsView = CardsView(activity, yearly = false).also { cv ->
      cv.clock = { time }
      cv.covers = FakeCovers(now = { time }).tiles
      cv.words = PlainOverviewWords
      cv.setRoom(80f, 60f, 300f, 200f)
      cv.submit(index)
    }
    cardsView.measure(View.MeasureSpec.makeMeasureSpec(WIDTH, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(HEIGHT, View.MeasureSpec.EXACTLY))
    cardsView.layout(0, 0, WIDTH, HEIGHT)
    cardsView.draw(canvas)
    val visibleCardIds = cardsView.nodes.visible()
    assertEquals("no duplicate CardNodes virtual IDs", visibleCardIds.distinct(), visibleCardIds)
    assertEquals(listOf("2025", "2024", "2023", "2021"), cardsView.scrubbed.years().map { it.text })

    // All-pinned snapshot degrades safely with empty chronological overview and zero crashes.
    val allPinned = snapshotOf(longArrayOf(1, 2, 3), IntArray(3) { TileFlags.ON_SERVER or TileFlags.PINNED }) { day("2024-05-01") - it }
    val emptyOverview = OverviewIndex.of(allPinned)
    assertEquals(0, emptyOverview.months.size)
    assertEquals(0, emptyOverview.years.size)
    assertEquals(-1, emptyOverview.monthAt(0))
    assertEquals(-1, emptyOverview.yearAt(0))
  }

  @Test
  fun `H23 justified grid requests consistent Medium tier on wholes without double-decode, reaches isComplete, and warms wholes`() {
    val list = photos(120).shaped()
    view.setStyle(GridStyle(dayHeadings = false, justified = true))
    view.snapTo(2)
    view.submit(list)
    frames(15)

    assertTrue("level 2 is justified", view.model.layout().isJustified)
    assertTrue("justified grid reaches isComplete", view.isComplete)
    val expectedSide = tierOf(view.model.layout().cell).side
    assertEquals(TileTier.Medium.side, expectedSide)
    assertTrue("wholes were requested", fake.wholeSides.isNotEmpty())
    assertTrue("no Large double-decode on justified level 2: ${fake.wholeSides.map { it.second }.distinct()}", fake.wholeSides.none { it.second == TileTier.Large.side })
    assertTrue("requested Medium whole tiles", fake.wholeSides.all { it.second == expectedSide })

    // Warming justified level 1 during zoom from level 3 must request wholes, not square tiles.
    fake.requested.clear()
    fake.wholes.clear()
    fake.wholeSides.clear()
    view.snapTo(3)
    frames(3)
    view.zoomTo(2)
    frames(3)
    assertTrue("zooming into justified level 2 warms wholes", fake.wholes.isNotEmpty())
  }

  @Test
  fun `M15 D-pad up and down traverses tall and short justified rows without trapping or skipping, and selection shrink preserves wide panoramas`() {
    // Alternating tall portraits (height/width = 2.0) and wide panoramas (height/width = 0.35 -> 1280) to force varied justified row heights.
    val n = 30
    val shapes = ShortArray(n) { i ->
      when (i / 3 % 2) {
        0 -> IndexSnapshot.Shape.encode(1000, 2200) // tall portrait row
        else -> IndexSnapshot.Shape.encode(3200, 1000) // short wide panorama row
      }
    }
    val list = photos(n).shaped(shapes)
    view.setStyle(GridStyle(dayHeadings = false, justified = true))
    view.snapTo(1)
    view.submit(list)
    frames(6)

    val layout = view.model.layout()
    assertTrue("justified layout active", layout.isJustified)
    assertTrue("multiple justified rows", layout.rows(0) >= 6)

    fun pressKey(code: Int) = view.onKeyDown(code, KeyEvent(time, time, KeyEvent.ACTION_DOWN, code, 0, 0))

    // Enter cursor at row 0, then step DOWN through every single row without trapping or skipping.
    assertTrue(pressKey(KeyEvent.KEYCODE_DPAD_RIGHT))
    assertEquals(0, layout.rowOf(view.painter.cursor))
    val visitedDown = mutableListOf(layout.rowOf(view.painter.cursor))
    for (expectedRow in 1 until layout.rows(0)) {
      assertTrue("DPAD_DOWN should advance from row ${expectedRow - 1} to $expectedRow", pressKey(KeyEvent.KEYCODE_DPAD_DOWN))
      val actualRow = layout.rowOf(view.painter.cursor)
      assertEquals("never trapped or skipped at row $expectedRow", expectedRow, actualRow)
      visitedDown += actualRow
    }
    assertEquals((0 until layout.rows(0)).toList(), visitedDown)
    assertFalse("DPAD_DOWN at last row returns false", pressKey(KeyEvent.KEYCODE_DPAD_DOWN))

    // Step UP back to row 0 without trapping or skipping.
    for (expectedRow in layout.rows(0) - 2 downTo 0) {
      assertTrue("DPAD_UP should step from row ${expectedRow + 1} to $expectedRow", pressKey(KeyEvent.KEYCODE_DPAD_UP))
      assertEquals("never trapped or skipped going up to row $expectedRow", expectedRow, layout.rowOf(view.painter.cursor))
    }
    assertFalse("DPAD_UP at row 0 returns false", pressKey(KeyEvent.KEYCODE_DPAD_UP))

    // GridNodes collectionItemInfo reports exact per-row column indices for justified tiles.
    val host = view.createAccessibilityNodeInfo()
    assertEquals(layout.maxCols, host.collectionInfo.columnCount)
    for (r in 0 until minOf(3, layout.rows(0))) {
      for (pos in layout.rowFirst(r) until layout.rowEnd(r)) {
        val x = layout.left(pos) + layout.cellWidth(pos) / 2f
        val y = (layout.top(pos) - view.model.scroll).toFloat() + layout.cellHeight(pos) / 2f
        if (y in 0f..HEIGHT.toFloat()) {
          val id = view.nodes.at(x, y)
          val item = node(id).collectionItemInfo
          assertEquals("row of pos $pos", r, item.rowIndex)
          assertEquals("column of pos $pos", pos - layout.rowFirst(r), item.columnIndex)
        }
      }
    }

    // M15 selection shrink: select a wide panorama tile and confirm it stays visibly tall (never crushed vertically).
    val panoPos = (0 until n).first { layout.cellWidth(it) > layout.cellHeight(it) * 2.2f }
    view.jumpTo(panoPos)
    selection.set(list, panoPos, panoPos + 1, true)
    frames(10)
    val bitmap = Bitmap.createBitmap(WIDTH, HEIGHT, Bitmap.Config.ARGB_8888)
    bitmap.eraseColor(Color.MAGENTA)
    view.draw(Canvas(bitmap))
    val cx = (layout.left(panoPos) + layout.cellWidth(panoPos) / 2f).toInt()
    val cy = (layout.top(panoPos) - view.model.scroll + layout.cellHeight(panoPos) / 2.0).toInt()
    assertNotEquals("selected panorama still renders interior content", Color.MAGENTA, bitmap.getPixel(cx, cy))
  }

  private companion object {
    const val WIDTH = 1080
    const val HEIGHT = 2400
  }
}
