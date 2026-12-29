import {
  MAX_SCALE,
  MIN_SCALE,
  cutRows,
  fitsOneLine,
  justifiedRow,
  layoutJustifiedRows,
  type CutDay,
  type CutOptions,
  type RowPart,
} from './row-cuts';

// the Dell's grid: 963px wide, the default row height, the desktop's 10px gap
const DELL: CutOptions = { width: 963, rowHeight: 235, spacing: 10, gap: 10, share: true };

const day = (...ratios: number[]): CutDay => ({ ratios });
/** How tall a row stands against the target height on the Dell, before any cap. */
const scaleOf = (row: RowPart[], days: CutDay[]) => {
  const { width, rowHeight, spacing, gap } = DELL;
  const ratios = row.flatMap((part) => days[part.day].ratios.slice(part.from, part.to));
  const fixed = (ratios.length - row.length) * spacing + (row.length - 1) * gap;
  return (width - fixed) / ratios.reduce((sum, ratio) => sum + ratio, 0) / rowHeight;
};
const shortRows = (rows: RowPart[][], days: CutDay[]) => rows.filter((row) => scaleOf(row, days) > MAX_SCALE).length;
/** Every photo once, in order. */
const photosOf = (rows: RowPart[][]) =>
  rows.flatMap((row) =>
    row.flatMap((part) => Array.from({ length: part.to - part.from }, (_, at) => [part.day, part.from + at])),
  );
const allPhotos = (days: CutDay[]) => days.flatMap((d, index) => d.ratios.map((_, at) => [index, at]));

describe(cutRows.name, () => {
  it('cuts nothing out of nothing', () => {
    expect(cutRows([], DELL)).toEqual([]);
  });

  it('keeps days that fill a row together whole', () => {
    // two days of two photos fill one row at about the target height (a ratio of 3.9 across the Dell's 963px)
    const days = [day(1.33, 0.75), day(1.33, 0.5)];
    const rows = cutRows(days, DELL);

    expect(rows).toEqual([
      [
        { day: 0, from: 0, to: 2 },
        { day: 1, from: 0, to: 2 },
      ],
    ]);
  });

  it('lets two portraits between two days that fill rows of their own share a row (the Dell, 2026-10-18)', () => {
    // a day of seven too wide for one line, a day of two portraits, a day of fifteen: the two stood alone and left
    // 389px of the Dell's 963 empty beside them
    const days = [
      day(0.75, 0.75, 1.33, 0.75, 0.75, 0.56, 0.75),
      day(0.75, 0.75),
      day(...Array.from({ length: 15 }, () => 1.33)),
    ];
    expect(fitsOneLine(days[0].ratios, DELL)).toBe(false);
    const rows = cutRows(days, DELL);

    expect(shortRows(rows, days)).toBe(0);
    // the two portraits end the first day's second row
    const shared = rows.find((row) => row.some((part) => part.day === 1))!;
    expect(shared.map((part) => part.day)).toEqual([0, 1]);
    expect(shared[0].from).toBeGreaterThan(0);
    expect(photosOf(rows)).toEqual(allPhotos(days));
  });

  it('breaks a day that fits one line where that keeps a lone photo beside it from standing short', () => {
    // a day that all but fills a line (at 0.8 of the target height), a day of one portrait, another like the first:
    // the portrait fits beside neither
    const nearlyFull = day(1.33, 1.33, 1.33, 0.97);
    const days = [nearlyFull, day(0.75), nearlyFull];
    expect(days.every((d) => fitsOneLine(d.ratios, DELL))).toBe(true);
    const rows = cutRows(days, DELL);

    expect(shortRows(rows, days)).toBe(0);
    expect(photosOf(rows)).toEqual(allPhotos(days));
  });

  it('never breaks a whole day, the days the month before handed on', () => {
    const nearlyFull = { ratios: [1.33, 1.33, 1.33, 0.97], whole: true };
    expect(cutRows([nearlyFull, day(0.75)], DELL)[0]).toEqual([{ day: 0, from: 0, to: 4 }]);
    // and one too wide to stand alone at MIN_SCALE still has a row to itself
    const wideWhole = { ratios: [1.33, 1.33, 0.75, 1.33, 1.33], whole: true };
    expect(cutRows([wideWhole, day(0.75)], DELL)[0]).toEqual([{ day: 0, from: 0, to: 5 }]);
  });

  it('never shrinks a row of more than one photo below MIN_SCALE, nor grows one past MAX_SCALE where another cut fills', () => {
    const days = [day(...Array.from({ length: 40 }, (_, index) => 0.5 + ((index * 0.618) % 2.5)))];
    const rows = cutRows(days, DELL);

    for (const row of rows) {
      const scale = scaleOf(row, days);
      expect(scale).toBeGreaterThanOrEqual(MIN_SCALE);
      expect(scale).toBeLessThanOrEqual(MAX_SCALE);
    }
    expect(photosOf(rows)).toEqual(allPhotos(days));
  });

  it('leaves a short last row of whole days for the next month rather than break a day, where it can take them', () => {
    const days = [day(1.33, 1.33, 1.33, 0.97), day(0.75)];

    const handed = cutRows(days, { ...DELL, handOn: 0.5 });
    expect(handed).toEqual([[{ day: 0, from: 0, to: 4 }], [{ day: 1, from: 0, to: 1 }]]);
    // without a next month to take it, the month fills its own last row
    expect(shortRows(cutRows(days, DELL), days)).toBe(0);
  });

  describe('with day labels', () => {
    const LABELS: CutOptions = { ...DELL, gap: 12, share: false };

    it('keeps a day too wide for one line on rows of its own, each justified to the edge', () => {
      const days = [day(1.33, 1.33), day(...Array.from({ length: 9 }, () => 1.33)), day(1.33, 1.33)];
      const rows = cutRows(days, LABELS);

      for (const row of rows) {
        expect(new Set(row.map((part) => part.day)).size === 1 || row.every((part) => part.day !== 1)).toBe(true);
      }
      expect(rows.filter((row) => row[0].day === 1).every((row) => justifiedRow(row, days, LABELS))).toBe(true);
      expect(rows.filter((row) => row[0].day !== 1).some((row) => justifiedRow(row, days, LABELS))).toBe(false);
    });

    it('never breaks a day that fits one line', () => {
      const nearlyFull = day(1.33, 1.33, 1.33, 0.97);
      const rows = cutRows([nearlyFull, day(0.75), nearlyFull], LABELS);

      expect(rows.every((row) => row.every((part) => part.from === 0))).toBe(true);
    });
  });

  describe('degenerate ratios and narrow widths', () => {
    it('sanitizes zero, negative, NaN, and Infinity aspect ratios without collapsing the month', () => {
      const days = [day(0, NaN, -1, Infinity, 1.33, 0.75, 1.33, 1.33)];
      expect(fitsOneLine([0, NaN], DELL)).toBe(true);

      const rows = cutRows(days, DELL);

      expect(rows.length).toBeGreaterThan(1);
      expect(photosOf(rows)).toEqual(allPhotos(days));
    });

    it('splits photos cleanly instead of collapsing when width <= fixed or width is zero', () => {
      const days = [day(1.33, 0.75, 1.33, 1.33)];

      for (const width of [0, 5, 10, 20]) {
        const rows = cutRows(days, { ...DELL, width });
        expect(rows).toHaveLength(4);
        expect(photosOf(rows)).toEqual(allPhotos(days));
      }
      expect(fitsOneLine(days[0].ratios, { ...DELL, width: 0 })).toBe(false);
    });

    it('keeps a wide whole day on its own row without collapsing following days when width <= fixed', () => {
      const wholeDay: CutDay = { ratios: [1, 1, 1, 1, 1], whole: true };
      const days = [wholeDay, day(1, 1)];

      // fixed = (5 - 1) * 10 = 40 >= width (30), so scale <= 0 for the whole day
      const rows = cutRows(days, { ...DELL, width: 30 });

      expect(rows).toEqual([[{ day: 0, from: 0, to: 5 }], [{ day: 1, from: 0, to: 1 }], [{ day: 1, from: 1, to: 2 }]]);
      expect(photosOf(rows)).toEqual(allPhotos(days));
    });
  });
});

describe(layoutJustifiedRows.name, () => {
  it('returns empty layout for zero photos', () => {
    expect(layoutJustifiedRows([], { width: 963, rowHeight: 235, spacing: 10 })).toEqual({ height: 0, boxes: [] });
  });

  it('fills every full row flush from left 0 to the exact container width with consistent spacing', () => {
    const ratios = [1.5, 0.75, 1.5, 1.33, 1.5, 0.75, 1.5, 1.2];
    const width = 963;
    const spacing = 10;
    const { height, boxes } = layoutJustifiedRows(ratios, { width, rowHeight: 235, spacing });

    expect(boxes).toHaveLength(ratios.length);
    const byTop = Map.groupBy(boxes, (box) => box.top);
    expect(byTop.size).toBeGreaterThanOrEqual(2);

    let expectedTop = 0;
    for (const [top, row] of byTop) {
      expect(top).toBe(expectedTop);
      expect(row[0].left).toBe(0);
      const last = row.at(-1)!;
      expect(last.left + last.width).toBe(width);
      for (let i = 1; i < row.length; i++) {
        expect(row[i].left - (row[i - 1].left + row[i - 1].width)).toBe(spacing);
        expect(row[i].height).toBe(row[0].height);
      }
      expectedTop += row[0].height + spacing;
    }
    expect(height).toBe(expectedTop - spacing);
  });

  it('stretches a short row within MAX_STRETCH to sit flush, but keeps a single portrait photo undistorted', () => {
    const twoWide = layoutJustifiedRows([1.5, 1.5], { width: 1200, rowHeight: 235, spacing: 4 });
    expect(twoWide.boxes[0].left).toBe(0);
    expect(twoWide.boxes[1].left + twoWide.boxes[1].width).toBe(1200);

    const lonePortrait = layoutJustifiedRows([0.75], { width: 1200, rowHeight: 235, spacing: 4 });
    expect(lonePortrait.boxes[0].left).toBe(0);
    expect(lonePortrait.boxes[0].width).toBeLessThan(1200);
    expect(lonePortrait.boxes[0].height).toBe(Math.round(235 * MAX_SCALE));
  });
});
