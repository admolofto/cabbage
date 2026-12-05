import { beforeEach, describe, expect, it } from 'vitest';
import type { Board } from '../core/board';
import { Editor } from '../core/editor';
import { inchFraction, mm } from '../core/units';
import type { Vec3L } from '../core/vec';
import { createTestView } from '../test-support/view';
import { ToolManager, type KeyInput } from './tool-manager';

const inch = inchFraction;
const SHEET = inch(0, 3, 4);

let editor: Editor;
let tools: ToolManager;
let view: ReturnType<typeof createTestView>;

const boards = () => editor.getState().document.boards;
const measurement = () => editor.getState().measurement;

function key(name: string, modifiers: Partial<KeyInput> = {}): boolean {
  return tools.key({ key: name, command: false, shift: false, alt: false, ...modifiers });
}

function type(text: string): void {
  for (const character of text) key(character);
}

function move(point: Vec3L, offset?: { x?: number; y?: number }): void {
  tools.pointerMove(view.pointerAt(point, offset));
}

function click(point: Vec3L, offset?: { x?: number; y?: number }): void {
  const pointer = view.pointerAt(point, offset);
  tools.pointerMove(pointer);
  tools.pointerDown(pointer);
  tools.pointerUp(pointer);
}

beforeEach(() => {
  editor = new Editor();
  tools = new ToolManager(editor);
  view = createTestView();
  key('b');
});

describe('drawing a board with the mouse', () => {
  it('draws an edge, sweeps it out, and makes a board of the usual thickness', () => {
    click([0, 0, 0]);
    move([inch(24), 0, 0]);
    expect(measurement()).toMatchObject({ label: 'Length X', value: '24"' });
    expect(tools.preview().lines).toHaveLength(1);
    click([inch(24), 0, 0]);
    expect(boards()).toHaveLength(0);

    move([inch(24), inch(12), 0]);
    expect(measurement()).toMatchObject({ label: 'Width Y', value: '12"' });
    click([inch(24), inch(12), 0]);
    expect(boards()).toHaveLength(1);
    expect(boards()[0]).toMatchObject({
      name: 'Board 1',
      min: [0, 0, 0],
      size: [inch(24), inch(12), SHEET],
      thicknessAxis: 2,
    });
    expect(editor.getState().undoLabel).toBe('Draw board');
    // The thickness can still be typed, and Push/Pull raises it as a separate action.
    expect(measurement()).toMatchObject({ label: 'Thickness', value: '3/4"' });
  });

  it('sweeps the edge from wherever the cursor is along it', () => {
    click([0, 0, 0]);
    click([inch(24), 0, 0]);
    move([inch(6), inch(10), 0]);
    expect(measurement().value).toBe('10"');
    click([inch(6), inch(10), 0]);
    expect(boards()[0]).toMatchObject({ min: [0, 0, 0], size: [inch(24), inch(10), SHEET] });
  });

  it('stands the board up when the edge is swept straight up from one end', () => {
    click([0, 0, 0]);
    click([inch(24), 0, 0]);
    move([inch(24), 0, inch(30)]);
    expect(measurement()).toMatchObject({ label: 'Width Z', value: '30"' });
    click([inch(24), 0, inch(30)]);
    // It grows toward the viewer, who is on the negative Y side.
    expect(boards()[0]).toMatchObject({ min: [0, -SHEET, 0], size: [inch(24), SHEET, inch(30)], thicknessAxis: 1 });
  });

  it('stays on the floor when the cursor is not right above an end of the edge', () => {
    click([0, 0, 0]);
    click([inch(24), 0, 0]);
    move([inch(8), inch(16), 0]);
    expect(measurement()).toMatchObject({ label: 'Width Y', value: '16"' });
  });

  it('draws the first edge straight up from the floor', () => {
    click([0, 0, 0]);
    move([0, 0, inch(30)]);
    expect(measurement()).toMatchObject({ label: 'Length Z', value: '30"' });
    click([0, 0, inch(30)]);
    click([inch(24), 0, inch(15)]);
    expect(boards()[0]).toMatchObject({ min: [0, -SHEET, 0], size: [inch(24), SHEET, inch(30)] });
  });

  it('draws with the material and thickness picked for new boards', () => {
    editor.setStock({ materialId: 'mdf', thickness: inch(0, 1, 2) });
    click([0, 0, 0]);
    click([inch(24), 0, 0]);
    click([inch(24), inch(12), 0]);
    expect(boards()[0]).toMatchObject({ size: [inch(24), inch(12), inch(0, 1, 2)], materialId: 'mdf' });
  });

  it('previews the board while sweeping', () => {
    click([0, 0, 0]);
    click([inch(24), 0, 0]);
    move([inch(24), inch(12), 0]);
    const preview = tools.preview();
    expect(preview.outline).toHaveLength(4);
    expect(preview.boxes).toEqual([{ min: [0, 0, 0], size: [inch(24), inch(12), SHEET] }]);
    expect(preview.dimensions.map((dimension) => dimension.text)).toEqual(['24"', '12"']);
  });

  it('draws the edge with one press, drag, and release', () => {
    const start = view.pointerAt([0, 0, 0]);
    const end = view.pointerAt([inch(24), 0, 0]);
    tools.pointerMove(start);
    tools.pointerDown(start);
    tools.pointerMove(end);
    tools.pointerUp(end);
    expect(measurement().label).toMatch(/^Width/);
    click([inch(24), inch(12), 0]);
    expect(boards()[0]?.size).toEqual([inch(24), inch(12), SHEET]);
  });

  it('lands free drags on round numbers when zoomed out', () => {
    view = createTestView({ position: [6000, -7500, 5400] });
    // An inch is about three pixels from here, so a cursor a pixel off still lands on whole inches.
    click([inch(10), inch(5), 0], { x: 1 });
    click([inch(34), inch(5), 0], { x: -1 });
    click([inch(34), inch(17), 0], { x: -1 });
    expect(boards()[0]).toMatchObject({ min: [inch(10), inch(5), 0], size: [inch(24), inch(12), SHEET] });
  });

  it('ignores a second click on the first point, and a sweep that goes nowhere', () => {
    click([0, 0, 0]);
    click([0, 0, 0]);
    expect(measurement().label).toMatch(/^Length/);
    click([inch(24), 0, 0]);
    click([inch(12), 0, 0]);
    expect(boards()).toHaveLength(0);
    expect(measurement().label).toMatch(/^Width/);
  });
});

describe('snapping while drawing', () => {
  const BOX: Board = { id: 'box', name: 'Box', min: [0, 0, 0], size: [inch(24), inch(12), inch(6)], thicknessAxis: 2, materialId: 'plywood' };

  beforeEach(() => editor.addBoards([BOX], 'Add box'));

  it('starts exactly on a corner and shows what it snapped to', () => {
    move([inch(24), 0, inch(6)], { x: 3, y: 3 });
    expect(tools.preview().marker).toMatchObject({ kind: 'corner', label: 'Corner', point: [inch(24), 0, inch(6)] });
  });

  it('draws on top of a board and grows upward from it', () => {
    click([inch(4), inch(4), inch(6)]);
    click([inch(20), inch(4), inch(6)]);
    click([inch(20), inch(10), inch(6)]);
    expect(boards()[1]).toMatchObject({ min: [inch(4), inch(4), inch(6)], size: [inch(16), inch(6), SHEET] });
  });

  it('ends the edge in line with a corner elsewhere', () => {
    click([inch(40), inch(-10), 0]);
    move([inch(24), 0, inch(6)]);
    expect(tools.preview().marker).toMatchObject({ label: 'In line with corner', source: [inch(24), 0, inch(6)] });
    expect(measurement()).toMatchObject({ label: 'Length X', value: '16"' });
  });

  it('sweeps out to line up with a corner', () => {
    click([inch(40), inch(-10), 0]);
    click([inch(30), inch(-10), 0]);
    move([inch(24), inch(12), inch(6)]);
    expect(tools.preview().marker?.label).toBe('In line with corner');
    expect(measurement()).toMatchObject({ label: 'Width Y', value: '22"' });
  });
});

describe('typed measurements', () => {
  it('types the length, then the width', () => {
    click([0, 0, 0]);
    move([inch(5), 0, 0]);
    type('24');
    key('Enter');
    expect(measurement()).toMatchObject({ label: 'Width', typed: null });
    type('34 1/2');
    key('Enter');
    expect(boards()[0]).toMatchObject({ min: [0, 0, 0], size: [inch(24), inch(34, 1, 2), SHEET] });
  });

  it('makes the board at once from two typed lengths', () => {
    click([0, 0, 0]);
    move([inch(5), 0, 0]);
    type('24, 12');
    expect(measurement().typed).toBe('24, 12');
    key('Enter');
    expect(boards()[0]).toMatchObject({ min: [0, 0, 0], size: [inch(24), inch(12), SHEET] });
  });

  it('goes the way the cursor is heading', () => {
    click([0, 0, 0]);
    move([inch(-5), 0, 0]);
    type('24');
    key('Enter');
    move([inch(-12), inch(-3), 0]);
    type('12');
    key('Enter');
    expect(boards()[0]).toMatchObject({ min: [inch(-24), inch(-12), 0], size: [inch(24), inch(12), SHEET] });
  });

  it('types a width along the axis the cursor picked', () => {
    click([0, 0, 0]);
    click([inch(24), 0, 0]);
    move([inch(24), 0, inch(5)]);
    type('30');
    key('Enter');
    expect(boards()[0]).toMatchObject({ size: [inch(24), SHEET, inch(30)] });
  });

  it('takes metric in an imperial project', () => {
    click([0, 0, 0]);
    move([inch(5), 0, 0]);
    type('600mm, 300mm');
    key('Enter');
    expect(boards()[0]?.size).toEqual([mm(600), mm(300), SHEET]);
  });

  it('corrects the thickness of the board just drawn without a second undo step', () => {
    click([0, 0, 0]);
    click([inch(24), 0, 0]);
    click([inch(24), inch(12), 0]);
    type('1/4');
    key('Enter');
    expect(boards()).toHaveLength(1);
    expect(boards()[0]?.size[2]).toBe(inch(0, 1, 4));

    key('z', { command: true });
    expect(boards()).toHaveLength(0);
  });

  it('stops offering to correct a board once something else has changed', () => {
    click([0, 0, 0]);
    click([inch(24), 0, 0]);
    click([inch(24), inch(12), 0]);
    key('z', { command: true });
    expect(key('5')).toBe(false);
    expect(measurement().typed).toBeNull();
  });

  it('marks text it cannot read and keeps it for fixing', () => {
    click([0, 0, 0]);
    move([inch(5), 0, 0]);
    type('24, abc');
    key('Enter');
    expect(measurement()).toMatchObject({ typed: '24, abc', error: true, label: 'Length X' });
    for (let count = 0; count < 3; count += 1) key('Backspace');
    expect(measurement()).toMatchObject({ typed: '24, ', error: false });
    type('12');
    key('Enter');
    expect(boards()).toHaveLength(1);
  });

  it('starts over when a number is typed after text it could not read', () => {
    click([0, 0, 0]);
    move([inch(5), 0, 0]);
    type('24, abc');
    key('Enter');
    type('30');
    expect(measurement()).toMatchObject({ typed: '30', error: false });
    key('Enter');
    expect(measurement().label).toBe('Width');
  });

  it('drops half typed text on Escape without leaving the step', () => {
    click([0, 0, 0]);
    move([inch(5), 0, 0]);
    type('24');
    key('Escape');
    expect(measurement()).toMatchObject({ typed: null, label: 'Length X' });
  });

  it('does not treat letters as tool shortcuts while typing', () => {
    click([0, 0, 0]);
    move([inch(5), 0, 0]);
    type('600mm');
    expect(editor.getState().tool).toBe('board');
    expect(measurement().typed).toBe('600mm');
  });

  it('leaves digits alone before anything is being drawn', () => {
    expect(key('5')).toBe(false);
  });
});

describe('keys while drawing', () => {
  it('locks the edge to an axis with the arrow keys', () => {
    click([0, 0, 0]);
    key('ArrowUp');
    move([0, 0, inch(30)], { x: 15 });
    expect(measurement()).toMatchObject({ label: 'Length Z', value: '30"' });
  });

  it('locks the sweep to an axis, and unlocks when the same arrow is pressed again', () => {
    click([0, 0, 0]);
    click([inch(24), 0, 0]);
    key('ArrowUp');
    move([inch(12), inch(12), 0]);
    expect(measurement().label).toBe('Width Z');
    key('ArrowUp');
    move([inch(12), inch(12), 0]);
    expect(measurement()).toMatchObject({ label: 'Width Y', value: '12"' });
  });

  it('backs out one step with Escape', () => {
    click([0, 0, 0]);
    click([inch(24), 0, 0]);
    expect(key('Escape')).toBe(true);
    expect(measurement().label).toMatch(/^Length/);
    expect(key('Escape')).toBe(true);
    expect(measurement().label).toBe('Size');
    expect(key('Escape')).toBe(false);
  });

  it('cancels the drawing on undo instead of removing the board before it', () => {
    click([0, 0, 0]);
    click([inch(24), 0, 0]);
    click([inch(24), inch(12), 0]);
    click([inch(30), 0, 0]);
    key('z', { command: true });
    expect(boards()).toHaveLength(1);
    expect(measurement().label).toBe('Size');
    key('z', { command: true });
    expect(boards()).toHaveLength(0);
  });

  it('switches tools with Space, B, O, and H', () => {
    for (const [name, tool] of [[' ', 'select'], ['o', 'orbit'], ['h', 'pan'], ['B', 'board']] as const) {
      key(name);
      expect(editor.getState().tool).toBe(tool);
    }
  });
});

describe('selecting', () => {
  const BOX: Board = { id: 'box', name: 'Box', min: [0, 0, 0], size: [inch(24), inch(12), inch(6)], thicknessAxis: 2, materialId: 'plywood' };
  const OTHER: Board = { ...BOX, id: 'other', name: 'Other', min: [inch(40), 0, 0] };
  const onBox: Vec3L = [inch(12), inch(6), inch(6)];
  const onOther: Vec3L = [inch(52), inch(6), inch(6)];
  const onFloor: Vec3L = [inch(30), inch(-20), 0];

  beforeEach(() => {
    editor.addBoards([BOX, OTHER], 'Add boxes');
    key(' ');
  });

  it('highlights the board under the cursor', () => {
    move(onBox);
    expect(editor.getState().hovered).toBe('box');
    move(onFloor);
    expect(editor.getState().hovered).toBeNull();
  });

  it('selects on click, adds with Shift, and clears on a click on nothing', () => {
    click(onBox);
    expect([...editor.getState().selection]).toEqual(['box']);

    const shifted = view.pointerAt(onOther, {}, true);
    tools.pointerDown(shifted);
    expect([...editor.getState().selection]).toEqual(['box', 'other']);
    tools.pointerDown(shifted);
    expect([...editor.getState().selection]).toEqual(['box']);

    click(onFloor);
    expect(editor.getState().selection.size).toBe(0);
  });

  it('deletes the selection and brings it back with undo', () => {
    click(onBox);
    expect(key('Delete')).toBe(true);
    expect(boards().map((board) => board.id)).toEqual(['other']);
    key('z', { command: true });
    expect(boards()).toHaveLength(2);
    expect(key('Delete')).toBe(false);
  });

  it('selects everything with Ctrl A and clears with Escape', () => {
    key('a', { command: true });
    expect(editor.getState().selection.size).toBe(2);
    expect(key('Escape')).toBe(true);
    expect(editor.getState().selection.size).toBe(0);
  });
});
