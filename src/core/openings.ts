import type { Cabinet } from './cabinet';
import { inchFraction, mm, type Length, type UnitSystem } from './units';

/**
 * The front of a cabinet: a stack of rows from top to bottom, each one a
 * pair of doors, a single door, a drawer, or left open.
 *
 * The fronts are full overlay on a frameless case. Together they cover the
 * whole face of the case, less a small reveal: half of it around the outside,
 * so two cabinets side by side show one full reveal between them, and a full
 * reveal between neighboring fronts.
 */

export type OpeningKind = 'doors' | 'drawer' | 'open';

export const OPENING_KINDS: readonly OpeningKind[] = ['doors', 'drawer', 'open'];

export const OPENING_KIND_NAMES: Record<OpeningKind, string> = { doors: 'Doors', drawer: 'Drawer', open: 'Open' };

/** How many doors a row of doors has. Auto is a pair on a wide cabinet and one door on a narrow one. */
export type DoorCount = 'auto' | 1 | 2;

export interface Opening {
  kind: OpeningKind;
  /**
   * Height of the front, from its bottom edge to its top edge. Null shares
   * whatever height is left equally with the other rows left unset.
   */
  height: Length | null;
  doors: DoorCount;
}

/** One row of the front, laid out on a cabinet standing at the origin. */
export interface FrontRow {
  opening: Opening;
  /** Bottom and top edges of the front. */
  low: Length;
  high: Length;
  /** The part of the inside of the case behind this row, from the bottom panel up to the top. */
  insideLow: Length;
  insideHigh: Length;
}

/** No front is ever made shorter than this: 50 mm. */
export const SMALLEST_FRONT: Length = mm(50);
export const MOST_OPENINGS = 8;

/** A cabinet wider than this gets a pair of doors when its door count is auto. */
const WIDEST_SINGLE_DOOR: Record<UnitSystem, Length> = { imperial: inchFraction(24), metric: mm(600) };

/** Drawer slide lengths sold in stores, shortest first. */
const SLIDE_LENGTHS: Record<UnitSystem, readonly Length[]> = {
  imperial: [10, 12, 14, 16, 18, 20, 22, 24, 26, 28].map((inches) => inchFraction(inches)),
  metric: [250, 300, 350, 400, 450, 500, 550, 600, 650, 700].map((millimeters) => mm(millimeters)),
};

/** The usual height of a top drawer front: 6", or 150 mm. */
const TOP_DRAWER: Record<UnitSystem, Length> = { imperial: inchFraction(6), metric: mm(150) };

const opening = (kind: OpeningKind, height: Length | null = null): Opening => ({ kind, height, doors: 'auto' });

export type FrontPreset = 'doors' | 'drawer-doors' | 'three-drawers' | 'four-drawers' | 'open';

export const FRONT_PRESETS: readonly { id: FrontPreset; label: string }[] = [
  { id: 'doors', label: 'Doors' },
  { id: 'drawer-doors', label: 'Drawer over doors' },
  { id: 'three-drawers', label: 'Three drawers' },
  { id: 'four-drawers', label: 'Four drawers' },
  { id: 'open', label: 'Open' },
];

/** The rows a preset starts with. */
export function presetOpenings(preset: FrontPreset, system: UnitSystem): Opening[] {
  const top = TOP_DRAWER[system];
  switch (preset) {
    case 'doors':
      return [opening('doors')];
    case 'drawer-doors':
      return [opening('drawer', top), opening('doors')];
    case 'three-drawers':
      return [opening('drawer', top), opening('drawer'), opening('drawer')];
    case 'four-drawers':
      return [opening('drawer'), opening('drawer'), opening('drawer'), opening('drawer')];
    case 'open':
      return [opening('open')];
  }
}

/** Which preset a list of rows is, if it is one. */
export function matchingPreset(openings: readonly Opening[], system: UnitSystem): FrontPreset | null {
  const same = (a: Opening, b: Opening) => a.kind === b.kind && a.height === b.height && a.doors === b.doors;
  return (
    FRONT_PRESETS.find(({ id }) => {
      const preset = presetOpenings(id, system);
      return preset.length === openings.length && preset.every((row, index) => same(row, openings[index]!));
    })?.id ?? null
  );
}

/** A guess at the unit system a cabinet was built in, from its case thickness. */
export function cabinetSystem(cabinet: Pick<Cabinet, 'build'>): UnitSystem {
  return cabinet.build.thickness % inchFraction(0, 1, 64) === 0 ? 'imperial' : 'metric';
}

/** Where the fronts start and stop, top to bottom, before any are laid out. */
function frontSpan(cabinet: Cabinet): { low: Length; high: Length } {
  const half = Math.round(cabinet.build.reveal / 2);
  return { low: cabinet.toeKick + half, high: cabinet.height - half };
}

/** The total height the fronts share: the span less a reveal between each pair of rows. */
function sharedHeight(cabinet: Cabinet): Length {
  const { low, high } = frontSpan(cabinet);
  return high - low - (cabinet.openings.length - 1) * cabinet.build.reveal;
}

/**
 * The height each row's front gets, top to bottom, or null when the rows do
 * not fit. Rows left unset share what the others leave. When every row is
 * set, the bottom one takes what is left over.
 */
export function frontHeights(cabinet: Cabinet): Length[] | null {
  const { openings } = cabinet;
  if (openings.length === 0) return null;
  const free = openings.map((row, index) => row.height === null || (index === openings.length - 1 && openings.every((r) => r.height !== null)));
  const freeCount = free.filter(Boolean).length;
  const fixed = openings.reduce((sum, row, index) => (free[index] ? sum : sum + row.height!), 0);
  const left = sharedHeight(cabinet) - fixed;
  if (left < freeCount * SMALLEST_FRONT) return null;
  const each = Math.floor(left / freeCount);
  let extra = left - each * freeCount;
  const heights = openings.map((row, index) => {
    if (!free[index]) return row.height!;
    // The odd nanometers go to the topmost free rows, so the sizes add up exactly.
    const height = each + (extra > 0 ? 1 : 0);
    if (extra > 0) extra -= 1;
    return height;
  });
  return heights.every((height) => height >= SMALLEST_FRONT) ? heights : null;
}

/** The least height a case needs for its fronts, counting the toe kick. */
export function heightForFronts(cabinet: Cabinet): Length {
  const { openings } = cabinet;
  const fixedRows = openings.filter((row) => row.height !== null);
  const allFixed = fixedRows.length === openings.length;
  // When every row is set, the bottom one stretches, so it only needs the smallest front.
  const fixed = fixedRows.reduce((sum, row, index) => sum + (allFixed && index === fixedRows.length - 1 ? SMALLEST_FRONT : row.height!), 0);
  const freeCount = allFixed ? 1 : openings.length - fixedRows.length;
  return cabinet.toeKick + 2 * Math.round(cabinet.build.reveal / 2) + (openings.length - 1) * cabinet.build.reveal + fixed + freeCount * SMALLEST_FRONT;
}

/** The rows of a cabinet's front, top to bottom, laid out on the cabinet unturned at the origin. Empty when they do not fit. */
export function frontRows(cabinet: Cabinet): FrontRow[] {
  const heights = frontHeights(cabinet);
  if (!heights) return [];
  const { reveal, thickness } = cabinet.build;
  const floor = cabinet.toeKick + thickness;
  const ceiling = cabinet.height - thickness;
  const clamp = (z: Length) => Math.min(Math.max(z, floor), ceiling);
  const rows: FrontRow[] = [];
  let high = frontSpan(cabinet).high;
  heights.forEach((height, index) => {
    const low = high - height;
    rows.push({ opening: cabinet.openings[index]!, low, high, insideLow: floor, insideHigh: ceiling });
    high = low - reveal;
  });
  // The inside of the case is shared out at the middle of each reveal between rows.
  for (let index = 0; index < rows.length - 1; index += 1) {
    const split = clamp(Math.round((rows[index]!.low + rows[index + 1]!.high) / 2));
    rows[index] = { ...rows[index]!, insideLow: split };
    rows[index + 1] = { ...rows[index + 1]!, insideHigh: split };
  }
  return rows;
}

/** How many doors a row of doors gets on a cabinet of this width. */
export function doorCount(opening: Opening, cabinet: Cabinet): 1 | 2 {
  if (opening.doors !== 'auto') return opening.doors;
  return cabinet.width > WIDEST_SINGLE_DOOR[cabinetSystem(cabinet)] ? 2 : 1;
}

/**
 * The length of drawer slide a cabinet takes: the longest stock length that
 * fits inside the case with room to spare at the back. Null when even the
 * shortest is too long, and the drawer boxes are then made as deep as fits.
 */
export function slideLength(cabinet: Cabinet): Length | null {
  const room = cabinet.depth - cabinet.build.backThickness - cabinet.build.drawerBackClearance;
  const fitting = SLIDE_LENGTHS[cabinetSystem(cabinet)].filter((length) => length <= room);
  return fitting.length > 0 ? fitting[fitting.length - 1]! : null;
}

/**
 * The depth of the drawer boxes in a cabinet: the depth set by hand, never
 * deeper than the case, or else the longest stock slide that fits.
 */
export function drawerDepth(cabinet: Cabinet): Length {
  const inside = cabinet.depth - cabinet.build.backThickness;
  if (cabinet.drawerDepth !== null) return Math.min(cabinet.drawerDepth, inside);
  return slideLength(cabinet) ?? inside - cabinet.build.drawerBackClearance;
}

function isLength(value: unknown): value is Length {
  return Number.isSafeInteger(value) && (value as number) > 0;
}

/** Checks saved rows. Null for anything that is not a list of rows. */
export function parseOpenings(value: unknown): Opening[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MOST_OPENINGS) return null;
  const rows: Opening[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') return null;
    const raw = entry as Record<string, unknown>;
    const kind = OPENING_KINDS.find((candidate) => candidate === raw.kind);
    if (!kind) return null;
    if (raw.height !== null && !isLength(raw.height)) return null;
    const doors = raw.doors === 1 || raw.doors === 2 ? raw.doors : 'auto';
    rows.push({ kind, height: raw.height, doors });
  }
  return rows;
}
