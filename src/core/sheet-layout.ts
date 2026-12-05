import type { CutGroup } from "./cut-list";
import { inchFraction, mm, type Length, type UnitSystem } from "./units";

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

export interface SheetSettings {
  /** The sheet, long side first. */
  length: Length;
  width: Length;
  /** What the saw blade takes out with each cut. */
  kerf: Length;
}

export const DEFAULT_SHEET_SETTINGS: Record<UnitSystem, SheetSettings> = {
  imperial: {
    length: inchFraction(96),
    width: inchFraction(48),
    kerf: inchFraction(0, 1, 8),
  },
  metric: { length: mm(2440), width: mm(1220), kerf: mm(3) },
};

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
  direction: "rip" | "cross";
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
  length: Length;
  width: Length;
  grain: boolean;
}

interface FreeRect {
  x: Length;
  y: Length;
  w: Length;
  h: Length;
}

interface WorkingSheet {
  free: FreeRect[];
  parts: PlacedPart[];
  cuts: Omit<SheetCut, "order">[];
}

type SplitRule = "larger-leftover" | "shorter-axis" | "longer-axis";
type FitRule = "short-side" | "area";

/** Ways to place one piece in one free piece: as it comes, or turned when grain allows. */
function orientations(
  piece: Piece,
): { w: Length; h: Length; turned: boolean }[] {
  const along = { w: piece.length, h: piece.width, turned: false };
  if (piece.grain || piece.length === piece.width) return [along];
  return [along, { w: piece.width, h: piece.length, turned: true }];
}

function fitScore(rect: FreeRect, w: Length, h: Length, rule: FitRule): number {
  if (rule === "area") return rect.w * rect.h - w * h;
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
  if (rule === "shorter-axis") crossFirst = rect.w - w < rect.h - h;
  else if (rule === "longer-axis") crossFirst = rect.w - w >= rect.h - h;
  else crossFirst = Math.max(rightW, 0) * rect.h >= Math.max(topH, 0) * rect.w;

  const crossCut = (y1: Length, y2: Length) => {
    if (rect.w - w > 0)
      sheet.cuts.push({
        direction: "cross",
        x1: rect.x + w,
        y1,
        x2: rect.x + w,
        y2,
      });
  };
  const ripCut = (x1: Length, x2: Length) => {
    if (rect.h - h > 0)
      sheet.cuts.push({
        direction: "rip",
        x1,
        y1: rect.y + h,
        x2,
        y2: rect.y + h,
      });
  };

  if (crossFirst) {
    crossCut(rect.y, rect.y + rect.h);
    ripCut(rect.x, rect.x + w);
    if (rightW > 0)
      sheet.free.push({
        x: rect.x + w + kerf,
        y: rect.y,
        w: rightW,
        h: rect.h,
      });
    if (topH > 0)
      sheet.free.push({ x: rect.x, y: rect.y + h + kerf, w, h: topH });
  } else {
    ripCut(rect.x, rect.x + rect.w);
    crossCut(rect.y, rect.y + h);
    if (topH > 0)
      sheet.free.push({ x: rect.x, y: rect.y + h + kerf, w: rect.w, h: topH });
    if (rightW > 0)
      sheet.free.push({ x: rect.x + w + kerf, y: rect.y, w: rightW, h });
  }
}

function pack(
  pieces: readonly Piece[],
  settings: SheetSettings,
  split: SplitRule,
  fit: FitRule,
): WorkingSheet[] {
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
          if (!best || score < best.score)
            best = { sheet, index, w, h, turned, score };
        }
      });
      // Earlier sheets are filled first, so the last sheet holds what is left over.
      if (best) break;
    }
    if (!best) {
      const sheet: WorkingSheet = {
        free: [{ x: 0, y: 0, w: settings.length, h: settings.width }],
        parts: [],
        cuts: [],
      };
      sheets.push(sheet);
      for (const { w, h, turned } of orientations(piece)) {
        if (w > settings.length || h > settings.width) continue;
        const score = fitScore(sheet.free[0]!, w, h, fit);
        if (!best || score < best.score)
          best = { sheet, index: 0, w, h, turned, score };
      }
    }
    const chosen = best!;
    place(
      chosen.sheet,
      chosen.index,
      piece,
      chosen.w,
      chosen.h,
      chosen.turned,
      settings.kerf,
      split,
    );
  }
  return sheets;
}

const ORDERINGS: ((a: Piece, b: Piece) => number)[] = [
  (a, b) => b.length * b.width - a.length * a.width,
  (a, b) => Math.max(b.length, b.width) - Math.max(a.length, a.width),
  (a, b) => b.width - a.width || b.length - a.length,
  (a, b) => b.length - a.length || b.width - a.width,
];
const SPLITS: SplitRule[] = ["larger-leftover", "shorter-axis", "longer-axis"];
const FITS: FitRule[] = ["short-side", "area"];

function fitsAtAll(piece: Piece, settings: SheetSettings): boolean {
  return orientations(piece).some(
    ({ w, h }) => w <= settings.length && h <= settings.width,
  );
}

/**
 * Lays out one cut list group. It tries a handful of simple ways of filling
 * the sheets and keeps the one that needs the fewest sheets, then the one
 * that leaves the most on the last sheet, so the offcut is worth keeping.
 */
export function layOutGroup(
  group: CutGroup,
  settings: SheetSettings,
): GroupLayout {
  const pieces: Piece[] = [];
  const tooBig: GroupLayout["tooBig"][number][] = [];
  for (const part of group.parts) {
    part.boardIds.forEach((boardId, index) => {
      const name = part.boardNames[index]!;
      const piece = {
        boardId,
        name,
        partKey: part.key,
        length: part.length,
        width: part.width,
        grain: group.material.grain,
      };
      if (fitsAtAll(piece, settings)) pieces.push(piece);
      else tooBig.push({ boardId, name, partKey: part.key });
    });
  }

  let best: WorkingSheet[] | null = null;
  let bestLeft = -1;
  for (const order of ORDERINGS) {
    const sorted = [...pieces].sort(
      (a, b) => order(a, b) || a.boardId.localeCompare(b.boardId),
    );
    for (const split of SPLITS) {
      for (const fit of FITS) {
        const sheets = pack(sorted, settings, split, fit);
        const last = sheets[sheets.length - 1];
        const left = last
          ? settings.length * settings.width -
            last.parts.reduce((sum, p) => sum + p.w * p.h, 0)
          : 0;
        if (
          !best ||
          sheets.length < best.length ||
          (sheets.length === best.length && left > bestLeft)
        ) {
          best = sheets;
          bestLeft = left;
        }
      }
    }
  }

  const area = settings.length * settings.width;
  const sheets = (best ?? []).map(
    (sheet): LaidOutSheet => ({
      parts: sheet.parts,
      cuts: sheet.cuts.map((cut, index) => ({ ...cut, order: index + 1 })),
      used: sheet.parts.reduce((sum, p) => sum + p.w * p.h, 0) / area,
    }),
  );
  return { groupKey: group.key, sheets, tooBig };
}
