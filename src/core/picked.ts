import type { Board } from './board';
import {
  cabinetBoards,
  isUsualCabinetName,
  moveCabinet,
  nextCabinetName,
  turnCabinet,
  type Cabinet,
} from './cabinet';
import { replaceBoards, replaceCabinets, type CabbageDocument } from './document';
import { nextGroupName, withDescendants, type Group } from './groups';
import { createId } from './id';
import { moveBoard, rotateBoardQuarter } from './transform';
import type { Axis, Vec3L } from './vec';

/**
 * The things an edit applies to: boards that stand alone, and whole cabinets.
 * Moving, copying, and turning work the same way on both, so the tools deal
 * in these and never need to know which is which. Groups come along so that
 * a copy of a group is a group of copies. They have no shape, so moving and
 * turning leave them as they are.
 */
export interface Picked {
  boards: readonly Board[];
  cabinets: readonly Cabinet[];
  groups: readonly Group[];
}

/**
 * The boards, cabinets, and groups among a set of ids, with everything inside
 * them: a group, cabinet, or board carries what sits inside it. Guides are left out.
 */
export function pickedIn(document: CabbageDocument, ids: ReadonlySet<string>): Picked {
  const all = withDescendants(document, ids);
  return {
    boards: document.boards.filter((board) => all.has(board.id)),
    cabinets: document.cabinets.filter((cabinet) => all.has(cabinet.id)),
    groups: document.groups.filter((group) => all.has(group.id)),
  };
}

/** How many solid things are picked: boards and cabinets. Groups have no shape, so they do not count. */
export function pickedCount(picked: Picked): number {
  return picked.boards.length + picked.cabinets.length;
}

export function pickedIds(picked: Picked): string[] {
  return [...picked.boards, ...picked.cabinets, ...picked.groups].map((item) => item.id);
}

/** Every board involved: the ones picked, and the ones the picked cabinets are made of. */
export function pickedSolids(picked: Picked): Board[] {
  return [...picked.boards, ...picked.cabinets.flatMap(cabinetBoards)];
}

export function movePicked(picked: Picked, delta: Vec3L): Picked {
  return {
    boards: picked.boards.map((board) => moveBoard(board, delta)),
    cabinets: picked.cabinets.map((cabinet) => moveCabinet(cabinet, delta)),
    groups: picked.groups,
  };
}

/** True when the picked things can turn about an axis. A cabinet only turns about the upright one. */
export function canTurn(picked: Picked, axis: Axis): boolean {
  return axis === 2 || picked.cabinets.length === 0;
}

/** Turns everything picked in quarter turns. Check `canTurn` first: a cabinet is left as it is about any other axis. */
export function turnPicked(picked: Picked, pivot: Vec3L, axis: Axis, turns: number): Picked {
  return {
    boards: picked.boards.map((board) => rotateBoardQuarter(board, pivot, axis, turns)),
    cabinets: axis === 2 ? picked.cabinets.map((cabinet) => turnCabinet(cabinet, pivot, turns)) : picked.cabinets,
    groups: picked.groups,
  };
}

/** Swaps in new versions of things already in the model, matched by id. */
export function replacePicked(document: CabbageDocument, picked: Picked): CabbageDocument {
  let next = document;
  if (picked.boards.length > 0) next = replaceBoards(next, picked.boards);
  if (picked.cabinets.length > 0) next = replaceCabinets(next, picked.cabinets);
  return next;
}

/**
 * Adds copies to the model under ids of their own. A copied cabinet that
 * still has the name it was given, such as "Base 1", gets the next number,
 * and so does a group called "Group 1". What sits inside what is copied too:
 * a copied item inside another copied item sits inside that copy, and any
 * other copy sits where its original does. The ids returned are the copies
 * that are not inside another copy.
 */
export function addCopies(document: CabbageDocument, picked: Picked): { document: CabbageDocument; ids: string[] } {
  const newIds = new Map<string, string>();
  for (const board of picked.boards) newIds.set(board.id, createId());
  for (const cabinet of picked.cabinets) newIds.set(cabinet.id, createId('c'));
  for (const group of picked.groups) newIds.set(group.id, createId('grp'));
  const outer: string[] = [];
  const copy = <T extends Board | Cabinet | Group>(item: T, changes: Partial<T> = {}): T => {
    const next = { ...item, ...changes, id: newIds.get(item.id)! };
    const parent = item.parentId === undefined ? undefined : newIds.get(item.parentId);
    if (parent !== undefined) next.parentId = parent;
    else outer.push(next.id);
    return next;
  };

  const boards = picked.boards.map((board) => copy(board));
  const cabinets = [...document.cabinets];
  for (const cabinet of picked.cabinets) {
    const name = isUsualCabinetName(cabinet) ? nextCabinetName(cabinets, cabinet.kind) : cabinet.name;
    cabinets.push(copy(cabinet, { name }));
  }
  const groups = [...document.groups];
  for (const group of picked.groups) {
    const name = /^Group \d+$/.test(group.name) ? nextGroupName(groups) : group.name;
    groups.push(copy(group, { name }));
  }
  return {
    document: { ...document, boards: [...document.boards, ...boards], cabinets, groups },
    ids: outer,
  };
}

/** "Move board", "Move 3 boards", "Move cabinet", "Move group", or "Move 4 items" for a mix. */
export function pickedLabel(verb: string, picked: Picked): string {
  const boards = picked.boards.length;
  const cabinets = picked.cabinets.length;
  if (picked.groups.length > 0) return picked.groups.length === 1 ? `${verb} group` : `${verb} ${picked.groups.length} groups`;
  if (boards > 0 && cabinets > 0) return `${verb} ${boards + cabinets} items`;
  const [count, one] = cabinets > 0 ? [cabinets, 'cabinet'] : [boards, 'board'];
  return count === 1 ? `${verb} ${one}` : `${verb} ${count} ${one}s`;
}
