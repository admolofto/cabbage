import type { Board } from './board';
import type { Cabinet } from './cabinet';
import type { CabbageDocument } from './document';
import { createId } from './id';

/**
 * A group: a named folder for boards, cabinets, and other groups. It has no
 * shape of its own. It exists to keep a model in order ("Sink wall", "Island")
 * and to move, turn, copy, or delete everything in it at once.
 */
export interface Group {
  id: string;
  name: string;
  /** The item this group sits inside. Left out, it is at the top of the model. */
  parentId?: string;
}

/**
 * Anything that can sit inside something else, or have things inside it: a
 * group, a cabinet, or a board that stands alone. Any of them can be a parent.
 * A board fastened to a cabinet, such as a filler or a nailer, can sit inside
 * that cabinet and go wherever it goes. The boards a cabinet is made of are
 * not items: they come and go with the cabinet's sizes.
 */
export type TreeItem = Group | Cabinet | Board;

export type TreeItemKind = 'group' | 'cabinet' | 'board';

interface Tree {
  /** Every item by id. */
  items: Map<string, TreeItem>;
  kinds: Map<string, TreeItemKind>;
  /** The items inside each item, and at the top under null: groups, then cabinets, then boards, each in model order. */
  children: Map<string | null, string[]>;
}

const treeCache = new WeakMap<CabbageDocument, Tree>();

function tree(document: CabbageDocument): Tree {
  let built = treeCache.get(document);
  if (built) return built;
  const items = new Map<string, TreeItem>();
  const kinds = new Map<string, TreeItemKind>();
  const add = (item: TreeItem, kind: TreeItemKind) => {
    items.set(item.id, item);
    kinds.set(item.id, kind);
  };
  for (const group of document.groups) add(group, 'group');
  for (const cabinet of document.cabinets) add(cabinet, 'cabinet');
  for (const board of document.boards) add(board, 'board');
  const children = new Map<string | null, string[]>([[null, []]]);
  for (const [id, item] of items) {
    // A link to something that is not in the model counts as no link at all.
    const parent = item.parentId !== undefined && items.has(item.parentId) ? item.parentId : null;
    let list = children.get(parent);
    if (!list) children.set(parent, (list = []));
    list.push(id);
  }
  built = { items, kinds, children };
  treeCache.set(document, built);
  return built;
}

export function treeItem(document: CabbageDocument, id: string): TreeItem | undefined {
  return tree(document).items.get(id);
}

export function treeItemKind(document: CabbageDocument, id: string): TreeItemKind | undefined {
  return tree(document).kinds.get(id);
}

/** The items directly inside an item, or at the top of the model for null. */
export function childrenOf(document: CabbageDocument, id: string | null): readonly string[] {
  return tree(document).children.get(id) ?? [];
}

/** The item an item sits inside, or null at the top of the model. */
export function parentOf(document: CabbageDocument, id: string): string | null {
  const parent = tree(document).items.get(id)?.parentId;
  return parent !== undefined && tree(document).items.has(parent) ? parent : null;
}

/** The items an item sits inside, nearest first. */
export function ancestorsOf(document: CabbageDocument, id: string): string[] {
  const found: string[] = [];
  let parent = parentOf(document, id);
  while (parent !== null && !found.includes(parent)) {
    found.push(parent);
    parent = parentOf(document, parent);
  }
  return found;
}

/**
 * The ids given, and everything inside any of them, however deep. Ids that are
 * not items, such as guides, are kept as they are.
 */
export function withDescendants(document: CabbageDocument, ids: Iterable<string>): Set<string> {
  const found = new Set<string>();
  const queue = [...ids];
  while (queue.length > 0) {
    const id = queue.pop()!;
    if (found.has(id)) continue;
    found.add(id);
    queue.push(...childrenOf(document, id));
  }
  return found;
}

/** The ids given that do not sit inside another one of them. Moving these moves them all. */
export function outermost(document: CabbageDocument, ids: Iterable<string>): string[] {
  const set = new Set(ids);
  return [...set].filter((id) => !ancestorsOf(document, id).some((ancestor) => set.has(ancestor)));
}

/**
 * True when every item named can be put inside the parent, or at the top for
 * null: they are all items, the parent is one too, and none of them would end
 * up inside itself.
 */
export function canParent(document: CabbageDocument, ids: readonly string[], parentId: string | null): boolean {
  const { items } = tree(document);
  if (ids.length === 0 || !ids.every((id) => items.has(id))) return false;
  if (parentId === null) return true;
  if (!items.has(parentId)) return false;
  return !withDescendants(document, ids).has(parentId);
}

function withParent<T extends TreeItem>(item: T, parentId: string | null): T {
  if ((item.parentId ?? null) === parentId) return item;
  const next = { ...item };
  if (parentId === null) delete next.parentId;
  else next.parentId = parentId;
  return next;
}

/** Applies a change to items of every kind, by id. Untouched lists stay the very same arrays. */
function mapItems(document: CabbageDocument, change: (item: TreeItem) => TreeItem): CabbageDocument {
  const remap = <T extends TreeItem>(list: readonly T[]): readonly T[] => {
    let changed = false;
    const next = list.map((item) => {
      const after = change(item) as T;
      if (after !== item) changed = true;
      return after;
    });
    return changed ? next : list;
  };
  const groups = remap(document.groups);
  const cabinets = remap(document.cabinets);
  const boards = remap(document.boards);
  if (groups === document.groups && cabinets === document.cabinets && boards === document.boards) return document;
  return { ...document, groups, cabinets, boards };
}

/**
 * Puts items inside a parent, or at the top of the model for null. Whatever
 * was inside them comes along. Returns the document unchanged when the move
 * is not allowed. See `canParent`.
 */
export function setParent(document: CabbageDocument, ids: readonly string[], parentId: string | null): CabbageDocument {
  if (!canParent(document, ids, parentId)) return document;
  const moving = new Set(ids);
  return mapItems(document, (item) => (moving.has(item.id) ? withParent(item, parentId) : item));
}

/** "Group 1", "Group 2", and so on, never reusing a number still in the model. */
export function nextGroupName(groups: readonly Group[]): string {
  let highest = 0;
  for (const group of groups) {
    const match = /^Group (\d+)$/.exec(group.name);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return `Group ${highest + 1}`;
}

/**
 * Puts items into a new group. The group goes where they were when they were
 * all in the same place, and at the top of the model otherwise. Items inside
 * other items named stay where they are, inside those.
 */
export function groupItems(
  document: CabbageDocument,
  ids: Iterable<string>,
): { document: CabbageDocument; groupId: string } | null {
  const { items } = tree(document);
  const tops = outermost(
    document,
    [...ids].filter((id) => items.has(id)),
  );
  if (tops.length === 0) return null;
  const parents = new Set(tops.map((id) => parentOf(document, id)));
  const parent = parents.size === 1 ? [...parents][0]! : null;
  const group: Group = withParent({ id: createId('grp'), name: nextGroupName(document.groups) }, parent);
  const withGroup = { ...document, groups: [...document.groups, group] };
  return { document: setParent(withGroup, tops, group.id), groupId: group.id };
}

/**
 * Takes groups apart. What was inside each goes to where the group was, and
 * the group itself is removed. Returns what was inside them.
 */
export function ungroup(document: CabbageDocument, ids: Iterable<string>): { document: CabbageDocument; freed: string[] } {
  const wanted = new Set(ids);
  const groups = document.groups.filter((group) => wanted.has(group.id));
  if (groups.length === 0) return { document, freed: [] };
  // A group inside another group being taken apart empties all the way out.
  const destination = (id: string): string | null => {
    let parent = parentOf(document, id);
    while (parent !== null && wanted.has(parent) && treeItemKind(document, parent) === 'group') {
      parent = parentOf(document, parent);
    }
    return parent;
  };
  const removed = new Set(groups.map((group) => group.id));
  const freed: string[] = [];
  const next = mapItems(document, (item) => {
    const parent = parentOf(document, item.id);
    if (parent === null || !removed.has(parent) || removed.has(item.id)) return item;
    freed.push(item.id);
    return withParent(item, destination(item.id));
  });
  return { document: { ...next, groups: next.groups.filter((group) => !removed.has(group.id)) }, freed };
}

export function renameGroup(document: CabbageDocument, id: string, name: string): CabbageDocument {
  const trimmed = name.trim();
  if (trimmed === '') return document;
  let changed = false;
  const groups = document.groups.map((group) => {
    if (group.id !== id || group.name === trimmed) return group;
    changed = true;
    return { ...group, name: trimmed };
  });
  return changed ? { ...document, groups } : document;
}

/**
 * Puts the links between items in order after loading: a link to something
 * that is not there, or one that would put an item inside itself, is dropped,
 * and that item goes to the top of the model.
 */
export function tidyParents(document: CabbageDocument): CabbageDocument {
  const { items } = tree(document);
  const keep = (item: TreeItem): boolean => {
    const seen = new Set<string>([item.id]);
    let parent = item.parentId;
    while (parent !== undefined) {
      if (seen.has(parent)) return false;
      const next = items.get(parent);
      if (!next) return false;
      seen.add(parent);
      parent = next.parentId;
    }
    return true;
  };
  return mapItems(document, (item) => (item.parentId === undefined || keep(item) ? item : withParent(item, null)));
}

/** Reads a saved group. The link to its parent is checked later, with everything else loaded. */
export function parseGroup(value: unknown): Group | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== 'string' || raw.id.includes('/') || typeof raw.name !== 'string') return null;
  const group: Group = { id: raw.id, name: raw.name.trim() === '' ? 'Group' : raw.name };
  if (typeof raw.parentId === 'string') group.parentId = raw.parentId;
  return group;
}

/** Reads the parent link saved on a board or cabinet. */
export function parseParentId(value: unknown): { parentId?: string } {
  if (!value || typeof value !== 'object') return {};
  const parentId = (value as Record<string, unknown>).parentId;
  return typeof parentId === 'string' ? { parentId } : {};
}

const shownCache = new WeakMap<ReadonlySet<string>, { document: CabbageDocument; shown: ReadonlySet<string> }>();

/**
 * What is drawn as selected: the selection, and everything inside what is
 * selected. A selected group shows as its contents, since it has no shape.
 */
export function shownSelection(document: CabbageDocument, selection: ReadonlySet<string>): ReadonlySet<string> {
  if (selection.size === 0) return selection;
  const cached = shownCache.get(selection);
  if (cached && cached.document === document) return cached.shown;
  const shown = withDescendants(document, selection);
  shownCache.set(selection, { document, shown });
  return shown;
}

/**
 * What the detail panels show for a selection: the boards and cabinets picked,
 * and for a picked group, the boards and cabinets inside it. A cabinet keeps
 * its own panel even when something sits inside it.
 */
export function panelItems(document: CabbageDocument, selection: ReadonlySet<string>): Set<string> {
  const groups = [...selection].filter((id) => treeItemKind(document, id) === 'group');
  if (groups.length === 0) return new Set(selection);
  return new Set([...selection, ...withDescendants(document, groups)]);
}
