import { describe, expect, it } from 'vitest';
import type { Board } from './board';
import { EMPTY_DOCUMENT, nextBoardName, parseDocument } from './document';
import { Editor, dragStep, parseUnitSettings, roundSteps, type EditorStorage } from './editor';
import { DEFAULT_UNIT_SETTINGS, inchFraction, mm } from './units';

function memoryStorage(): EditorStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (key) => data.get(key) ?? null, setItem: (key, value) => void data.set(key, value) };
}

function board(id: string, name = 'Board 1'): Board {
  return { id, name, min: [0, 0, 0], size: [inchFraction(24), inchFraction(12), inchFraction(0, 3, 4)], thicknessAxis: 2, materialId: 'plywood' };
}

describe('Editor', () => {
  it('adds, undoes, and redoes boards', () => {
    const editor = new Editor();
    editor.addBoards([board('a')], 'Draw board');
    expect(editor.getState().document.boards).toHaveLength(1);
    expect(editor.getState().undoLabel).toBe('Draw board');

    editor.undo();
    expect(editor.getState().document.boards).toHaveLength(0);
    expect(editor.getState().canRedo).toBe(true);

    editor.redo();
    expect(editor.getState().document.boards).toHaveLength(1);
  });

  it('deletes the selection as one undo step and forgets deleted boards', () => {
    const editor = new Editor();
    editor.addBoards([board('a'), board('b', 'Board 2'), board('c', 'Board 3')], 'Add');
    editor.setSelection(['a', 'c']);
    editor.setHovered('a');
    expect(editor.deleteSelection()).toBe(true);
    expect(editor.getState().document.boards.map((entry) => entry.id)).toEqual(['b']);
    expect(editor.getState().selection.size).toBe(0);
    expect(editor.getState().hovered).toBeNull();
    expect(editor.getState().undoLabel).toBe('Delete 2 boards');

    editor.undo();
    expect(editor.getState().document.boards).toHaveLength(3);
    expect(editor.deleteSelection()).toBe(false);
  });

  it('toggles boards in and out of the selection', () => {
    const editor = new Editor();
    editor.addBoards([board('a'), board('b', 'Board 2')], 'Add');
    editor.toggleSelected('a');
    editor.toggleSelected('b');
    editor.toggleSelected('a');
    expect([...editor.getState().selection]).toEqual(['b']);
  });

  it('clears the selection when drawing starts', () => {
    const editor = new Editor();
    editor.addBoards([board('a')], 'Add');
    editor.setSelection(['a']);
    editor.setTool('orbit');
    expect(editor.getState().selection.size).toBe(1);
    editor.setTool('board');
    expect(editor.getState().selection.size).toBe(0);
  });

  it('saves the model and the units, and loads them again', () => {
    const storage = memoryStorage();
    const first = new Editor(storage);
    first.addBoards([board('a')], 'Draw board');
    first.setUnits({ system: 'metric' });

    const second = new Editor(storage);
    expect(second.getState().document.boards).toEqual([board('a')]);
    expect(second.getState().units.system).toBe('metric');
    expect(second.getState().canUndo).toBe(false);
  });

  it('starts empty when the saved model is damaged', () => {
    const storage = memoryStorage();
    storage.data.set('cabbage.document', '{"version":1,"boards":[{"id":"a"}]}');
    expect(new Editor(storage).getState().document.boards).toEqual([]);
    storage.data.set('cabbage.document', 'not json');
    expect(new Editor(storage).getState().document.boards).toEqual([]);
  });

  it('tells listeners about changes and stops when they unsubscribe', () => {
    const editor = new Editor();
    let calls = 0;
    const unsubscribe = editor.subscribe(() => (calls += 1));
    editor.setHint('hello');
    editor.setHint('hello');
    expect(calls).toBe(1);
    unsubscribe();
    editor.setHint('again');
    expect(calls).toBe(1);
  });
});

describe('parts picked out from the cut list', () => {
  it('selects their owners, and lets go when the selection changes or a part goes away', () => {
    const editor = new Editor();
    editor.addBoards([board('a'), board('b', 'Board 2')], 'Add');
    editor.highlightParts(['a'], ['a']);
    expect([...editor.getState().highlighted]).toEqual(['a']);
    expect([...editor.getState().selection]).toEqual(['a']);

    editor.setSelection(['b']);
    expect(editor.getState().highlighted.size).toBe(0);

    editor.highlightParts(['a', 'b'], ['a', 'b']);
    editor.setSelection([]);
    expect(editor.getState().highlighted.size).toBe(0);

    editor.highlightParts(['a'], ['a']);
    editor.renameBoards(['b'], 'Shelf');
    expect([...editor.getState().highlighted]).toEqual(['a']);
    expect(editor.deleteSelection()).toBe(true);
    expect(editor.getState().highlighted.size).toBe(0);
  });
});

describe('resizing boards', () => {
  it('changes the side that is that dimension, as one undo step, and keeps the grain', () => {
    const editor = new Editor();
    editor.addBoards([board('a')], 'Add');
    // 24 x 12 x 3/4, grain along x (the longer side).
    expect(editor.resizeBoards(['a'], 'length', inchFraction(30))).toBe(true);
    expect(editor.getState().document.boards[0]!.size).toEqual([inchFraction(30), inchFraction(12), inchFraction(0, 3, 4)]);
    expect(editor.getState().undoLabel).toBe('Resize');

    // Width past the length: y becomes the longer side, but the grain still runs along x.
    editor.resizeBoards(['a'], 'width', inchFraction(40));
    const wide = editor.getState().document.boards[0]!;
    expect(wide.size).toEqual([inchFraction(30), inchFraction(40), inchFraction(0, 3, 4)]);
    expect(wide.grain).toBe(0);
    expect(wide.min).toEqual([0, 0, 0]);

    editor.resizeBoards(['a'], 'thickness', mm(18));
    expect(editor.getState().document.boards[0]!.size[2]).toBe(mm(18));

    editor.undo();
    expect(editor.getState().document.boards[0]!.size[2]).toBe(inchFraction(0, 3, 4));
  });

  it('turns down sizes that are not above zero, and does nothing when nothing changes', () => {
    const editor = new Editor();
    editor.addBoards([board('a')], 'Add');
    expect(editor.resizeBoards(['a'], 'length', 0)).toBe(false);
    expect(editor.resizeBoards(['a'], 'width', -5)).toBe(false);
    expect(editor.resizeBoards(['a'], 'length', inchFraction(24))).toBe(false);
  });

  it('resizes several boards at once', () => {
    const editor = new Editor();
    editor.addBoards([board('a'), board('b', 'Board 2')], 'Add');
    editor.resizeBoards(['a', 'b'], 'width', inchFraction(16));
    expect(editor.getState().document.boards.map((item) => item.size[1])).toEqual([inchFraction(16), inchFraction(16)]);
    expect(editor.getState().undoLabel).toBe('Resize of 2 boards');
  });
});

describe('cutting settings', () => {
  it('are saved with the project, undo, and survive a round trip', () => {
    const editor = new Editor();
    editor.setCutting({ kerf: inchFraction(0, 3, 32), layout: 'rip' });
    editor.setCutting({}, { materialId: 'plywood', size: { length: inchFraction(60), width: inchFraction(60) } });
    const { cutting } = editor.getState().document;
    expect(cutting?.kerf).toBe(inchFraction(0, 3, 32));
    expect(cutting?.sheetSizes?.plywood?.length).toBe(inchFraction(60));
    expect(parseDocument(JSON.parse(JSON.stringify(editor.getState().document)))?.cutting).toEqual(cutting);

    editor.setCutting({}, { materialId: 'plywood', size: null });
    expect(editor.getState().document.cutting?.sheetSizes?.plywood).toBeUndefined();
    editor.undo();
    editor.undo();
    expect(editor.getState().document.cutting?.sheetSizes).toBeUndefined();
    expect(editor.getState().undoLabel).toBe('Change cutting settings');
  });

  it('drops saved values that make no sense', () => {
    const doc = parseDocument({ ...EMPTY_DOCUMENT, cutting: { kerf: -1, layout: 'sideways', trim: 5, sheetSizes: { mdf: { length: 0, width: 3 } } } });
    expect(doc?.cutting).toEqual({ trim: 5 });
  });
});

describe('documents', () => {
  it('numbers new boards past the highest number in use', () => {
    const boards = [board('a', 'Board 2'), board('b', 'Left side'), board('c', 'Board 7')];
    const document = { ...EMPTY_DOCUMENT, boards };
    expect(nextBoardName(document)).toBe('Board 8');
  });

  it('refuses saved data that is not a document', () => {
    expect(parseDocument(null)).toBeNull();
    expect(parseDocument({ version: 99, boards: [] })).toBeNull();
    expect(parseDocument({ version: 1, boards: [{ ...board('a'), size: [1, 0, 1] }] })).toBeNull();
    expect(parseDocument({ version: 1, boards: [{ ...board('a'), min: [0.5, 0, 0] }] })).toBeNull();
    expect(parseDocument({ version: 1, boards: [board('a'), board('a')] })).toBeNull();
    expect(parseDocument({ version: 1, boards: [board('a')] })).toEqual({ ...EMPTY_DOCUMENT, boards: [board('a')] });
  });
});

describe('unit settings', () => {
  it('falls back to defaults one field at a time', () => {
    expect(parseUnitSettings(null)).toEqual(DEFAULT_UNIT_SETTINGS);
    expect(parseUnitSettings('nonsense')).toEqual(DEFAULT_UNIT_SETTINGS);
    expect(parseUnitSettings('{"system":"metric","imperialPrecision":7}')).toEqual({
      ...DEFAULT_UNIT_SETTINGS,
      system: 'metric',
    });
  });

  it('uses the usual sheet thickness for each system', () => {
    const editor = new Editor();
    expect(editor.getState().stock).toEqual({ materialId: 'plywood', thickness: inchFraction(0, 3, 4) });
    editor.setUnits({ system: 'metric' });
    expect(editor.getState().stock.thickness).toBe(mm(18));
    // A thickness picked by hand that is not a usual one stays put.
    editor.setStock({ thickness: mm(19) });
    editor.setUnits({ system: 'imperial' });
    expect(editor.getState().stock.thickness).toBe(mm(19));
  });

  it('offers round steps no finer than the display precision', () => {
    const imperial = { ...DEFAULT_UNIT_SETTINGS, imperialPrecision: 16 as const };
    expect(dragStep(imperial)).toBe(inchFraction(0, 1, 16));
    expect(roundSteps(imperial)).toEqual([1, 2, 4, 8, 16].map((den) => inchFraction(0, 1, den)));

    const metric = { ...DEFAULT_UNIT_SETTINGS, system: 'metric' as const, metricPrecision: 0.5 as const };
    expect(roundSteps(metric)).toEqual([mm(10), mm(5), mm(1), mm(0.5)]);
  });
});
