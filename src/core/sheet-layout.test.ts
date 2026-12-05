import { describe, expect, it } from 'vitest';
import { addCabinets, EMPTY_DOCUMENT } from './document';
import { createCabinet } from './cabinet';
import { buildCutList, type CutGroup, type CutPart } from './cut-list';
import { BUILT_IN_MATERIALS, defaultStock } from './materials';
import { resolveCutting, type LayoutMode, type ResolvedCutting } from './cutting';
import { layOutGroup, type LaidOutSheet } from './sheet-layout';
import { inchFraction as inch } from './units';

const NO_TRIM: ResolvedCutting = { ...resolveCutting(undefined, 'plywood', 'imperial'), trim: 0 };
const settings = NO_TRIM;
const SHEET = NO_TRIM.sheet;
const plywood = BUILT_IN_MATERIALS.find((m) => m.id === 'plywood')!;
const mdf = BUILT_IN_MATERIALS.find((m) => m.id === 'mdf')!;

function part(key: string, length: number, width: number, quantity: number): CutPart {
  const boardIds = Array.from({ length: quantity }, (_, i) => `${key}-${i}`);
  return {
    key,
    quantity,
    length: inch(length),
    width: inch(width),
    thickness: inch(0, 3, 4),
    bandedLengthEdges: 0,
    bandedWidthEdges: 0,
    names: [key],
    boardIds,
    boardNames: boardIds.map(() => key),
    ownerIds: boardIds,
    renamable: true,
    oversize: false,
  };
}

function group(parts: CutPart[], material = plywood): CutGroup {
  return {
    key: material.id,
    material,
    thickness: inch(0, 3, 4),
    parts,
    pieces: 0,
    area: 0,
    sheetsAtLeast: 0,
    banding: 0,
  };
}

/**
 * Every part inside the trimmed sheet and a kerf apart, and the cuts, made in
 * order, each run straight through one piece from edge to edge and end with
 * every part in a piece of its own.
 */
function expectSound(sheet: LaidOutSheet, cutting: ResolvedCutting = NO_TRIM) {
  const { kerf, trim } = cutting;
  const { length, width } = cutting.sheet;
  for (const p of sheet.parts) {
    expect(p.x).toBeGreaterThanOrEqual(trim);
    expect(p.y).toBeGreaterThanOrEqual(trim);
    expect(p.x + p.w).toBeLessThanOrEqual(length - kerf);
    expect(p.y + p.h).toBeLessThanOrEqual(width - kerf);
  }
  sheet.parts.forEach((a, i) =>
    sheet.parts.slice(i + 1).forEach((b) => {
      const apart =
        a.x + a.w + kerf <= b.x || b.x + b.w + kerf <= a.x || a.y + a.h + kerf <= b.y || b.y + b.h + kerf <= a.y;
      expect(apart).toBe(true);
    }),
  );

  type Rect = { x: number; y: number; w: number; h: number };
  let pieces: Rect[] = [{ x: 0, y: 0, w: length, h: width }];
  const near = (a: number, b: number) => Math.abs(a - b) <= kerf;
  for (const cut of sheet.cuts) {
    const cross = cut.direction === 'cross';
    const at = cross ? cut.x1 : cut.y1;
    const from = cross ? cut.y1 : cut.x1;
    const to = cross ? cut.y2 : cut.x2;
    const index = pieces.findIndex((r) =>
      cross
        ? at > r.x && at < r.x + r.w && near(from, r.y) && near(to, r.y + r.h)
        : at > r.y && at < r.y + r.h && near(from, r.x) && near(to, r.x + r.w),
    );
    expect(index, `cut ${cut.order} runs edge to edge through one piece`).toBeGreaterThanOrEqual(0);
    const r = pieces[index]!;
    const halves: Rect[] = cross
      ? [
          { ...r, w: at - r.x },
          { ...r, x: at, w: r.x + r.w - at },
        ]
      : [
          { ...r, h: at - r.y },
          { ...r, y: at, h: r.y + r.h - at },
        ];
    pieces = [...pieces.slice(0, index), ...halves, ...pieces.slice(index + 1)];
  }
  const inside = (p: Rect, r: Rect) => p.x >= r.x && p.y >= r.y && p.x + p.w <= r.x + r.w && p.y + p.h <= r.y + r.h;
  for (const r of pieces) expect(sheet.parts.filter((p) => inside(p, r)).length).toBeLessThanOrEqual(1);
  for (const p of sheet.parts) expect(pieces.some((r) => inside(p, r))).toBe(true);
}

describe('sheet layout', () => {
  it('fits four cabinet sides on one sheet, grain running the long way', () => {
    const layout = layOutGroup(group([part('Side', 34.5, 23.25, 4)]), settings);
    expect(layout.sheets).toHaveLength(1);
    const [sheet] = layout.sheets;
    expect(sheet!.parts).toHaveLength(4);
    for (const p of sheet!.parts) {
      expect(p.turned).toBe(false);
      expect(p.w).toBe(inch(34.5));
    }
    expectSound(sheet!);
  });

  it('turns parts without grain when that saves a sheet, and never turns grained ones', () => {
    // 47 long by 30 wide: two fit across a sheet only when turned (30 + 30 is over 48, 47 + 47 is under 96).
    const strips = [part('Panel', 47, 30, 2), part('Panel', 47, 30, 2)];
    strips[1] = { ...strips[1]!, key: 'Panel2', boardIds: ['x', 'y'] };
    const grained = layOutGroup(group(strips), settings);
    const plain = layOutGroup(group(strips, mdf), settings);
    expect(grained.sheets.every((s) => s.parts.every((p) => !p.turned))).toBe(true);
    expect(plain.sheets.length).toBeLessThanOrEqual(grained.sheets.length);
    for (const sheet of [...grained.sheets, ...plain.sheets]) expectSound(sheet);
  });

  it('lists parts bigger than a sheet instead of placing them', () => {
    const layout = layOutGroup(group([part('Panel', 100, 20, 1), part('Shelf', 30, 10, 2)]), settings);
    expect(layout.tooBig.map((p) => p.name)).toEqual(['Panel']);
    expect(layout.sheets[0]!.parts).toHaveLength(2);
  });

  it('numbers the cuts from 1 on every sheet', () => {
    const layout = layOutGroup(group([part('Shelf', 30, 11, 9)]), settings);
    for (const sheet of layout.sheets) {
      expect(sheet.cuts.map((c) => c.order)).toEqual(sheet.cuts.map((_, i) => i + 1));
      expectSound(sheet);
    }
  });

  it('trims the factory edges first, and keeps parts inside the trim, in every layout', () => {
    for (const layout of ['fewest', 'rip', 'crosscut'] as LayoutMode[]) {
      const cutting = { ...resolveCutting(undefined, 'plywood', 'imperial'), layout };
      const result = layOutGroup(
        group([part('Side', 34.5, 23.25, 3), part('Shelf', 30, 11, 5), part('Rail', 22, 4, 6)]),
        cutting,
      );
      for (const sheet of result.sheets) {
        expect(sheet.cuts.slice(0, 2).every((cut) => cut.trim)).toBe(true);
        expect(sheet.cuts.filter((cut) => cut.trim)).toHaveLength(2);
        expectSound(sheet, cutting);
      }
    }
  });

  it('rips full-length strips first when asked', () => {
    const cutting = { ...NO_TRIM, layout: 'rip' as LayoutMode };
    const [sheet] = layOutGroup(group([part('Side', 34.5, 23.25, 2), part('Rail', 22, 4, 3)]), cutting).sheets;
    const first = sheet!.cuts[0]!;
    expect(first.direction).toBe('rip');
    expect(first.x2 - first.x1).toBe(SHEET.length);
    expectSound(sheet!, cutting);
  });

  it('crosscuts first when asked', () => {
    const cutting = { ...NO_TRIM, layout: 'crosscut' as LayoutMode };
    const [sheet] = layOutGroup(group([part('Side', 34.5, 23.25, 2), part('Rail', 22, 4, 3)]), cutting).sheets;
    const first = sheet!.cuts[0]!;
    expect(first.direction).toBe('cross');
    expect(first.y2 - first.y1).toBe(SHEET.width);
    expectSound(sheet!, cutting);
  });

  it('uses the sheet size set for the material', () => {
    const small = { ...NO_TRIM, sheet: { length: inch(60), width: inch(60) } };
    const layout = layOutGroup(group([part('Side', 34.5, 23.25, 4)]), small);
    expect(layout.sheets).toHaveLength(2);
    for (const sheet of layout.sheets) expectSound(sheet, small);
  });

  it('lays out a real cabinet soundly', () => {
    const cabinet = createCabinet('c1', 'Base 1', 'base', 'imperial', defaultStock('imperial'));
    const groups = buildCutList(addCabinets(EMPTY_DOCUMENT, [cabinet, { ...cabinet, id: 'c2', name: 'Base 2' }]));
    for (const g of groups.filter((entry) => entry.material.kind === 'sheet')) {
      const layout = layOutGroup(g, resolveCutting(undefined, g.material.id, 'imperial'));
      const placed = layout.sheets.reduce((sum, s) => sum + s.parts.length, 0);
      expect(placed + layout.tooBig.length).toBe(g.pieces);
      for (const sheet of layout.sheets) expectSound(sheet, resolveCutting(undefined, g.material.id, 'imperial'));
    }
  });
});
