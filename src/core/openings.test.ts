import { describe, expect, it } from 'vitest';
import { boxMax, faceIndex, type Board } from './board';
import {
  cabinetBoards,
  cabinetBox,
  changeOpenings,
  createCabinet,
  drawerWidth,
  isFrontBoard,
  mostShelves,
  parseCabinet,
  resizeCabinet,
  resizeDrawers,
  smallestSize,
  turnCabinet,
  partThickness,
  withPartMaterial,
  withPartThickness,
  type Cabinet,
  type CabinetKind,
} from './cabinet';
import { buildCutList, describeBanding } from './cut-list';
import { EMPTY_DOCUMENT, addCabinets, modelBoards, parseDocument, serializeDocument } from './document';
import { Editor } from './editor';
import { defaultStock } from './materials';
import {
  drawerDepth,
  frontRows,
  matchingPreset,
  parseOpenings,
  presetOpenings,
  slideLength,
  type Opening,
} from './openings';
import { DEFAULT_UNIT_SETTINGS, formatLength, inchFraction, mm } from './units';

const inch = inchFraction;
const T = inch(0, 3, 4);
const ALL_AROUND = [faceIndex(0, -1), faceIndex(0, 1), faceIndex(2, -1), faceIndex(2, 1)];

function cabinet(kind: CabinetKind = 'base', more: Partial<Cabinet> = {}): Cabinet {
  return { ...createCabinet('c1', 'Base 1', kind, 'imperial', defaultStock('imperial')), ...more };
}

const part = (boards: readonly Board[], key: string) => boards.find((board) => board.id === `c1/${key}`)!;
const keys = (boards: readonly Board[]) => boards.map((board) => board.id.slice(3));
const row = (kind: Opening['kind'], height: number | null = null, doors: Opening['doors'] = 'auto'): Opening => ({
  kind,
  height,
  doors,
});

describe('the fronts a cabinet starts with', () => {
  it('gives a base cabinet a drawer over a door, and wall and tall cabinets doors', () => {
    expect(matchingPreset(cabinet('base').openings, 'imperial')).toBe('drawer-doors');
    expect(matchingPreset(cabinet('wall').openings, 'imperial')).toBe('doors');
    expect(matchingPreset(cabinet('tall').openings, 'imperial')).toBe('doors');
    expect(presetOpenings('drawer-doors', 'metric')[0]).toEqual(row('drawer', mm(150)));
  });
});

describe('the fronts of a base cabinet', () => {
  const boards = cabinetBoards(cabinet());

  it('adds a drawer front, a drawer box, and a door after the case', () => {
    expect(keys(boards).slice(8)).toEqual([
      'drawer-1-front',
      'drawer-1-bottom',
      'drawer-1-side-left',
      'drawer-1-side-right',
      'drawer-1-end-front',
      'drawer-1-end-back',
      'door-2',
    ]);
  });

  it('covers the case less half a reveal all round, with a full reveal between fronts', () => {
    // Fronts run from 1/16" above the toe kick to 1/16" under the top, and stand in front of the case.
    expect(part(boards, 'drawer-1-front')).toMatchObject({
      min: [inch(0, 1, 16), -inch(24, 3, 4), inch(28, 7, 16)],
      size: [inch(23, 7, 8), T, inch(6)],
      thicknessAxis: 1,
      grain: 0,
      banding: ALL_AROUND,
    });
    expect(part(boards, 'door-2')).toMatchObject({
      min: [inch(0, 1, 16), -inch(24, 3, 4), inch(4, 1, 16)],
      size: [inch(23, 7, 8), T, inch(24, 1, 4)],
      grain: 2,
      banding: ALL_AROUND,
    });
    expect(part(boards, 'drawer-1-front').min[2] - boxMax(part(boards, 'door-2'))[2]).toBe(inch(0, 1, 8));
  });

  it('builds a drawer box with room for side-mount slides, on the longest slide that fits', () => {
    // 22 3/4" of room behind the front less an inch at the back takes a 22" slide.
    expect(slideLength(cabinet())).toBe(inch(22));
    // The space behind the drawer runs from the middle of the reveal under it to the top: 5 3/8".
    // The box is an inch shorter, sits half an inch up, and is 1/2" narrower each side than the opening.
    expect(part(boards, 'drawer-1-bottom')).toMatchObject({
      min: [inch(1, 1, 4), -inch(24), inch(28, 7, 8)],
      size: [inch(21, 1, 2), inch(22), inch(0, 1, 4)],
      grain: 1,
    });
    expect(part(boards, 'drawer-1-side-left')).toMatchObject({
      min: [inch(1, 1, 4), -inch(24), inch(29, 1, 8)],
      size: [inch(0, 1, 2), inch(22), inch(4, 1, 8)],
      thicknessAxis: 0,
    });
    expect(part(boards, 'drawer-1-side-right').min[0]).toBe(inch(22, 1, 4));
    expect(part(boards, 'drawer-1-end-back')).toMatchObject({
      min: [inch(1, 3, 4), -inch(2, 1, 2), inch(29, 1, 8)],
      size: [inch(20, 1, 2), inch(0, 1, 2), inch(4, 1, 8)],
    });
  });

  it('puts the shelf behind the door, halfway up the space there', () => {
    // The door's space runs from the bottom panel at 4 3/4" to 28 3/8".
    expect(part(boards, 'shelf-1').min[2]).toBe(inch(16, 3, 16));
  });

  it('lists the fronts and drawer parts in the cut list', () => {
    const text = (length: number) => formatLength(length, DEFAULT_UNIT_SETTINGS).replace('"', '');
    const lines = buildCutList(addCabinets(EMPTY_DOCUMENT, [cabinet()])).flatMap((group) =>
      group.parts.map((line) =>
        [`${line.quantity} ${line.names.join('/')} ${text(line.thickness)} x ${text(line.width)} x ${text(line.length)}`, describeBanding(line)]
          .filter(Boolean)
          .join(', '),
      ),
    );
    expect(lines).toContain('1 Door 3/4 x 23 7/8 x 24 1/4, All four edges');
    expect(lines).toContain('1 Drawer front 3/4 x 6 x 23 7/8, All four edges');
    expect(lines).toContain('2 Drawer side 1/2 x 4 1/8 x 22');
    expect(lines).toContain('2 Drawer end 1/2 x 4 1/8 x 20 1/2');
    expect(lines).toContain('1 Drawer bottom 1/4 x 21 1/2 x 22');
  });
});

describe('rows of fronts', () => {
  it('hangs a pair of doors on a cabinet wider than 24", unless told otherwise', () => {
    const wide = cabinetBoards(cabinet('wall', { width: inch(30) }));
    expect(keys(wide).filter((key) => key.startsWith('door'))).toEqual(['door-1-left', 'door-1-right']);
    // 29 7/8" less a reveal between them, shared out.
    expect(part(wide, 'door-1-left').size[0]).toBe(inch(14, 7, 8));
    expect(part(wide, 'door-1-right').min[0]).toBe(inch(15, 1, 16));
    const single = cabinetBoards(cabinet('wall', { width: inch(30), openings: [row('doors', null, 1)] }));
    expect(keys(single)).toContain('door-1');
    const narrowPair = cabinetBoards(cabinet('wall', { openings: [row('doors', null, 2)] }));
    expect(keys(narrowPair)).toContain('door-1-right');
  });

  it('shares the height left over equally between rows without a height', () => {
    const drawers = cabinet('base', { openings: presetOpenings('four-drawers', 'imperial') });
    const heights = frontRows(drawers).map((front) => front.high - front.low);
    // 30 3/8" of front less three reveals, in four.
    expect(heights).toEqual(Array(4).fill(inch(7, 1, 2)));
    expect(cabinetBoards(drawers).filter((board) => board.name === 'Drawer side')).toHaveLength(8);
  });

  it('lets the bottom row take what is left when every row has a height', () => {
    const set = cabinet('base', { openings: [row('drawer', inch(6)), row('drawer', inch(6))] });
    expect(frontRows(set).map((front) => front.high - front.low)).toEqual([inch(6), inch(24, 1, 4)]);
  });

  it('leaves an open row with no front, and has no shelves behind drawers only', () => {
    const open = cabinetBoards(cabinet('base', { openings: [row('drawer', inch(6)), row('open')] }));
    expect(keys(open)).not.toContain('door-2');
    expect(keys(open)).toContain('shelf-1');
    const drawers = changeOpenings(cabinet(), presetOpenings('three-drawers', 'imperial'))!;
    expect(drawers.shelves).toBe(0);
    expect(mostShelves(drawers)).toBe(0);
  });

  it('makes shallow drawer boxes as deep as fit when no slide is short enough', () => {
    const shallow = cabinet('base', { depth: inch(10) });
    expect(slideLength(shallow)).toBeNull();
    expect(drawerDepth(shallow)).toBe(inch(8, 3, 4));
  });

  it('turns down rows that do not fit, and keeps the cabinet tall enough for them', () => {
    expect(changeOpenings(cabinet(), [row('drawer', inch(20)), row('drawer', inch(20)), row('doors')])).toBeNull();
    expect(changeOpenings(cabinet(), [])).toBeNull();
    expect(changeOpenings(cabinet(), [row('drawer', -5)])).toBeNull();
    const tallDrawer = changeOpenings(cabinet(), [row('drawer', inch(20)), row('doors')])!;
    expect(resizeCabinet(tallDrawer, { height: inch(24) })).toBeNull();
    // 4" toe kick, 20" drawer, the smallest door, and the reveals.
    expect(smallestSize(tallDrawer).height).toBe(inch(4) + inch(20) + mm(50) + inch(0, 1, 4));
  });

  it('stays inside its box but for the fronts, which stand proud of it, however it is turned', () => {
    for (const turns of [0, 1, 2, 3]) {
      const turned = turnCabinet(cabinet(), [0, 0, 0], turns);
      const box = cabinetBox(turned);
      const outside = cabinetBoards(turned).filter((board) =>
        [0, 1, 2].some((axis) => board.min[axis]! < box.min[axis]! || boxMax(board)[axis]! > box.min[axis]! + box.size[axis]!),
      );
      expect(outside.every(isFrontBoard)).toBe(true);
      expect(outside).toHaveLength(2);
    }
  });
});

describe('fronts in saved projects', () => {
  it('saves the rows and reads them back', () => {
    const drawers = changeOpenings(cabinet(), presetOpenings('three-drawers', 'imperial'))!;
    const document = addCabinets(EMPTY_DOCUMENT, [drawers]);
    expect(parseDocument(JSON.parse(serializeDocument(document)))).toEqual(document);
  });

  it('opens a cabinet saved before fronts existed with an open front and the usual drawer allowances', () => {
    const older = JSON.parse(JSON.stringify(cabinet())) as Record<string, unknown> & { build: Record<string, unknown> };
    delete older.openings;
    for (const key of ['reveal', 'drawerThickness', 'drawerBottomThickness', 'slideClearance', 'drawerHeadroom', 'drawerBackClearance']) {
      delete older.build[key];
    }
    const opened = parseCabinet(older, new Set(['plywood']), 'plywood')!;
    expect(matchingPreset(opened.openings, 'imperial')).toBe('open');
    expect(opened.build).toEqual(cabinet().build);
    const document = parseDocument({ version: 3, name: 'Old', boards: [], cabinets: [older] });
    expect(document?.cabinets).toHaveLength(1);
  });

  it('checks saved rows', () => {
    expect(parseOpenings([row('doors', null, 2)])).toEqual([row('doors', null, 2)]);
    expect(parseOpenings([{ kind: 'doors', height: null, doors: 7 }])).toEqual([row('doors')]);
    expect(parseOpenings([])).toBeNull();
    expect(parseOpenings([{ kind: 'hatch', height: null }])).toBeNull();
    expect(parseOpenings([{ kind: 'drawer', height: 0 }])).toBeNull();
    expect(parseOpenings(Array(9).fill(row('drawer')))).toBeNull();
  });
});

describe('fronts in the editor', () => {
  it('changes the fronts of several cabinets as one undo step, or none when one cannot take them', () => {
    const editor = new Editor();
    const base = editor.placeCabinet([0, 0, 0])!;
    const wall = editor.placeCabinet([0, 0, inch(54)], undefined, 'wall')!;
    expect(editor.setCabinetOpenings([base.id, wall.id], presetOpenings('open', 'imperial'))).toBe(true);
    expect(editor.getState().undoLabel).toBe('Change fronts of 2 cabinets');
    expect(editor.setCabinetOpenings([base.id, wall.id], presetOpenings('doors', 'imperial'))).toBe(true);
    // Two 14" drawers over a door fit the base cabinet and not the 30" wall cabinet.
    const deep = [row('drawer', inch(14)), row('drawer', inch(14)), row('doors')];
    expect(editor.setCabinetOpenings([base.id, wall.id], deep)).toBe(false);
    // Nothing to do is not an undo step.
    expect(editor.setCabinetOpenings([base.id], presetOpenings('doors', 'imperial'))).toBe(false);
    editor.undo();
    editor.undo();
    expect(editor.getState().document.cabinets[0]!.openings).toEqual(base.openings);
  });

  it('hides doors and drawer fronts from the view but never from the cut list', () => {
    const editor = new Editor();
    editor.placeCabinet([0, 0, 0]);
    editor.setShowFronts(false);
    const { document, showFronts } = editor.getState();
    expect(showFronts).toBe(false);
    expect(modelBoards(document, false)).toHaveLength(13);
    expect(modelBoards(document, false).some(isFrontBoard)).toBe(false);
    expect(modelBoards(document, false).some((board) => board.name === 'Drawer side')).toBe(true);
    const pieces = buildCutList(document).reduce((sum, group) => sum + group.pieces, 0);
    expect(pieces).toBe(15);
  });
});

describe('materials and drawer sizes', () => {
  it('makes fronts, drawer boxes, and the back from their own materials, and the rest from the case', () => {
    let made = withPartMaterial(cabinet(), 'fronts', 'mdf');
    made = withPartMaterial(made, 'drawers', 'hardwood');
    made = withPartMaterial(made, 'back', 'hardboard');
    made = withPartMaterial(made, 'bottoms', 'mdf');
    const material = (key: string) => part(cabinetBoards(made), key).materialId;
    expect(material('door-2')).toBe('mdf');
    expect(material('drawer-1-front')).toBe('mdf');
    expect(material('drawer-1-side-left')).toBe('hardwood');
    expect(material('drawer-1-bottom')).toBe('mdf');
    expect(material('back')).toBe('hardboard');
    expect(material('side-left')).toBe('plywood');
    // Setting a part back to the case's material forgets it.
    expect(withPartMaterial(made, 'fronts', 'plywood').partMaterials).toEqual({ drawers: 'hardwood', back: 'hardboard', bottoms: 'mdf' });
    expect(withPartMaterial(made, 'fronts', null).partMaterials.fronts).toBeUndefined();
  });

  it('reads part materials back from a save, dropping ones that are gone', () => {
    const made = withPartMaterial(withPartMaterial(cabinet(), 'fronts', 'mdf'), 'back', 'gone');
    const saved = JSON.parse(JSON.stringify(made)) as unknown;
    expect(parseCabinet(saved, new Set(['plywood', 'mdf']), 'plywood')?.partMaterials).toEqual({ fronts: 'mdf' });
  });

  it('takes a drawer box width as the room left for slides, which it keeps as the cabinet changes width', () => {
    expect(drawerWidth(cabinet())).toBe(inch(21, 1, 2));
    const narrower = resizeDrawers(cabinet(), { width: inch(21) })!;
    expect(narrower.build.slideClearance).toBe(inch(0, 3, 4));
    expect(part(cabinetBoards(narrower), 'drawer-1-bottom').size[0]).toBe(inch(21));
    expect(drawerWidth(resizeCabinet(narrower, { width: inch(30) })!)).toBe(inch(27));
    expect(resizeDrawers(cabinet(), { width: inch(23) })).toBeNull();
    expect(resizeDrawers(cabinet(), { width: inch(1) })).toBeNull();
  });

  it('takes a drawer box depth, or goes back to the longest slide that fits', () => {
    const shallow = resizeDrawers(cabinet(), { depth: inch(18) })!;
    expect(drawerDepth(shallow)).toBe(inch(18));
    expect(part(cabinetBoards(shallow), 'drawer-1-side-left').size[1]).toBe(inch(18));
    expect(drawerDepth(resizeDrawers(shallow, { depth: null })!)).toBe(inch(22));
    expect(resizeDrawers(cabinet(), { depth: inch(24) })).toBeNull();
    // A cabinet made shallower never leaves a drawer sticking out the back.
    expect(drawerDepth(resizeCabinet(shallow, { depth: inch(12) })!)).toBe(inch(11, 3, 4));
  });

  it('changes materials and drawer sizes in the editor as one undo step each', () => {
    const editor = new Editor();
    const base = editor.placeCabinet([0, 0, 0])!;
    expect(editor.setCabinetPartMaterial([base.id], 'drawers', 'hardwood')).toBe(true);
    expect(editor.getState().undoLabel).toBe('Change material');
    expect(editor.resizeCabinetDrawers([base.id], { width: inch(21), depth: inch(20) })).toBe(true);
    expect(editor.getState().undoLabel).toBe('Resize drawers');
    expect(editor.resizeCabinetDrawers([base.id], { width: inch(21) })).toBe(false);
    expect(editor.resizeCabinetDrawers([base.id], { depth: inch(40) })).toBe(false);
    editor.undo();
    expect(editor.getState().document.cabinets[0]!.drawerDepth).toBeNull();
  });
});

describe('part thicknesses', () => {
  it('gives fronts, drawer boxes, bottoms, the back, and the case their own thickness', () => {
    let made = withPartThickness(cabinet(), 'fronts', inch(1))!;
    made = withPartThickness(made, 'drawers', inch(0, 5, 8))!;
    made = withPartThickness(made, 'bottoms', inch(0, 1, 2))!;
    made = withPartThickness(made, 'back', inch(0, 1, 2))!;
    const boards = cabinetBoards(made);
    // The door stands a full inch proud of the case.
    expect(part(boards, 'door-2')).toMatchObject({ min: [inch(0, 1, 16), -inch(25), inch(4, 1, 16)], size: [inch(23, 7, 8), inch(1), inch(24, 1, 4)] });
    expect(part(boards, 'drawer-1-side-left').size[0]).toBe(inch(0, 5, 8));
    expect(part(boards, 'drawer-1-bottom').size[2]).toBe(inch(0, 1, 2));
    expect(part(boards, 'back').size[1]).toBe(inch(0, 1, 2));
    expect(partThickness(made, 'case')).toBe(T);
    const thinCase = withPartThickness(made, 'case', inch(0, 5, 8))!;
    expect(part(cabinetBoards(thinCase), 'side-left').size[0]).toBe(inch(0, 5, 8));
    expect(part(cabinetBoards(thinCase), 'door-2').size[1]).toBe(inch(1));
  });

  it('turns down a thickness the cabinet could not be built with', () => {
    expect(withPartThickness(cabinet(), 'case', inch(12))).toBeNull();
    expect(withPartThickness(cabinet(), 'fronts', 0)).toBeNull();
    const editor = new Editor();
    const base = editor.placeCabinet([0, 0, 0])!;
    expect(editor.setCabinetPartThickness([base.id], 'fronts', inch(1))).toBe(true);
    expect(editor.getState().undoLabel).toBe('Change thickness');
    expect(editor.setCabinetPartThickness([base.id], 'fronts', inch(1))).toBe(false);
  });
});
