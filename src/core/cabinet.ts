import {
  boxFromCorners,
  faceIndex,
  tidyBoard,
  type Board,
  type Box,
  type FaceIndex,
} from './board';
import { THICKNESS_PRESETS, type Stock } from './materials';
import {
  cabinetSystem,
  doorCount,
  drawerDepth,
  frontHeights,
  frontRows,
  heightForFronts,
  parseOpenings,
  presetOpenings,
  type FrontPreset,
  type Opening,
} from './openings';
import { rotateBoardQuarter, rotatePointQuarter } from './transform';
import { inchFraction, mm, type Length, type UnitSystem } from './units';
import { withAxis, type Axis, type Vec3L } from './vec';

/**
 * A cabinet: a handful of sizes that a recipe turns into boards.
 *
 * The boards are never stored. They are worked out from the cabinet whenever
 * they are needed, so changing a size changes every board that depends on it,
 * and the drawing and the cut list cannot disagree with the cabinet.
 *
 * This first recipe is a frameless case with butt joints and a back applied
 * over the back edges, the plainest build for a shop with a track saw. The
 * doors and drawer fronts are full overlay, and the drawer boxes are butt
 * jointed too, with the sides running past the ends and the bottom applied
 * underneath, for side-mount slides. Other ways of building arrive with build
 * styles.
 */

export type CabinetKind = 'base' | 'wall' | 'tall';

export const CABINET_KINDS: readonly CabinetKind[] = ['base', 'wall', 'tall'];

export const CABINET_KIND_NAMES: Record<CabinetKind, string> = { base: 'Base', wall: 'Wall', tall: 'Tall' };

/** The sizes a build uses that are not the cabinet's own: stock thicknesses and standing allowances. */
export interface CabinetBuild {
  /** Thickness of the sides, bottom, top, shelves, and toe kick. */
  thickness: Length;
  /** Thickness of the doors and drawer fronts. */
  frontThickness: Length;
  backThickness: Length;
  /** How far the toe kick board sits behind the front of the cabinet. */
  toeKickSetback: Length;
  /** Width of the two strips that tie the top of a base cabinet together. */
  stretcherWidth: Length;
  /** How much narrower a loose shelf is than the opening it sits in, both sides together. */
  shelfGap: Length;
  /** How far a loose shelf stops short of the front of the cabinet. */
  shelfSetback: Length;
  /** The gap between neighboring doors and drawer fronts. Half of it shows around the outside edges. */
  reveal: Length;
  /** Thickness of the drawer box sides and ends. */
  drawerThickness: Length;
  /** Thickness of the drawer box bottoms. */
  drawerBottomThickness: Length;
  /** Room for a drawer slide on each side of a drawer box. */
  slideClearance: Length;
  /** How much shorter a drawer box is than the space behind its front. */
  drawerHeadroom: Length;
  /** The least room left behind a drawer box, in front of the back. */
  drawerBackClearance: Length;
}

/** The kinds of part in a cabinet that can be made of something other than the case. */
export type PartGroup = 'fronts' | 'drawers' | 'bottoms' | 'back';

export const PART_GROUPS: readonly PartGroup[] = ['fronts', 'drawers', 'bottoms', 'back'];

export const PART_GROUP_NAMES: Record<PartGroup, string> = {
  fronts: 'Fronts',
  drawers: 'Drawer boxes',
  bottoms: 'Drawer bottoms',
  back: 'Back',
};

/** Where the thickness of each kind of part is kept in a cabinet's build. */
const THICKNESS_KEYS = {
  case: 'thickness',
  fronts: 'frontThickness',
  drawers: 'drawerThickness',
  bottoms: 'drawerBottomThickness',
  back: 'backThickness',
} as const satisfies Record<PartGroup | 'case', keyof CabinetBuild>;

/** The thickness of one kind of part in a cabinet, or of the case. */
export function partThickness(cabinet: Cabinet, group: PartGroup | 'case'): Length {
  return cabinet.build[THICKNESS_KEYS[group]];
}

/** A cabinet with one kind of part, or the case, made of another thickness. Null when it could not be built. */
export function withPartThickness(cabinet: Cabinet, group: PartGroup | 'case', thickness: Length): Cabinet | null {
  if (!Number.isSafeInteger(thickness) || thickness <= 0) return null;
  if (partThickness(cabinet, group) === thickness) return cabinet;
  const next: Cabinet = { ...cabinet, build: { ...cabinet.build, [THICKNESS_KEYS[group]]: thickness } };
  if (next.toeKick !== 0 && next.toeKick < smallestToeKick(next.build)) return null;
  return resizeCabinet(next, {});
}

export interface Cabinet {
  id: string;
  name: string;
  kind: CabinetKind;
  /** The back left bottom corner, as seen standing in front of the cabinet. */
  position: Vec3L;
  /**
   * Quarter turns about the up axis, counterclockwise seen from above. At
   * zero the cabinet faces the front of the model, toward smaller y.
   */
  turns: 0 | 1 | 2 | 3;
  /** Outside sizes of the case. The depth includes the back and leaves out doors. */
  width: Length;
  height: Length;
  depth: Length;
  /** Height of the recess at the floor. Zero for none. */
  toeKick: Length;
  /** How many loose shelves, spaced evenly behind the tallest row of doors or open space. */
  shelves: number;
  /** The rows of the front, top to bottom. */
  openings: readonly Opening[];
  /** What the case is made of, and every part not given a material of its own. */
  materialId: string;
  /** Materials for kinds of part that differ from the case. A kind left out follows the case. */
  partMaterials: Readonly<Partial<Record<PartGroup, string>>>;
  /** Depth of the drawer boxes, or null for the longest stock slide that fits. */
  drawerDepth: Length | null;
  build: CabinetBuild;
  /** The group, cabinet, or board this cabinet sits inside. Left out, it is at the top of the model. */
  parentId?: string;
}

export interface CabinetSize {
  width: Length;
  height: Length;
  depth: Length;
}

/** The narrowest opening a case may be left with: 50 mm. */
const SMALLEST_OPENING: Length = mm(50);
/** Nothing is built bigger than this: 6 meters. */
const LARGEST_SIZE: Length = mm(6000);
const MOST_SHELVES = 30;

/** The fronts each kind of cabinet starts with. */
const USUAL_FRONT: Record<CabinetKind, FrontPreset> = { base: 'drawer-doors', wall: 'doors', tall: 'doors' };

const USUAL: Record<UnitSystem, Record<CabinetKind, CabinetSize & { toeKick: Length; shelves: number }>> = {
  imperial: {
    base: { width: inchFraction(24), height: inchFraction(34, 1, 2), depth: inchFraction(24), toeKick: inchFraction(4), shelves: 1 },
    wall: { width: inchFraction(24), height: inchFraction(30), depth: inchFraction(12), toeKick: 0, shelves: 2 },
    tall: { width: inchFraction(24), height: inchFraction(84), depth: inchFraction(24), toeKick: inchFraction(4), shelves: 4 },
  },
  metric: {
    base: { width: mm(600), height: mm(870), depth: mm(560), toeKick: mm(150), shelves: 1 },
    wall: { width: mm(600), height: mm(720), depth: mm(320), toeKick: 0, shelves: 2 },
    tall: { width: mm(600), height: mm(2100), depth: mm(560), toeKick: mm(150), shelves: 4 },
  },
};

/** How high off the floor the bottom of a wall cabinet hangs. */
const HANGING_HEIGHT: Record<UnitSystem, Length> = { imperial: inchFraction(54), metric: mm(1400) };

/** The height a new cabinet of a kind starts at: on the floor, or hung on the wall. */
export function usualElevation(kind: CabinetKind, system: UnitSystem): Length {
  return kind === 'wall' ? HANGING_HEIGHT[system] : 0;
}

export function usualSize(kind: CabinetKind, system: UnitSystem): CabinetSize {
  const { width, height, depth } = USUAL[system][kind];
  return { width, height, depth };
}

/** The standing allowances for a unit system, around a case stock of the given thickness. */
export function usualBuild(system: UnitSystem, thickness: Length): CabinetBuild {
  // The back and drawer bottoms are the second thinnest of the usual sheets: 1/4", or 6 mm.
  // Drawer boxes are the fourth: 1/2", or 12 mm.
  const backThickness = THICKNESS_PRESETS[system][1]!;
  const drawerThickness = THICKNESS_PRESETS[system][3]!;
  return system === 'imperial'
    ? {
        thickness,
        frontThickness: thickness,
        backThickness,
        toeKickSetback: inchFraction(3),
        stretcherWidth: inchFraction(4),
        shelfGap: inchFraction(0, 1, 8),
        shelfSetback: inchFraction(0, 1, 4),
        reveal: inchFraction(0, 1, 8),
        drawerThickness,
        drawerBottomThickness: backThickness,
        slideClearance: inchFraction(0, 1, 2),
        drawerHeadroom: inchFraction(1),
        drawerBackClearance: inchFraction(1),
      }
    : {
        thickness,
        frontThickness: thickness,
        backThickness,
        toeKickSetback: mm(75),
        stretcherWidth: mm(100),
        shelfGap: mm(2),
        shelfSetback: mm(6),
        reveal: mm(3),
        drawerThickness,
        drawerBottomThickness: backThickness,
        slideClearance: mm(13),
        drawerHeadroom: mm(25),
        drawerBackClearance: mm(25),
      };
}

/** A new cabinet of the usual size for its kind, made of the stock picked for new work. */
export function createCabinet(
  id: string,
  name: string,
  kind: CabinetKind,
  system: UnitSystem,
  stock: Stock,
  position: Vec3L = [0, 0, 0],
): Cabinet {
  const usual = USUAL[system][kind];
  const build = usualBuild(system, stock.thickness);
  const cabinet: Cabinet = {
    id,
    name,
    kind,
    position,
    turns: 0,
    width: usual.width,
    height: usual.height,
    depth: usual.depth,
    toeKick: usual.toeKick === 0 ? 0 : Math.max(usual.toeKick, smallestToeKick(build)),
    shelves: usual.shelves,
    openings: presetOpenings(USUAL_FRONT[kind], system),
    materialId: stock.materialId,
    partMaterials: {},
    drawerDepth: null,
    build,
  };
  // Stock far from the usual can leave the usual sizes too small. Grow them just enough.
  const least = smallestSize(cabinet);
  return {
    ...cabinet,
    width: Math.max(cabinet.width, least.width),
    height: Math.max(cabinet.height, least.height),
    depth: Math.max(cabinet.depth, least.depth),
  };
}

/** A toe kick is either left out or at least this tall, so its board is never thinner than it is tall. */
export function smallestToeKick(build: CabinetBuild): Length {
  return Math.max(mm(25), build.thickness);
}

/** The smallest outside sizes a cabinet can be built at. */
export function smallestSize(cabinet: Cabinet): CabinetSize {
  const { thickness, backThickness } = cabinet.build;
  return {
    width: 2 * thickness + SMALLEST_OPENING,
    height: Math.max(cabinet.toeKick + 2 * thickness + SMALLEST_OPENING, heightForFronts(cabinet)),
    depth: backThickness + SMALLEST_OPENING,
  };
}

/** The tallest toe kick that still leaves room for the case above it. */
export function tallestToeKick(cabinet: Cabinet): Length {
  return cabinet.height - 2 * cabinet.build.thickness - SMALLEST_OPENING;
}

/**
 * The stretch of the inside of the case that holds the loose shelves: behind
 * the tallest row of doors or open space, the lowest one if several tie. Null
 * when every row is a drawer.
 */
function shelfSpace(cabinet: Cabinet): { low: Length; high: Length } | null {
  const rows = frontRows(cabinet);
  if (rows.length === 0) {
    return { low: cabinet.toeKick + cabinet.build.thickness, high: cabinet.height - cabinet.build.thickness };
  }
  let best: { low: Length; high: Length } | null = null;
  for (const row of rows) {
    if (row.opening.kind === 'drawer') continue;
    if (!best || row.insideHigh - row.insideLow >= best.high - best.low) best = { low: row.insideLow, high: row.insideHigh };
  }
  return best;
}

/** The most loose shelves that fit with a usable gap between them. */
export function mostShelves(cabinet: Cabinet): number {
  const space = shelfSpace(cabinet);
  if (!space) return 0;
  const each = cabinet.build.thickness + SMALLEST_OPENING;
  const count = Math.floor((space.high - space.low - SMALLEST_OPENING) / each);
  return Math.max(0, Math.min(MOST_SHELVES, count));
}

/**
 * A cabinet with some of its sizes changed, or null when the result could not
 * be built: too small for its own boards, or too big to be a cabinet.
 */
export function resizeCabinet(
  cabinet: Cabinet,
  change: Partial<CabinetSize & { toeKick: Length; shelves: number }>,
): Cabinet | null {
  const next: Cabinet = { ...cabinet, ...change };
  for (const value of [next.width, next.height, next.depth, next.toeKick, next.shelves]) {
    if (!Number.isSafeInteger(value) || value < 0) return null;
  }
  if (next.toeKick !== 0 && next.toeKick < smallestToeKick(next.build)) return null;
  const least = smallestSize(next);
  if (next.width < least.width || next.height < least.height || next.depth < least.depth) return null;
  if (Math.max(next.width, next.height, next.depth) > LARGEST_SIZE) return null;
  if (!frontHeights(next)) return null;
  // A cabinet made shorter keeps as many of its shelves as still fit.
  const shelves = Math.min(next.shelves, mostShelves(next));
  if (change.shelves !== undefined && shelves !== change.shelves) return null;
  return { ...next, shelves };
}

/**
 * A cabinet with new rows on its front, or null when they do not fit. It
 * keeps as many shelves as still fit behind them.
 */
export function changeOpenings(cabinet: Cabinet, openings: readonly Opening[]): Cabinet | null {
  if (openings.length === 0) return null;
  for (const row of openings) {
    if (row.height !== null && (!Number.isSafeInteger(row.height) || row.height <= 0)) return null;
  }
  const next: Cabinet = { ...cabinet, openings };
  if (!frontHeights(next)) return null;
  return { ...next, shelves: Math.min(next.shelves, mostShelves(next)) };
}

const FRONT: FaceIndex = faceIndex(1, -1);
/** Every narrow edge of a board facing forward: left, right, bottom, and top. */
const ALL_AROUND: readonly FaceIndex[] = [faceIndex(0, -1), faceIndex(0, 1), faceIndex(2, -1), faceIndex(2, 1)];

interface Part {
  key: string;
  name: string;
  min: Vec3L;
  size: Vec3L;
  thicknessAxis: Axis;
  /** Which way the grain runs, before the cabinet is turned. */
  grain: Axis;
  /** The banded edges, before the cabinet is turned. */
  banding: readonly FaceIndex[];
  /** The kind of part, when it can have a material of its own. */
  group?: PartGroup;
}

/** The boards of a cabinet standing at the origin, unturned: x to the right, y toward the back, z up. */
function parts(cabinet: Cabinet): Part[] {
  const { width, height, depth, toeKick } = cabinet;
  const { thickness: t, backThickness, toeKickSetback, stretcherWidth, shelfGap, shelfSetback, reveal } = cabinet.build;
  const inner = width - 2 * t;
  /** Depth of the case without its back. */
  const caseDepth = depth - backThickness;
  const front = -depth;
  const top = height - t;
  const list: Part[] = [];

  const add = (
    key: string,
    name: string,
    min: Vec3L,
    size: Vec3L,
    thicknessAxis: Axis,
    grain: Axis,
    banded: boolean | readonly FaceIndex[],
    group?: PartGroup,
  ) => {
    const banding = banded === true ? [FRONT] : banded === false ? [] : banded;
    if (size[0] > 0 && size[1] > 0 && size[2] > 0) list.push({ key, name, min, size, thicknessAxis, grain, banding, group });
  };

  add('side-left', 'Side', [0, front, 0], [t, caseDepth, height], 0, 2, true);
  add('side-right', 'Side', [width - t, front, 0], [t, caseDepth, height], 0, 2, true);
  add('bottom', 'Bottom', [t, front, toeKick], [inner, caseDepth, t], 2, 0, true);

  // A base cabinet is tied together at the top by two strips, since a countertop covers it.
  // Other cabinets, and base cabinets too shallow for two strips, get a full top.
  if (cabinet.kind === 'base' && caseDepth > 2 * stretcherWidth) {
    add('stretcher-front', 'Stretcher', [t, front, top], [inner, stretcherWidth, t], 2, 0, true);
    add('stretcher-back', 'Stretcher', [t, -backThickness - stretcherWidth, top], [inner, stretcherWidth, t], 2, 0, false);
  } else {
    add('top', 'Top', [t, front, top], [inner, caseDepth, t], 2, 0, true);
  }

  add('back', 'Back', [0, -backThickness, toeKick], [width, backThickness, height - toeKick], 1, 2, false, 'back');

  if (toeKick > 0) {
    // In a cabinet too shallow for the setback, the toe kick sits flush with the front.
    const setback = toeKickSetback + t <= caseDepth ? toeKickSetback : 0;
    add('toe-kick', 'Toe kick', [t, front + setback, 0], [inner, t, toeKick], 1, 0, false);
  }

  const space = shelfSpace(cabinet);
  const count = space ? Math.min(cabinet.shelves, mostShelves(cabinet)) : 0;
  const floor = space?.low ?? 0;
  const open = (space ? space.high - space.low : 0) - count * t;
  for (let index = 1; index <= count; index += 1) {
    // Equal openings between the bottom, each shelf, and the top.
    const z = floor + Math.round((open * index) / (count + 1)) + (index - 1) * t;
    add(
      `shelf-${index}`,
      'Shelf',
      [t + Math.round(shelfGap / 2), front + shelfSetback, z],
      [inner - shelfGap, caseDepth - shelfSetback, t],
      2,
      0,
      true,
    );
  }

  // Doors and drawer fronts hang in front of the case, covering it but for half a reveal all round.
  const half = Math.round(reveal / 2);
  const ft = cabinet.build.frontThickness;
  const faceFront = front - ft;
  const { drawerThickness: dt, drawerBottomThickness: bt, slideClearance, drawerHeadroom } = cabinet.build;
  const boxWidth = inner - 2 * slideClearance;
  const boxDepth = drawerDepth(cabinet);
  frontRows(cabinet).forEach((row, index) => {
    const n = index + 1;
    const height = row.high - row.low;
    if (row.opening.kind === 'doors') {
      const span = width - 2 * half;
      if (doorCount(row.opening, cabinet) === 1) {
        add(`door-${n}`, 'Door', [half, faceFront, row.low], [span, ft, height], 1, 2, ALL_AROUND, 'fronts');
      } else {
        const left = Math.floor((span - reveal) / 2);
        add(`door-${n}-left`, 'Door', [half, faceFront, row.low], [left, ft, height], 1, 2, ALL_AROUND, 'fronts');
        add(`door-${n}-right`, 'Door', [half + left + reveal, faceFront, row.low], [span - reveal - left, ft, height], 1, 2, ALL_AROUND, 'fronts');
      }
    } else if (row.opening.kind === 'drawer') {
      add(`drawer-${n}-front`, 'Drawer front', [half, faceFront, row.low], [width - 2 * half, ft, height], 1, 0, ALL_AROUND, 'fronts');
      // The box sits centered in the space behind its front, with slide room each side.
      const boxHeight = row.insideHigh - row.insideLow - drawerHeadroom;
      if (boxHeight <= bt || boxWidth <= 2 * dt) return;
      const x = t + slideClearance;
      const z = row.insideLow + Math.round(drawerHeadroom / 2);
      const wall = boxHeight - bt;
      add(`drawer-${n}-bottom`, 'Drawer bottom', [x, front, z], [boxWidth, boxDepth, bt], 2, 1, false, 'bottoms');
      add(`drawer-${n}-side-left`, 'Drawer side', [x, front, z + bt], [dt, boxDepth, wall], 0, 1, false, 'drawers');
      add(`drawer-${n}-side-right`, 'Drawer side', [x + boxWidth - dt, front, z + bt], [dt, boxDepth, wall], 0, 1, false, 'drawers');
      add(`drawer-${n}-end-front`, 'Drawer end', [x + dt, front, z + bt], [boxWidth - 2 * dt, dt, wall], 1, 0, false, 'drawers');
      add(`drawer-${n}-end-back`, 'Drawer end', [x + dt, front + boxDepth - dt, z + bt], [boxWidth - 2 * dt, dt, wall], 1, 0, false, 'drawers');
    }
  });
  return list;
}

/** The way a cabinet faces, in the model: an axis and which way along it. */
export function cabinetFacing(cabinet: Cabinet): { axis: Axis; sign: 1 | -1 } {
  const front = rotatePointQuarter([0, -1, 0], [0, 0, 0], 2, cabinet.turns);
  const axis: Axis = front[0] !== 0 ? 0 : 1;
  return { axis, sign: front[axis]! > 0 ? 1 : -1 };
}

/** True for a door or drawer front: the boards that can be hidden to see into a cabinet. */
export function isFrontBoard(board: Board): boolean {
  if (board.cabinetId === undefined) return false;
  const key = board.id.slice(board.cabinetId.length + 1);
  return key.startsWith('door-') || /^drawer-\d+-front$/.test(key);
}

const boardCache = new WeakMap<Cabinet, readonly Board[]>();

/** The id of the cabinet a board id belongs to, or the id itself for a board that stands alone. */
export function ownerId(boardId: string): string {
  const slash = boardId.indexOf('/');
  return slash < 0 ? boardId : boardId.slice(0, slash);
}

/** The boards a cabinet is made of, where it stands. The same cabinet always gives the very same boards. */
export function cabinetBoards(cabinet: Cabinet): readonly Board[] {
  const cached = boardCache.get(cabinet);
  if (cached) return cached;
  const { position, turns, materialId, partMaterials } = cabinet;
  const boards = parts(cabinet).map((part) => {
    const placed: Board = {
      id: `${cabinet.id}/${part.key}`,
      name: part.name,
      min: [position[0] + part.min[0], position[1] + part.min[1], position[2] + part.min[2]],
      size: part.size,
      thicknessAxis: part.thicknessAxis,
      materialId: (part.group && partMaterials[part.group]) ?? materialId,
      grain: part.grain,
      banding: part.banding.length > 0 ? part.banding : undefined,
      cabinetId: cabinet.id,
    };
    return turns === 0 ? tidyBoard(placed) : rotateBoardQuarter(placed, position, 2, turns);
  });
  boardCache.set(cabinet, boards);
  return boards;
}

/** The box around a cabinet, where it stands. */
export function cabinetBox(cabinet: Cabinet): Box {
  const { position, turns, width, height, depth } = cabinet;
  const far: Vec3L = [position[0] + width, position[1] - depth, position[2] + height];
  return boxFromCorners(position, rotatePointQuarter(far, position, 2, turns));
}

/** The same cabinet, sized and placed to fill a box. The box must be the right way round for how it is turned. */
function cabinetInBox(cabinet: Cabinet, box: Box): Cabinet {
  // Where the cabinet's right and its front point, in the model.
  const right = rotatePointQuarter([1, 0, 0], [0, 0, 0], 2, cabinet.turns);
  const front = rotatePointQuarter([0, -1, 0], [0, 0, 0], 2, cabinet.turns);
  const sideways = cabinet.turns % 2 === 1;
  // The cabinet grows away from its back left corner, so that corner is at the low end of an axis it grows up.
  const corner = (axis: 0 | 1) =>
    right[axis] + front[axis] > 0 ? box.min[axis] : box.min[axis] + box.size[axis];
  return {
    ...cabinet,
    position: [corner(0), corner(1), box.min[2]],
    width: box.size[sideways ? 1 : 0],
    depth: box.size[sideways ? 0 : 1],
    height: box.size[2],
  };
}

/** The smallest a cabinet can be along one axis of the model. */
export function smallestAlong(cabinet: Cabinet, axis: Axis): Length {
  const least = smallestSize(cabinet);
  if (axis === 2) return least.height;
  const sideways = cabinet.turns % 2 === 1;
  return (axis === 0) !== sideways ? least.width : least.depth;
}

/**
 * Moves one outside face of a cabinet outward by a distance, or inward when
 * it is negative. The opposite face stays put, and the cabinet never gets
 * smaller than it can be built.
 */
export function pullCabinet(cabinet: Cabinet, axis: Axis, sign: 1 | -1, distance: Length): Cabinet {
  const box = cabinetBox(cabinet);
  const size = Math.min(Math.max(box.size[axis] + distance, smallestAlong(cabinet, axis)), LARGEST_SIZE);
  const min = sign > 0 ? box.min[axis] : box.min[axis] + box.size[axis] - size;
  const next = cabinetInBox(cabinet, { min: withAxis(box.min, axis, min), size: withAxis(box.size, axis, size) });
  return { ...next, shelves: Math.min(next.shelves, mostShelves(next)) };
}

export function moveCabinet(cabinet: Cabinet, delta: Vec3L): Cabinet {
  const { position } = cabinet;
  return { ...cabinet, position: [position[0] + delta[0], position[1] + delta[1], position[2] + delta[2]] };
}

/** Turns a cabinet about an upright line through a point, in quarter turns. */
export function turnCabinet(cabinet: Cabinet, pivot: Vec3L, turns: number): Cabinet {
  return {
    ...cabinet,
    position: rotatePointQuarter(cabinet.position, pivot, 2, turns),
    turns: ((((cabinet.turns + turns) % 4) + 4) % 4) as Cabinet['turns'],
  };
}

/** "Base 1", "Base 2", and so on, never reusing a number still in the model. */
export function nextCabinetName(cabinets: readonly Cabinet[], kind: CabinetKind): string {
  const label = CABINET_KIND_NAMES[kind];
  let highest = 0;
  for (const cabinet of cabinets) {
    const match = new RegExp(`^${label} (\\d+)$`).exec(cabinet.name);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return `${label} ${highest + 1}`;
}

/** True for a name the app gave, as opposed to one typed by hand. */
export function isUsualCabinetName(cabinet: Cabinet): boolean {
  return new RegExp(`^${CABINET_KIND_NAMES[cabinet.kind]} \\d+$`).test(cabinet.name);
}

function isLength(value: unknown, least: number): value is Length {
  return Number.isSafeInteger(value) && (value as number) >= least;
}

function parsePartMaterials(value: unknown, materialIds: ReadonlySet<string>): Partial<Record<PartGroup, string>> {
  const result: Partial<Record<PartGroup, string>> = {};
  if (!value || typeof value !== 'object') return result;
  const raw = value as Record<string, unknown>;
  for (const group of PART_GROUPS) {
    const id = raw[group];
    // A material that is gone falls back to the case.
    if (typeof id === 'string' && materialIds.has(id)) result[group] = id;
  }
  return result;
}

/** A cabinet with one kind of part made of another material, or of the case again when null. */
export function withPartMaterial(cabinet: Cabinet, group: PartGroup, materialId: string | null): Cabinet {
  const current = cabinet.partMaterials[group] ?? null;
  const next = materialId === cabinet.materialId ? null : materialId;
  if (current === next) return cabinet;
  const partMaterials = { ...cabinet.partMaterials };
  if (next === null) delete partMaterials[group];
  else partMaterials[group] = next;
  return { ...cabinet, partMaterials };
}

/** The outside width of the drawer boxes: the opening less the room for slides on each side. */
export function drawerWidth(cabinet: Cabinet): Length {
  return cabinet.width - 2 * cabinet.build.thickness - 2 * cabinet.build.slideClearance;
}

/**
 * A cabinet with its drawer boxes resized, or null when they would not fit.
 * A width sets the room left for slides each side, so the boxes keep that
 * room when the cabinet changes width. A null depth goes back to the longest
 * stock slide that fits.
 */
export function resizeDrawers(cabinet: Cabinet, change: { width?: Length; depth?: Length | null }): Cabinet | null {
  let next = cabinet;
  if (change.width !== undefined) {
    const opening = cabinet.width - 2 * cabinet.build.thickness;
    const room = opening - change.width;
    if (!Number.isSafeInteger(change.width) || room < 0) return null;
    if (change.width < 2 * cabinet.build.drawerThickness + SMALLEST_OPENING) return null;
    next = { ...next, build: { ...next.build, slideClearance: Math.round(room / 2) } };
  }
  if (change.depth !== undefined) {
    const depth = change.depth;
    if (depth !== null) {
      if (!Number.isSafeInteger(depth) || depth < 2 * cabinet.build.drawerThickness + SMALLEST_OPENING) return null;
      if (depth > cabinet.depth - cabinet.build.backThickness) return null;
    }
    next = { ...next, drawerDepth: depth };
  }
  return next;
}

/** Checks a saved cabinet. Returns null for anything that could not be built. */
export function parseCabinet(value: unknown, materialIds: ReadonlySet<string>, fallbackMaterialId: string): Cabinet | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== 'string' || raw.id.includes('/') || typeof raw.name !== 'string') return null;
  const kind = CABINET_KINDS.find((candidate) => candidate === raw.kind);
  if (!kind) return null;
  const position = raw.position;
  if (!Array.isArray(position) || position.length !== 3 || !position.every((n) => Number.isSafeInteger(n))) return null;
  if (raw.turns !== 0 && raw.turns !== 1 && raw.turns !== 2 && raw.turns !== 3) return null;
  const build = raw.build as Record<string, unknown> | null;
  if (!build || typeof build !== 'object') return null;
  if (!isLength(build.thickness, 1) || !isLength(build.backThickness, 1)) return null;
  if (!isLength(build.toeKickSetback, 0) || !isLength(build.stretcherWidth, 1)) return null;
  if (!isLength(build.shelfGap, 0) || !isLength(build.shelfSetback, 0)) return null;
  if (!isLength(raw.width, 1) || !isLength(raw.height, 1) || !isLength(raw.depth, 1)) return null;
  if (!isLength(raw.toeKick, 0) || !isLength(raw.shelves, 0)) return null;
  // Cabinets saved before fronts existed are open, and take the usual allowances for drawers.
  const usual = usualBuild(cabinetSystem({ build: { thickness: build.thickness } as CabinetBuild }), build.thickness);
  const allowance = (key: keyof CabinetBuild, least: number) => (isLength(build[key], least) ? build[key] : usual[key]);
  const openings = raw.openings === undefined ? presetOpenings('open', 'imperial') : parseOpenings(raw.openings);
  if (!openings) return null;

  const cabinet: Cabinet = {
    id: raw.id,
    name: raw.name,
    kind,
    position: [position[0] as Length, position[1] as Length, position[2] as Length],
    turns: raw.turns,
    width: raw.width,
    height: raw.height,
    depth: raw.depth,
    toeKick: raw.toeKick,
    shelves: raw.shelves,
    materialId: typeof raw.materialId === 'string' && materialIds.has(raw.materialId) ? raw.materialId : fallbackMaterialId,
    partMaterials: parsePartMaterials(raw.partMaterials, materialIds),
    drawerDepth: isLength(raw.drawerDepth, 1) ? raw.drawerDepth : null,
    build: {
      thickness: build.thickness,
      backThickness: build.backThickness,
      toeKickSetback: build.toeKickSetback,
      stretcherWidth: build.stretcherWidth,
      shelfGap: build.shelfGap,
      shelfSetback: build.shelfSetback,
      frontThickness: allowance('frontThickness', 1),
      reveal: allowance('reveal', 0),
      drawerThickness: allowance('drawerThickness', 1),
      drawerBottomThickness: allowance('drawerBottomThickness', 1),
      slideClearance: allowance('slideClearance', 0),
      drawerHeadroom: allowance('drawerHeadroom', 0),
      drawerBackClearance: allowance('drawerBackClearance', 0),
    },
    openings,
  };
  // Run the sizes through the same checks as a size typed in the app.
  return resizeCabinet(cabinet, { shelves: Math.min(cabinet.shelves, mostShelves(cabinet)) });
}
