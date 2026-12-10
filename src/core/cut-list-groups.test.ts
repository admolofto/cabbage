import { describe, expect, it } from 'vitest';
import type { Board } from './board';
import { createCabinet } from './cabinet';
import { buildCutList, buildCutListByGroup, cutListByGroupCsv, type CutGroup } from './cut-list';
import { EMPTY_DOCUMENT, modelBoards, type CabbageDocument } from './document';
import { defaultStock } from './materials';
import { DEFAULT_UNIT_SETTINGS, inchFraction } from './units';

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

/**
 * Kitchen (group) holds Sink wall (group) and board "k". Sink wall holds the
 * cabinet "Base 1", which holds board "n". Board "m" sits inside board "k".
 * Board "loose" is at the top.
 */
function model(): CabbageDocument {
  const cabinet = { ...createCabinet('c', 'Base 1', 'base', 'imperial', defaultStock('imperial')), parentId: 'sink' };
  return {
    ...EMPTY_DOCUMENT,
    boards: [board('k', 'kitchen'), board('m', 'k'), board('n', 'c'), board('loose')],
    cabinets: [cabinet],
    groups: [
      { id: 'kitchen', name: 'Kitchen' },
      { id: 'sink', name: 'Sink wall', parentId: 'kitchen' },
    ],
  };
}

const boardIds = (groups: readonly CutGroup[]) =>
  groups.flatMap((group) => group.parts.flatMap((part) => part.boardIds)).sort();

describe('cut list by group', () => {
  it('gives each group and cabinet its own list, in tree order, with parts in no group last', () => {
    const sections = buildCutListByGroup(model());
    expect(sections.map((section) => section.path.join(' / '))).toEqual([
      'Kitchen',
      'Kitchen / Sink wall / Base 1',
      'Not in a group',
    ]);
    // Sink wall holds nothing but the cabinet, so it gets no list of its own.
    expect(boardIds(sections[0]!.groups)).toEqual(['k', 'm']);
    expect(boardIds(sections[2]!.groups)).toEqual(['loose']);
    const cabinetParts = boardIds(sections[1]!.groups);
    expect(cabinetParts).toContain('n');
    expect(cabinetParts.filter((id) => id.startsWith('c/')).length).toBeGreaterThan(0);
  });

  it('counts every part exactly once, the same as the list all together', () => {
    const document = model();
    const sections = buildCutListByGroup(document);
    const all = sections.flatMap((section) => boardIds(section.groups)).sort();
    expect(all).toEqual(boardIds(buildCutList(document)));
    expect(all.length).toBe(modelBoards(document).length);
    expect(sections.reduce((total, section) => total + section.pieces, 0)).toBe(all.length);
  });

  it('is one list of parts in no group when the model has no groups', () => {
    const document: CabbageDocument = { ...EMPTY_DOCUMENT, boards: [board('a'), board('b')] };
    const sections = buildCutListByGroup(document);
    expect(sections).toHaveLength(1);
    expect(sections[0]!.id).toBeNull();
    expect(sections[0]!.pieces).toBe(2);
  });

  it('names the group in the first column of the spreadsheet', () => {
    const lines = cutListByGroupCsv(buildCutListByGroup(model()), DEFAULT_UNIT_SETTINGS).split('\r\n');
    expect(lines[0]!.startsWith('Group,Material,')).toBe(true);
    expect(lines.some((line) => line.startsWith('Kitchen / Sink wall / Base 1,'))).toBe(true);
    expect(lines.some((line) => line.startsWith('Not in a group,'))).toBe(true);
  });
});
