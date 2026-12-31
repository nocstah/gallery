package de.opennoodle.gallery.ui.timeline

import de.opennoodle.gallery.core.api.IndexSnapshot
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Port of Kioku desktop/Flutter continuous justified photo row cutting:
 *   `web/src/lib/managers/timeline-manager/internal/row-cuts.ts`
 *   `mobile/lib/gallery/timeline/kioku_row_cuts.dart`
 *
 * Photos flow edge-to-edge in variable-count rows where every row shares one whole-pixel height
 * chosen by dynamic programming to stay nearest the target row height while preserving natural
 * aspect ratios. Uses flat primitive arrays so drawing and scrolling allocate zero objects.
 */
internal object KiokuRowCuts {
  const val MIN_SCALE = 0.72
  const val MAX_SCALE = 1.6
  const val SHORT_ROW_COST = 100.0
  const val MAX_STRETCH = 1.35
  const val MIN_ASPECT = 0.35
  const val MAX_ASPECT = 3.2
  private const val CHUNK_SIZE = 256

  /** Display width / height from [IndexSnapshot.shapes] (which stores height / width * 4096). */
  fun aspectRatio(shape: Short): Double {
    if (shape <= 0) return 1.0
    val ratio = IndexSnapshot.Shape.UNIT.toDouble() / shape.toDouble()
    return ratio.coerceIn(MIN_ASPECT, MAX_ASPECT)
  }

  /** Target row height in pixels calibrated to viewport width and column density. */
  fun targetRowHeight(width: Int, cols: Int, gap: Float): Double {
    if (width <= 0 || cols <= 0) return 100.0
    val usable = max(1.0, width.toDouble() - gap.toDouble() * (cols - 1))
    return (usable / (cols * 1.05)).coerceIn(48.0, width.toDouble())
  }

  fun build(
    size: Int,
    width: Int,
    cols: Int,
    gap: Float,
    topPad: Double,
    rtl: Boolean,
    shapes: ShortArray,
  ): JustifiedTable {
    val targetHeight = targetRowHeight(width, cols, gap)
    val availableWidth = max(1.0, width.toDouble())
    val gapD = gap.toDouble()

    val tileLeft = FloatArray(size)
    val tileWidth = FloatArray(size)
    val tileRow = IntArray(size)

    var cap = max(16, size / max(1, cols) + 16)
    var rowFirst = IntArray(cap + 1)
    var rowTops = DoubleArray(cap)
    var rowHeights = FloatArray(cap)
    var rowCount = 0
    var maxRowColumns = 1
    var y = topPad

    val prefix = DoubleArray(CHUNK_SIZE + 1)
    val best = DoubleArray(CHUNK_SIZE + 1)
    val cut = IntArray(CHUNK_SIZE + 1)
    val startsBuf = IntArray(CHUNK_SIZE)
    val endsBuf = IntArray(CHUNK_SIZE)

    var chunkStart = 0
    while (chunkStart < size) {
      val chunkLen = min(CHUNK_SIZE, size - chunkStart)
      prefix[0] = 0.0
      for (i in 0 until chunkLen) {
        prefix[i + 1] = prefix[i] + aspectRatio(shapes[chunkStart + i])
      }

      best[0] = 0.0
      for (i in 1..chunkLen) best[i] = Double.POSITIVE_INFINITY

      for (end in 1..chunkLen) {
        for (start in end - 1 downTo 0) {
          val tiles = end - start
          val fixed = (tiles - 1) * gapD
          val remaining = availableWidth - fixed
          if (tiles > 1 && remaining <= 0.0) break
          val ratioSum = prefix[end] - prefix[start]
          val scale = max(0.01, remaining) / ratioSum / targetHeight
          if (tiles > 1 && scale < MIN_SCALE) break

          val prevCost = best[start]
          if (!prevCost.isFinite()) continue
          val logScale = ln(scale)
          val cost = prevCost + (logScale * logScale) + if (scale > MAX_SCALE) SHORT_ROW_COST else 0.0
          if (cost < best[end]) {
            best[end] = cost
            cut[end] = start
          }
        }
      }

      var rangeCount = 0
      var cursor = chunkLen
      while (cursor > 0) {
        startsBuf[rangeCount] = cut[cursor]
        endsBuf[rangeCount] = cursor
        rangeCount++
        cursor = cut[cursor]
      }

      if (rowCount + rangeCount + 1 > cap) {
        cap = max(cap * 2, rowCount + rangeCount + 16)
        rowFirst = rowFirst.copyOf(cap + 1)
        rowTops = rowTops.copyOf(cap)
        rowHeights = rowHeights.copyOf(cap)
      }

      for (idx in rangeCount - 1 downTo 0) {
        val start = startsBuf[idx]
        val end = endsBuf[idx]
        val tiles = end - start
        val fixed = (tiles - 1) * gapD
        val ratioSum = prefix[end] - prefix[start]
        val fill = max(1.0, availableWidth - fixed) / ratioSum
        val rowH = max(1.0, min(fill, targetHeight * MAX_SCALE).roundToInt().toDouble())
        val reach = fill / rowH
        val fillsEdge = reach <= MAX_STRETCH
        val stretch = if (fillsEdge) reach else 1.0

        val rowIndex = rowCount++
        if (tiles > maxRowColumns) maxRowColumns = tiles
        rowFirst[rowIndex] = chunkStart + start
        rowTops[rowIndex] = y
        rowHeights[rowIndex] = rowH.toFloat()

        var at = 0.0
        for (i in 0 until tiles) {
          val pos = chunkStart + start + i
          val r = prefix[start + i + 1] - prefix[start + i]
          val rawW = r * rowH * stretch
          val w = if (fillsEdge && i == tiles - 1) {
            max(1.0, availableWidth - at)
          } else {
            val leftPx = at.roundToInt().toDouble()
            val rightPx = (at + rawW).roundToInt().toDouble()
            max(1.0, rightPx - leftPx)
          }
          val visualLeft = if (rtl) (availableWidth - at - w).toFloat() else at.toFloat()
          tileLeft[pos] = visualLeft
          tileWidth[pos] = w.toFloat()
          tileRow[pos] = rowIndex
          at += w + gapD
        }
        y += rowH + gapD
      }

      chunkStart += chunkLen
    }

    rowFirst[rowCount] = size
    return JustifiedTable(
      size = size,
      rowCount = rowCount,
      rowFirst = rowFirst.copyOf(rowCount + 1),
      rowTops = rowTops.copyOf(rowCount),
      rowHeights = rowHeights.copyOf(rowCount),
      tileLeft = tileLeft,
      tileWidth = tileWidth,
      tileRow = tileRow,
      totalHeight = y - topPad,
      maxRowColumns = maxRowColumns,
    )
  }
}

/** Flat primitive geometry for a justified Flow grid. */
internal class JustifiedTable(
  val size: Int,
  val rowCount: Int,
  val rowFirst: IntArray,
  val rowTops: DoubleArray,
  val rowHeights: FloatArray,
  val tileLeft: FloatArray,
  val tileWidth: FloatArray,
  val tileRow: IntArray,
  val totalHeight: Double,
  val maxRowColumns: Int,
) {
  fun rowTop(row: Int, first: Double, pitch: Float): Double = when {
    rowCount == 0 || row < 0 -> first + row * pitch.toDouble()
    row < rowCount -> rowTops[row]
    else -> rowTops[rowCount - 1] + rowHeights[rowCount - 1] + (row - rowCount + 1) * pitch.toDouble()
  }

  fun rowHeight(row: Int, fallback: Float): Float =
    if (row in 0 until rowCount) rowHeights[row] else fallback

  fun rowAt(y: Double, first: Double, pitch: Float): Int {
    if (rowCount == 0 || y < rowTops[0]) return kotlin.math.floor((y - first) / pitch).toInt().coerceAtMost(-1)
    var lo = 0
    var hi = rowCount - 1
    while (lo < hi) {
      val mid = (lo + hi + 1) ushr 1
      if (rowTops[mid] <= y) lo = mid else hi = mid - 1
    }
    return lo
  }

  fun at(x: Float, y: Double, exact: Boolean): Int {
    if (size == 0 || rowCount == 0) return -1
    if (y < rowTops[0]) return if (exact) -1 else 0
    var lo = 0
    var hi = rowCount - 1
    while (lo < hi) {
      val mid = (lo + hi + 1) ushr 1
      if (rowTops[mid] <= y) lo = mid else hi = mid - 1
    }
    val row = lo
    if (exact && y >= rowTops[row] + rowHeights[row]) return -1
    val start = rowFirst[row]
    val end = rowFirst[row + 1]
    var nearest = start
    var bestDist = Float.POSITIVE_INFINITY
    for (pos in start until end) {
      val left = tileLeft[pos]
      val right = left + tileWidth[pos]
      if (x >= left && x < right) return pos
      val dist = if (x < left) left - x else x - right
      if (dist < bestDist) {
        bestDist = dist
        nearest = pos
      }
    }
    return if (exact) -1 else nearest
  }
}
