import { describe, expect, it } from 'vitest';
import type { Board } from './board';
import { createCabinet } from './cabinet';
import { EMPTY_DOCUMENT, deserializeDocument, parseDocument, removeItems, serializeDocument, type CabbageDocument } from './document';
import { Editor } from './editor';
import {
  ancestorsOf,
  canParent,
  childrenOf,
  groupItems,
  parentOf,
  setParent,
  shownSelection,
  ungroup,
  withDescendants,
} from './groups';
import { defaultStock } from './materials';
import { addCopies, movePicked, pickedIn, pickedLabel } from './picked';
import { inchFraction } from './units';

function board(id: string, parentId?: string): Board {
  const made: Board = {
    id,
    name: id,
    min: [0, 0, 0],
    size: [inchFraction(24), inchFraction(12), inchFraction(0, 3, 4)],
    thicknessAxis: 2,
    materialId: 'plywood',
  };
  if (parentId) made.parentId = parentId;
  return made;
}

/** A model with a group "g" holding board "a" and cabinet "c", which holds board "n". Board "b" is at the top. */
function model(): CabbageDocument {
  const cabinet = { ...createCabinet('c', 'Base 1', 'base', 'imperial', defaultStock('imperial')), parentId: 'g' };
  return {
    ...EMPTY_DOCUMENT,
    boards: [board('a', 'g'), board('b'), board('n', 'c')],
    cabinets: [cabinet],
    groups: [{ id: 'g', name: 'Group 1' }],
  };
}

describe('what sits inside what', () => {
  it('lists children groups first, then cabinets, then boards', () => {
    const document = model();
    expect(childrenOf(document, null)).toEqual(['g', 'b']);
    expect(childrenOf(document, 'g')).toEqual(['c', 'a']);
    expect(childrenOf(document, 'c')).toEqual(['n']);
    expect(ancestorsOf(document, 'n')).toEqual(['c', 'g']);
    expect([...withDescendants(document, ['g'])].sort()).toEqual(['a', 'c', 'g', 'n']);
  });

  it('never puts an item inside itself or something inside it', () => {
    const document = model();
    expect(canParent(document, ['g'], 'n')).toBe(false);
    expect(canParent(document, ['c'], 'c')).toBe(false);
    expect(canParent(document, ['b'], 'n')).toBe(true);
    expect(canParent(document, ['c/left'], 'g')).toBe(false);
    expect(canParent(document, ['b'], 'c/left')).toBe(false);
    expect(setParent(document, ['g'], 'a')).toBe(document);
  });

  it('moves items in and out, and takes their contents along', () => {
    const document = setParent(model(), ['c'], 'b');
    expect(parentOf(document, 'c')).toBe('b');
    expect(ancestorsOf(document, 'n')).toEqual(['c', 'b']);
    const out = setParent(document, ['c'], null);
    expect(out.cabinets[0]).not.toHaveProperty('parentId');
  });

  it('groups items where they were, and ungroups them back there', () => {
    const grouped = groupItems(model(), ['a', 'c', 'n'])!;
    const inner = grouped.groupId;
    expect(parentOf(grouped.document, inner)).toBe('g');
    expect(childrenOf(grouped.document, inner)).toEqual(['c', 'a']);
    // The board inside the cabinet stays inside the cabinet.
    expect(parentOf(grouped.document, 'n')).toBe('c');
    expect(grouped.document.groups.find((group) => group.id === inner)?.name).toBe('Group 2');

    const { document, freed } = ungroup(grouped.document, [inner]);
    expect(freed.sort()).toEqual(['a', 'c']);
    expect(childrenOf(document, 'g')).toEqual(['c', 'a']);
    expect(document.groups.map((group) => group.id)).toEqual(['g']);
  });

  it('puts items from separate places into a group at the top', () => {
    const grouped = groupItems(model(), ['a', 'b'])!;
    expect(parentOf(grouped.document, grouped.groupId)).toBeNull();
  });

  it('deletes everything inside what is deleted', () => {
    const document = removeItems(model(), new Set(['g']));
    expect(document.boards.map((item) => item.id)).toEqual(['b']);
    expect(document.cabinets).toHaveLength(0);
    expect(document.groups).toHaveLength(0);
  });

  it('moves and copies what is inside along with what is picked', () => {
    const document = model();
    const picked = pickedIn(document, new Set(['g']));
    expect(picked.boards.map((item) => item.id).sort()).toEqual(['a', 'n']);
    expect(picked.cabinets.map((item) => item.id)).toEqual(['c']);
    expect(pickedLabel('Move', picked)).toBe('Move group');

    const moved = movePicked(picked, [inchFraction(10), 0, 0]);
    expect(moved.boards[0]!.min[0]).toBe(inchFraction(10));

    const copied = addCopies(document, picked);
    expect(copied.ids).toHaveLength(1);
    const groupCopy = copied.document.groups.find((group) => group.id === copied.ids[0])!;
    expect(groupCopy.name).toBe('Group 2');
    const inCopy = withDescendants(copied.document, copied.ids);
    expect(inCopy.size).toBe(4);
    expect([...inCopy].some((id) => ['a', 'c', 'n', 'g'].includes(id))).toBe(false);
  });

  it('copies of things inside a group stay in that group', () => {
    const document = model();
    const copied = addCopies(document, pickedIn(document, new Set(['a'])));
    expect(parentOf(copied.document, copied.ids[0]!)).toBe('g');
  });

  it('shows what is inside the selection as selected', () => {
    const document = model();
    const selection = new Set(['c']);
    expect([...shownSelection(document, selection)].sort()).toEqual(['c', 'n']);
    expect(shownSelection(document, selection)).toBe(shownSelection(document, selection));
  });
});

describe('saved groups', () => {
  it('come back from a file as they went in', () => {
    const document = model();
    expect(deserializeDocument(serializeDocument(document))).toEqual(document);
  });

  it('open models from before groups with everything at the top', () => {
    const old = { version: 4, name: 'Old', boards: [board('a')], cabinets: [], guides: [], materials: [] };
    const document = parseDocument(old)!;
    expect(document.version).toBe(5);
    expect(document.groups).toEqual([]);
    expect(childrenOf(document, null)).toEqual(['a']);
  });

  it('drop links to missing parents and loops', () => {
    const raw = {
      version: 5,
      name: 'Odd',
      boards: [board('a', 'gone'), board('b')],
      cabinets: [],
      groups: [
        { id: 'x', name: 'X', parentId: 'y' },
        { id: 'y', name: 'Y', parentId: 'x' },
      ],
      guides: [],
      materials: [],
    };
    const document = parseDocument(raw)!;
    expect(document.boards[0]).not.toHaveProperty('parentId');
    expect(document.groups.every((group) => group.parentId === undefined)).toBe(true);
  });
});

describe('editing groups', () => {
  it('groups, renames, and ungroups the selection as undo steps', () => {
    const editor = new Editor();
    editor.openDocument(model(), false);
    editor.setSelection(['b']);
    expect(editor.groupSelection()).toBe(true);
    const id = [...editor.getState().selection][0]!;
    expect(editor.getState().document.groups.map((group) => group.id)).toContain(id);
    expect(editor.renameGroup(id, '  Island  ')).toBe(true);
    expect(editor.getState().document.groups.find((group) => group.id === id)?.name).toBe('Island');

    expect(editor.ungroupSelection()).toBe(true);
    expect([...editor.getState().selection]).toEqual(['b']);
    expect(editor.getState().undoLabel).toBe('Ungroup');
    editor.undo();
    expect(parentOf(editor.getState().document, 'b')).toBe(id);
  });

  it('puts items into a parent and names the step after it', () => {
    const editor = new Editor();
    editor.openDocument(model(), false);
    expect(editor.setParent(['b'], 'c')).toBe(true);
    expect(editor.getState().undoLabel).toBe('Put into Base 1');
    expect(editor.setParent(['b'], 'c')).toBe(false);
    expect(editor.setParent(['c'], 'n')).toBe(false);
  });

  it('deletes a group with what is inside it', () => {
    const editor = new Editor();
    editor.openDocument(model(), false);
    editor.setSelection(['g']);
    expect(editor.deleteSelection()).toBe(true);
    expect(editor.getState().undoLabel).toBe('Delete group, 2 boards and cabinet');
  });

  it('unlocks a cabinet into a group of its boards that keeps what was inside it', () => {
    const editor = new Editor();
    editor.openDocument(model(), false);
    expect(editor.unlockCabinets(['c'])).toBe(true);
    const document = editor.getState().document;
    const group = document.groups.find((item) => item.id === 'c')!;
    expect(group).toMatchObject({ name: 'Base 1', parentId: 'g' });
    expect(childrenOf(document, 'c')).toContain('n');
    expect(childrenOf(document, 'c').length).toBeGreaterThan(5);
  });
});
