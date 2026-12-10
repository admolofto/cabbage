import { faceAxis, grainAxis, type Board } from './board';
import { ownerId } from './cabinet';
import { modelBoards, type CabbageDocument } from './document';
import { ancestorsOf, childrenOf, treeItem, treeItemKind } from './groups';
import { SHEET_SIZE, allMaterials, findMaterial, type Material } from './materials';
import { formatLength, toInches, toMm, type Length, type UnitSettings } from './units';
import { otherAxes } from './vec';

/**
 * The cut list: every board in the model as a part to cut, grouped by what it
 * is cut from. It is worked out fresh from the boards each time, so it can
 * never fall out of step with the model.
 */

/** One board as a part: its size the way a cut list states it. */
export interface PartSize {
  /** The side that runs with the grain. Without grain, the longer side. */
  length: Length;
  width: Length;
  thickness: Length;
  /** How many of the two edges that run the length are banded. */
  bandedLengthEdges: number;
  /** How many of the two edges that run the width are banded. */
  bandedWidthEdges: number;
}

/** A line of the cut list: identical parts, counted. */
export interface CutPart extends PartSize {
  /** Stable for as long as the size, material, and banding stay the same. */
  key: string;
  quantity: number;
  /** The different names the boards on this line carry, in the order first met. */
  names: readonly string[];
  boardIds: readonly string[];
  /** The name of each board, in the same order as `boardIds`. */
  boardNames: readonly string[];
  /** What selecting this line selects: each board that stands alone, and each cabinet the others belong to. */
  ownerIds: readonly string[];
  /** True when every board on the line stands alone, so the line can be renamed. Cabinets name their own boards. */
  renamable: boolean;
  /** True when the part is bigger than a full sheet of its material. */
  oversize: boolean;
}

/** The parts cut from one material at one thickness. */
export interface CutGroup {
  key: string;
  material: Material;
  thickness: Length;
  parts: readonly CutPart[];
  /** How many pieces in all, counting repeats. */
  pieces: number;
  /** Face area of all the pieces, in square millimeters. */
  area: number;
  /** The fewest full sheets the area could come out of. Zero for lumber. */
  sheetsAtLeast: number;
  /** Total length of edge banding. */
  banding: Length;
}

/** The size of one board as a part, given whether its material has grain. */
export function partSize(board: Board, grain: boolean): PartSize {
  const [u, v] = otherAxes(board.thicknessAxis);
  const longer = board.size[u] >= board.size[v] ? u : v;
  const lengthAxis = grain ? grainAxis(board) : longer;
  const widthAxis = lengthAxis === u ? v : u;
  let bandedLengthEdges = 0;
  let bandedWidthEdges = 0;
  for (const face of board.banding ?? []) {
    // An edge that faces across the width runs the length of the part.
    if (faceAxis(face) === widthAxis) bandedLengthEdges += 1;
    else if (faceAxis(face) === lengthAxis) bandedWidthEdges += 1;
  }
  return {
    length: board.size[lengthAxis],
    width: board.size[widthAxis],
    thickness: board.size[board.thicknessAxis],
    bandedLengthEdges,
    bandedWidthEdges,
  };
}

function fitsOnSheet(part: PartSize, grain: boolean): boolean {
  const [short, long] = SHEET_SIZE;
  const withGrain = part.length <= long && part.width <= short;
  // Without grain a part can be turned on the sheet.
  return withGrain || (!grain && part.length <= short && part.width <= long);
}

/** The cut list for the whole model, or for just the boards given. */
export function buildCutList(document: CabbageDocument, boards: readonly Board[] = modelBoards(document)): CutGroup[] {
  const order = allMaterials(document.materials).map((material) => material.id);
  const groups = new Map<string, { material: Material; thickness: Length; parts: Map<string, CutPart> }>();

  for (const board of boards) {
    const material = findMaterial(document.materials, board.materialId);
    const size = partSize(board, material.grain);
    const groupKey = `${material.id}|${size.thickness}`;
    let group = groups.get(groupKey);
    if (!group) {
      group = { material, thickness: size.thickness, parts: new Map() };
      groups.set(groupKey, group);
    }
    const key = `${groupKey}|${size.length}|${size.width}|${size.bandedLengthEdges}|${size.bandedWidthEdges}`;
    const part = group.parts.get(key);
    if (part) {
      group.parts.set(key, {
        ...part,
        quantity: part.quantity + 1,
        names: part.names.includes(board.name) ? part.names : [...part.names, board.name],
        boardIds: [...part.boardIds, board.id],
        boardNames: [...part.boardNames, board.name],
        ownerIds: part.ownerIds.includes(ownerId(board.id)) ? part.ownerIds : [...part.ownerIds, ownerId(board.id)],
        renamable: part.renamable && board.cabinetId === undefined,
      });
    } else {
      group.parts.set(key, {
        ...size,
        key,
        quantity: 1,
        names: [board.name],
        boardIds: [board.id],
        boardNames: [board.name],
        ownerIds: [ownerId(board.id)],
        renamable: board.cabinetId === undefined,
        oversize: material.kind === 'sheet' && !fitsOnSheet(size, material.grain),
      });
    }
  }

  const sheetArea = toMm(SHEET_SIZE[0]) * toMm(SHEET_SIZE[1]);
  return [...groups.entries()]
    .map(([key, { material, thickness, parts }]): CutGroup => {
      // Biggest parts first, the order they are usually cut in.
      const sorted = [...parts.values()].sort(
        (a, b) => b.length - a.length || b.width - a.width || a.names[0]!.localeCompare(b.names[0]!),
      );
      let pieces = 0;
      let area = 0;
      let banding = 0;
      for (const part of sorted) {
        pieces += part.quantity;
        area += part.quantity * toMm(part.length) * toMm(part.width);
        banding += part.quantity * (part.bandedLengthEdges * part.length + part.bandedWidthEdges * part.width);
      }
      const sheetsAtLeast = material.kind === 'sheet' ? Math.ceil(area / sheetArea - 1e-9) : 0;
      return {
        key,
        material,
        thickness,
        parts: sorted,
        pieces,
        area,
        sheetsAtLeast,
        banding,
      };
    })
    .sort(
      (a, b) =>
        order.indexOf(a.material.id) - order.indexOf(b.material.id) ||
        // Thick stock first: it is usually the carcass, and what people look for first.
        b.thickness - a.thickness,
    );
}

/** The cut list for one group or cabinet: only the parts that sit directly in it. */
export interface CutSection {
  /** The group or cabinet, or null for the parts that are in neither. */
  id: string | null;
  /** Its name, after the names of the groups it sits inside, outermost first. */
  path: readonly string[];
  groups: readonly CutGroup[];
  pieces: number;
}

function isContainer(document: CabbageDocument, id: string): boolean {
  const kind = treeItemKind(document, id);
  return kind === 'group' || kind === 'cabinet';
}

/**
 * The group or cabinet a board belongs to: its own cabinet for a cabinet's
 * part, otherwise the nearest group or cabinet it sits inside. A board inside
 * another board goes with that board. Null when it is in none.
 */
function containerOf(document: CabbageDocument, board: Board): string | null {
  const owner = board.cabinetId;
  const chain =
    owner !== undefined && treeItem(document, owner)
      ? [owner, ...ancestorsOf(document, owner)]
      : ancestorsOf(document, board.id);
  return chain.find((id) => isContainer(document, id)) ?? null;
}

/**
 * The cut list split up by group and cabinet, in the order of the object tree.
 * Each group or cabinet lists only the parts directly in it, so a part is
 * never counted twice; a group inside a group gets its own section, named
 * with the path to it. Parts in no group come last.
 */
export function buildCutListByGroup(document: CabbageDocument): CutSection[] {
  const byContainer = new Map<string | null, Board[]>();
  for (const board of modelBoards(document)) {
    const container = containerOf(document, board);
    let list = byContainer.get(container);
    if (!list) byContainer.set(container, (list = []));
    list.push(board);
  }
  const order: string[] = [];
  const visit = (id: string | null) => {
    for (const child of childrenOf(document, id)) {
      if (isContainer(document, child)) order.push(child);
      visit(child);
    }
  };
  visit(null);
  const sections: CutSection[] = [];
  for (const id of [...order, null]) {
    const boards = byContainer.get(id);
    if (!boards) continue;
    const groups = buildCutList(document, boards);
    const path =
      id === null
        ? ['Not in a group']
        : [id, ...ancestorsOf(document, id)]
            .filter((item) => isContainer(document, item))
            .map((item) => treeItem(document, item)!.name)
            .reverse();
    sections.push({
      id,
      path,
      groups,
      pieces: groups.reduce((total, group) => total + group.pieces, 0),
    });
  }
  return sections;
}

/** "2 length, 1 width", "All four", or nothing. */
export function describeBanding(part: PartSize): string {
  const { bandedLengthEdges: long, bandedWidthEdges: short } = part;
  if (long === 0 && short === 0) return '';
  if (long === 2 && short === 2) return 'All four edges';
  const pieces: string[] = [];
  if (long > 0) pieces.push(`${long} length`);
  if (short > 0) pieces.push(`${short} width`);
  return `${pieces.join(', ')} ${long + short === 1 ? 'edge' : 'edges'}`;
}

/** Face area in the project's units: square feet to one decimal, or square meters to two. */
export function formatArea(squareMillimeters: number, units: UnitSettings): string {
  if (units.system === 'imperial') return `${(squareMillimeters / (304.8 * 304.8)).toFixed(1)} sq ft`;
  return `${(squareMillimeters / 1_000_000).toFixed(2)} m²`;
}

/** A long run, such as edge banding, in feet to one decimal or meters to two. */
export function formatRun(length: Length, units: UnitSettings): string {
  if (units.system === 'imperial') return `${(toInches(length) / 12).toFixed(1)} ft`;
  return `${(toMm(length) / 1000).toFixed(2)} m`;
}

export function partName(part: CutPart): string {
  return part.names.join(', ');
}

function csvCell(value: string | number): string {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** A plain number in the project's units, for spreadsheets and sheet layout programs. */
function plainNumber(length: Length, units: UnitSettings): string {
  const value = units.system === 'imperial' ? toInches(length) : toMm(length);
  return String(Number(value.toFixed(4)));
}

/**
 * The cut list as a spreadsheet file. Sizes appear twice: as written on a
 * shop drawing, and as plain numbers that other programs can add up.
 */
export function cutListCsv(groups: readonly CutGroup[], units: UnitSettings): string {
  return sectionsCsv([{ id: null, path: [], groups, pieces: 0 }], units, false);
}

/** The cut list by group as a spreadsheet file, with the group's name in the first column. */
export function cutListByGroupCsv(sections: readonly CutSection[], units: UnitSettings): string {
  return sectionsCsv(sections, units, true);
}

function sectionsCsv(sections: readonly CutSection[], units: UnitSettings, withGroup: boolean): string {
  const unit = units.system === 'imperial' ? 'in' : 'mm';
  const rows: (string | number)[][] = [
    [
      ...(withGroup ? ['Group'] : []),
      'Material',
      'Thickness',
      'Quantity',
      'Part',
      'Length',
      'Width',
      'Grain',
      'Banded length edges',
      'Banded width edges',
      `Length (${unit})`,
      `Width (${unit})`,
      `Thickness (${unit})`,
    ],
  ];
  for (const section of sections) {
    for (const group of section.groups) {
      for (const part of group.parts) {
        rows.push([
          ...(withGroup ? [section.path.join(' / ')] : []),
          group.material.name,
          formatLength(group.thickness, units),
          part.quantity,
          partName(part),
          formatLength(part.length, units),
          formatLength(part.width, units),
          group.material.grain ? 'Along length' : 'None',
          part.bandedLengthEdges,
          part.bandedWidthEdges,
          plainNumber(part.length, units),
          plainNumber(part.width, units),
          plainNumber(group.thickness, units),
        ]);
      }
    }
  }
  // Spreadsheet programs expect a line ending they can all read.
  return `${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}
