import type { CutGroup } from './cut-list';
import type { LayoutMode, ResolvedCutting } from './cutting';
import type { Length } from './units';

/**
 * Sheet layout: the parts of one material and thickness laid out on full
 * sheets, the way they would be cut with a track saw or a panel saw. Every
 * cut runs straight through the piece it is made in, from one edge to the
 * other, so the cuts can be made one after another in the order given.
 *
 * Sheets are drawn lying long side across. With grain, the grain runs the
 * long way of the sheet, so a part's length (the side that runs with the
 * grain) always lies across. Without grain a part may be turned.
 */

/** One part placed on a sheet. x runs along the sheet's length, y across its width. */
export interface PlacedPart {
  boardId: string;
  name: string;
  /** The cut list line the part comes from. */
  partKey: string;
  x: Length;
  y: Length;
  /** Size on the sheet: across, then up. */
  w: Length;
  h: Length;
  /** True when the part lies with its length up the sheet, which only parts without grain can. */
  turned: boolean;
}

/** One straight cut, from edge to edge of the piece it is made in. */
export interface SheetCut {
  /** 1 for the first cut on the sheet. */
  order: number;
  /** 'rip' runs along the sheet's length; 'cross' runs across it. */
  direction: 'rip' | 'cross';
  /** True for a cut that only takes off a factory edge. */
  trim?: boolean;
  /** Where the cut line starts and ends: the near side of the kerf. */
  x1: Length;
  y1: Length;
  x2: Length;
  y2: Length;
}

export interface LaidOutSheet {
  parts: readonly PlacedPart[];
  cuts: readonly SheetCut[];
  /** Share of the sheet's face that ends up in parts, from 0 to 1. */
  used: number;
}

export interface GroupLayout {
  groupKey: string;
  sheets: readonly LaidOutSheet[];
  /** Parts too big for a sheet any way they can be turned. */
  tooBig: readonly { boardId: string; name: string; partKey: string }[];
}

interface Piece {
  boardId: string;
  name: string;
  partKey: string;
  /** Where the part's line comes in the cut list, so parts on a strip are cut in letter order. */
  rank: number;
  length: Length;
  width: Length;
  grain: boolean;
}

interface FreeRect {
  x: Length;
  y: Length;
  w: Length;
  h: Length;
  /** True when the right or top side is not a saw cut yet, so a part that reaches it still needs one. */
  openRight: boolean;
  openTop: boolean;
}

interface WorkingSheet {
  free: FreeRect[];
  parts: PlacedPart[];
  cuts: Omit<SheetCut, 'order'>[];
}

type SplitRule = 'larger-leftover' | 'shorter-axis' | 'longer-axis';
type FitRule = 'short-side' | 'area';

/** Ways to place one piece in one free piece: as it comes, or turned when grain allows. */
function orientations(piece: Piece): { w: Length; h: Length; turned: boolean }[] {
  const along = { w: piece.length, h: piece.width, turned: false };
  if (piece.grain || piece.length === piece.width) return [along];
  return [along, { w: piece.width, h: piece.length, turned: true }];
}

function fitScore(rect: FreeRect, w: Length, h: Length, rule: FitRule): number {
  if (rule === 'area') return rect.w * rect.h - w * h;
  return Math.min(rect.w - w, rect.h - h);
}

/**
 * Places the piece in the corner of a free piece and cuts it free with two
 * through cuts, which leave two smaller free pieces. Which cut goes first is
 * the split rule's choice.
 */
function place(
  sheet: WorkingSheet,
  index: number,
  piece: Piece,
  w: Length,
  h: Length,
  turned: boolean,
  kerf: Length,
  rule: SplitRule,
) {
  const rect = sheet.free[index]!;
  sheet.free.splice(index, 1);
  sheet.parts.push({
    boardId: piece.boardId,
    name: piece.name,
    partKey: piece.partKey,
    x: rect.x,
    y: rect.y,
    w,
    h,
    turned,
  });

  const rightW = rect.w - w - kerf;
  const topH = rect.h - h - kerf;
  // Cutting across first (at x + w, the full height) leaves a tall strip on the right; ripping first leaves a long strip on top.
  let crossFirst: boolean;
  if (rule === 'shorter-axis') crossFirst = rect.w - w < rect.h - h;
  else if (rule === 'longer-axis') crossFirst = rect.w - w >= rect.h - h;
  else crossFirst = Math.max(rightW, 0) * rect.h >= Math.max(topH, 0) * rect.w;

  // Every part edge is a saw cut: a part that reaches an edge not cut yet still gets its cut, closing the run.
  const crossCut = (y1: Length, y2: Length) => {
    if (rect.w - w > 0 || rect.openRight)
      sheet.cuts.push({ direction: 'cross', x1: rect.x + w, y1, x2: rect.x + w, y2 });
  };
  const ripCut = (x1: Length, x2: Length) => {
    if (rect.h - h > 0 || rect.openTop) sheet.cuts.push({ direction: 'rip', x1, y1: rect.y + h, x2, y2: rect.y + h });
  };

  // A cut that reaches an edge not cut yet runs on through the kerf room to the edge of the sheet.
  const reachTop = rect.openTop ? kerf : 0;
  const reachRight = rect.openRight ? kerf : 0;
  if (crossFirst) {
    crossCut(rect.y, rect.y + rect.h + reachTop);
    ripCut(rect.x, rect.x + w);
    if (rightW > 0) {
      sheet.free.push({
        x: rect.x + w + kerf,
        y: rect.y,
        w: rightW,
        h: rect.h,
        openRight: rect.openRight,
        openTop: rect.openTop,
      });
    }
    if (topH > 0)
      sheet.free.push({ x: rect.x, y: rect.y + h + kerf, w, h: topH, openRight: false, openTop: rect.openTop });
  } else {
    ripCut(rect.x, rect.x + rect.w + reachRight);
    crossCut(rect.y, rect.y + h);
    if (topH > 0) {
      sheet.free.push({
        x: rect.x,
        y: rect.y + h + kerf,
        w: rect.w,
        h: topH,
        openRight: rect.openRight,
        openTop: rect.openTop,
      });
    }
    if (rightW > 0)
      sheet.free.push({ x: rect.x + w + kerf, y: rect.y, w: rightW, h, openRight: rect.openRight, openTop: false });
  }
}

interface Usable {
  x: Length;
  y: Length;
  w: Length;
  h: Length;
  kerf: Length;
  narrow: Length;
}

function pack(pieces: readonly Piece[], usable: Usable, split: SplitRule, fit: FitRule): WorkingSheet[] {
  const sheets: WorkingSheet[] = [];
  for (const piece of pieces) {
    let best: {
      sheet: WorkingSheet;
      index: number;
      w: Length;
      h: Length;
      turned: boolean;
      score: number;
    } | null = null;
    for (const sheet of sheets) {
      sheet.free.forEach((rect, index) => {
        for (const { w, h, turned } of orientations(piece)) {
          if (w > rect.w || h > rect.h) continue;
          const score = fitScore(rect, w, h, fit);
          if (!best || score < best.score) best = { sheet, index, w, h, turned, score };
        }
      });
      // Earlier sheets are filled first, so the last sheet holds what is left over.
      if (best) break;
    }
    if (!best) {
      const sheet: WorkingSheet = {
        free: [{ x: usable.x, y: usable.y, w: usable.w, h: usable.h, openRight: true, openTop: true }],
        parts: [],
        cuts: [],
      };
      sheets.push(sheet);
      for (const { w, h, turned } of orientations(piece)) {
        if (w > usable.w || h > usable.h) continue;
        const score = fitScore(sheet.free[0]!, w, h, fit);
        if (!best || score < best.score) best = { sheet, index: 0, w, h, turned, score };
      }
    }
    const chosen = best!;
    place(chosen.sheet, chosen.index, piece, chosen.w, chosen.h, chosen.turned, usable.kerf, split);
  }
  return sheets;
}

/**
 * Strips first: the sheet is cut into strips that run its full length (rip)
 * or its full width (crosscut), each as wide as the widest part in it, and
 * the parts are then cut off each strip one after another. It wastes more
 * than the free layout but every sheet starts with the same long cuts.
 */
function packStrips(pieces: readonly Piece[], usable: Usable, mode: 'rip' | 'crosscut'): WorkingSheet[] {
  const rip = mode === 'rip';
  // "along" runs down each strip, "across" is the strip's own width.
  const alongRoom = rip ? usable.w : usable.h;
  const acrossRoom = rip ? usable.h : usable.w;
  const kerf = usable.kerf;

  interface Item {
    piece: Piece;
    along: Length;
    across: Length;
    turned: boolean;
  }
  const items: Item[] = pieces.map((piece) => {
    const options = orientations(piece)
      .map(({ w, h, turned }) => ({ piece, along: rip ? w : h, across: rip ? h : w, turned }))
      .filter((o) => o.along <= alongRoom && o.across <= acrossRoom);
    // A part that can turn lies with its long side down the strip, which keeps strips narrow.
    options.sort((a, b) => a.across - b.across);
    return options[0]!;
  });
  items.sort((a, b) => b.across - a.across || b.along - a.along || a.piece.boardId.localeCompare(b.piece.boardId));

  interface Strip {
    at: Length;
    width: Length;
    used: Length;
    items: { item: Item; at: Length }[];
  }
  const sheets: { strips: Strip[]; used: Length }[] = [];
  for (const item of items) {
    let best: Strip | null = null;
    for (const sheet of sheets) {
      for (const strip of sheet.strips) {
        const start = strip.used === 0 ? 0 : strip.used + kerf;
        if (item.across <= strip.width && start + item.along <= alongRoom && (!best || strip.width < best.width)) {
          best = strip;
        }
      }
    }
    if (!best) {
      let sheet = sheets.find((entry) => (entry.used === 0 ? 0 : entry.used + kerf) + item.across <= acrossRoom);
      if (!sheet) {
        sheet = { strips: [], used: 0 };
        sheets.push(sheet);
      }
      const at = sheet.used === 0 ? 0 : sheet.used + kerf;
      best = { at, width: item.across, used: 0, items: [] };
      sheet.strips.push(best);
      sheet.used = at + item.across;
    }
    const at = best.used === 0 ? 0 : best.used + kerf;
    best.items.push({ item, at });
    best.used = at + item.along;
  }

  // Narrow strips come off first, while there is still a big piece for the track to sit on. Then each strip's
  // parts are cut narrow ones first, then in letter order.
  for (const sheet of sheets) {
    const narrowFirst = (width: Length) => (width < usable.narrow ? 0 : 1);
    sheet.strips.sort((a, b) => narrowFirst(a.width) - narrowFirst(b.width));
    let at = 0;
    for (const strip of sheet.strips) {
      strip.at = at;
      at += strip.width + kerf;
      strip.items.sort(
        (a, b) =>
          narrowFirst(a.item.along) - narrowFirst(b.item.along) ||
          a.item.piece.rank - b.item.piece.rank ||
          a.item.piece.boardId.localeCompare(b.item.piece.boardId),
      );
      let along = 0;
      for (const entry of strip.items) {
        entry.at = along;
        along += entry.item.along + kerf;
      }
    }
  }

  // Back to sheet coordinates: x along the sheet, y across it.
  const toSheet = (along: Length, across: Length, alongSize: Length, acrossSize: Length) =>
    rip
      ? { x: usable.x + along, y: usable.y + across, w: alongSize, h: acrossSize }
      : { x: usable.x + across, y: usable.y + along, w: acrossSize, h: alongSize };
  /** A cut at `across` running down the strip direction from `from` to `to`, or one across at `along`. */
  const downCut = (across: Length, from: Length, to: Length): Omit<SheetCut, 'order'> =>
    rip
      ? { direction: 'rip', x1: usable.x + from, y1: usable.y + across, x2: usable.x + to, y2: usable.y + across }
      : { direction: 'cross', x1: usable.x + across, y1: usable.y + from, x2: usable.x + across, y2: usable.y + to };
  const acrossCut = (along: Length, from: Length, to: Length): Omit<SheetCut, 'order'> =>
    rip
      ? { direction: 'cross', x1: usable.x + along, y1: usable.y + from, x2: usable.x + along, y2: usable.y + to }
      : { direction: 'rip', x1: usable.x + from, y1: usable.y + along, x2: usable.x + to, y2: usable.y + along };

  return sheets.map((sheet): WorkingSheet => {
    const cuts: Omit<SheetCut, 'order'>[] = [];
    const parts: PlacedPart[] = [];
    // First the long cuts that free each strip, then each strip into its parts.
    for (const strip of sheet.strips) {
      cuts.push(downCut(strip.at + strip.width, 0, alongRoom + kerf));
    }
    for (const strip of sheet.strips) {
      for (const { item, at } of strip.items) {
        const box = toSheet(at, strip.at, item.along, item.across);
        const { piece } = item;
        parts.push({ boardId: piece.boardId, name: piece.name, partKey: piece.partKey, ...box, turned: item.turned });
        cuts.push(acrossCut(at + item.along, strip.at, strip.at + strip.width));
        if (item.across < strip.width) cuts.push(downCut(strip.at + item.across, at, at + item.along));
      }
    }
    return { free: [], parts, cuts };
  });
}

const ORDERINGS: ((a: Piece, b: Piece) => number)[] = [
  (a, b) => b.length * b.width - a.length * a.width,
  (a, b) => Math.max(b.length, b.width) - Math.max(a.length, a.width),
  (a, b) => b.width - a.width || b.length - a.length,
  (a, b) => b.length - a.length || b.width - a.width,
];
const SPLITS: SplitRule[] = ['larger-leftover', 'shorter-axis', 'longer-axis'];
const FITS: FitRule[] = ['short-side', 'area'];

function fitsAtAll(piece: Piece, usable: Usable): boolean {
  return orientations(piece).some(({ w, h }) => w <= usable.w && h <= usable.h);
}

function candidates(pieces: readonly Piece[], usable: Usable, mode: LayoutMode): WorkingSheet[][] {
  if (mode !== 'fewest') return [packStrips(pieces, usable, mode)];
  const results = [packStrips(pieces, usable, 'rip'), packStrips(pieces, usable, 'crosscut')];
  for (const order of ORDERINGS) {
    const sorted = [...pieces].sort((a, b) => order(a, b) || a.boardId.localeCompare(b.boardId));
    for (const split of SPLITS) for (const fit of FITS) results.push(pack(sorted, usable, split, fit));
  }
  return results;
}

/**
 * The cuts that square the sheet up, made before anything else: one long
 * factory edge (making edge A) and one factory end (making end B). Everything
 * after is measured from those two. Their kerf falls in the waste.
 */
function trimCuts(cutting: ResolvedCutting): Omit<SheetCut, 'order'>[] {
  const { trim, sheet } = cutting;
  if (trim <= 0) return [];
  const { length, width } = sheet;
  return [
    { direction: 'rip', x1: 0, y1: trim, x2: length, y2: trim, trim: true },
    { direction: 'cross', x1: trim, y1: trim, x2: trim, y2: width, trim: true },
  ];
}

/**
 * Lays out one cut list group. For the fewest sheets it tries a handful of
 * simple ways of filling the sheets and keeps the one that needs the fewest,
 * then the one that leaves the most on the last sheet, so the offcut is worth
 * keeping. The strip modes lay out one way only.
 */
export function layOutGroup(group: CutGroup, cutting: ResolvedCutting): GroupLayout {
  const { sheet, trim, kerf } = cutting;
  // The far edges keep one kerf of room, so the last strip and the last part on it still get a saw cut.
  const usable: Usable = {
    x: trim,
    y: trim,
    w: sheet.length - trim - kerf,
    h: sheet.width - trim - kerf,
    kerf,
    narrow: cutting.narrow,
  };
  const pieces: Piece[] = [];
  const tooBig: GroupLayout['tooBig'][number][] = [];
  group.parts.forEach((part, rank) => {
    part.boardIds.forEach((boardId, index) => {
      const name = part.boardNames[index]!;
      const piece = {
        boardId,
        name,
        partKey: part.key,
        rank,
        length: part.length,
        width: part.width,
        grain: group.material.grain,
      };
      if (usable.w > 0 && usable.h > 0 && fitsAtAll(piece, usable)) pieces.push(piece);
      else tooBig.push({ boardId, name, partKey: part.key });
    });
  });

  let best: WorkingSheet[] = [];
  let bestLeft = -1;
  let bestFree = false;
  if (pieces.length > 0) {
    // The strip layouts come first, and only lose to a free layout that needs fewer sheets: they are simpler to cut.
    candidates(pieces, usable, cutting.layout).forEach((sheets, index) => {
      const last = sheets[sheets.length - 1]!;
      const left = usable.w * usable.h - last.parts.reduce((sum, p) => sum + p.w * p.h, 0);
      const free = cutting.layout === 'fewest' && index >= 2;
      const better =
        bestLeft < 0 ||
        sheets.length < best.length ||
        (free && sheets.length === best.length && left > bestLeft && bestFree);
      if (better) {
        bestFree = free;
        best = sheets;
        bestLeft = left;
      }
    });
  }

  const area = sheet.length * sheet.width;
  const trims = trimCuts(cutting);
  const sheets = best.map(
    (laid): LaidOutSheet => ({
      parts: laid.parts,
      cuts: [...trims, ...laid.cuts].map((cut, index) => ({ ...cut, order: index + 1 })),
      used: laid.parts.reduce((sum, p) => sum + p.w * p.h, 0) / area,
    }),
  );
  return { groupKey: group.key, sheets, tooBig };
}
