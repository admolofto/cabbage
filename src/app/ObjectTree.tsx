import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cabinetBoards } from '../core/cabinet';
import type { CabbageDocument } from '../core/document';
import type { Editor, ToolId } from '../core/editor';
import {
  ancestorsOf,
  canParent,
  childrenOf,
  outermost,
  parentOf,
  treeItem,
  treeItemKind,
  type TreeItemKind,
} from '../core/groups';
import { CloseIcon } from './icons';
import { tip } from './Tooltips';

type RowKind = 'root' | TreeItemKind | 'parts' | 'part' | 'guides' | 'guide';

interface Row {
  /** Unique among rows. An item's row uses the item's id. */
  key: string;
  kind: RowKind;
  /** The item, part, or guide the row stands for. Null for the root and the folders of parts and guides. */
  id: string | null;
  /** For a part, or the folder of a cabinet's parts: the cabinet. */
  cabinetId?: string;
  name: string;
  depth: number;
  /** How many rows sit directly under this one. */
  count: number;
  open: boolean;
}

/** Folders that start open. A cabinet starts closed, since most of what is inside is its own parts. */
const OPEN_AT_FIRST: Record<RowKind, boolean> = {
  root: true,
  group: true,
  board: true,
  cabinet: false,
  parts: false,
  part: false,
  guides: false,
  guide: false,
};

const AXIS_NAMES = ['X', 'Y', 'Z'] as const;
const ROOT_KEY = '#root';
const GUIDES_KEY = '#guides';
const NOTHING: ReadonlySet<string> = new Set();
const partsKey = (cabinetId: string) => `${cabinetId}#parts`;

/** Tools that ignore the selection. Picking something in the tree goes back to Select first. */
const CLEARING_TOOLS: ReadonlySet<ToolId> = new Set(['board', 'cabinet', 'pull', 'tape']);

/** Moving the pointer this far with the button down starts a drag. */
const DRAG_START = 4;

function isOpen(overrides: ReadonlyMap<string, boolean>, key: string, kind: RowKind): boolean {
  return overrides.get(key) ?? OPEN_AT_FIRST[kind];
}

/** The rows of the tree as they show, top to bottom: open folders show what is inside them. */
function buildRows(document: CabbageDocument, overrides: ReadonlyMap<string, boolean>): Row[] {
  const rows: Row[] = [];
  const top = childrenOf(document, null);
  rows.push({ key: ROOT_KEY, kind: 'root', id: null, name: document.name, depth: 0, count: top.length, open: true });

  const visit = (id: string, depth: number) => {
    const kind = treeItemKind(document, id)!;
    const item = treeItem(document, id)!;
    const inside = childrenOf(document, id);
    const parts = kind === 'cabinet' ? cabinetBoards(document.cabinets.find((cabinet) => cabinet.id === id)!) : [];
    const count = inside.length + (parts.length > 0 ? 1 : 0);
    const open = count > 0 && isOpen(overrides, id, kind);
    rows.push({ key: id, kind, id, name: item.name, depth, count, open });
    if (!open) return;
    for (const child of inside) visit(child, depth + 1);
    if (parts.length > 0) {
      const key = partsKey(id);
      const partsOpen = isOpen(overrides, key, 'parts');
      rows.push({ key, kind: 'parts', id: null, cabinetId: id, name: 'Parts', depth: depth + 1, count: parts.length, open: partsOpen });
      if (partsOpen) {
        for (const part of parts) {
          rows.push({ key: part.id, kind: 'part', id: part.id, cabinetId: id, name: part.name, depth: depth + 2, count: 0, open: false });
        }
      }
    }
  };
  for (const id of top) visit(id, 1);

  const { guides } = document;
  if (guides.length > 0) {
    const open = isOpen(overrides, GUIDES_KEY, 'guides');
    rows.push({ key: GUIDES_KEY, kind: 'guides', id: null, name: 'Guides', depth: 1, count: guides.length, open });
    if (open) {
      for (const guide of guides) {
        rows.push({ key: guide.id, kind: 'guide', id: guide.id, name: `Guide along ${AXIS_NAMES[guide.axis]}`, depth: 2, count: 0, open: false });
      }
    }
  }
  return rows;
}

/** Where a drop on a row puts things: inside that item, or at the top for the root. Undefined when nothing can go there. */
function dropParent(row: Row | undefined): string | null | undefined {
  if (!row) return null;
  if (row.kind === 'root') return null;
  if (row.kind === 'group' || row.kind === 'cabinet' || row.kind === 'board') return row.id;
  // A cabinet's parts stand for the cabinet.
  if (row.kind === 'parts' || row.kind === 'part') return row.cabinetId;
  return undefined;
}

interface Press {
  row: Row;
  x: number;
  y: number;
  additive: boolean;
}

interface Drag {
  ids: string[];
  label: string;
  x: number;
  y: number;
  /** The row the pointer is over, or null over the empty space below the rows. */
  overKey: string | null;
  /** Where letting go puts things, or undefined when it cannot go there. */
  target: string | null | undefined;
}

interface ObjectTreeProps {
  editor: Editor;
  document: CabbageDocument;
  selection: ReadonlySet<string>;
  highlighted: ReadonlySet<string>;
  hovered: string | null;
  tool: ToolId;
  onClose: () => void;
}

/**
 * Every object in the model as a tree: groups, cabinets, and boards, with
 * whatever sits inside each one, a cabinet's own parts, and the guides.
 * Clicking a row selects it in the view, and selecting in the view shows in
 * the tree. Dragging rows onto another row puts them inside it, and dragging
 * them onto the top row, or the space below the rows, takes them out to the
 * top of the model. Double-clicking a name renames it.
 */
export function ObjectTree({ editor, document, selection, highlighted, hovered, tool, onClose }: ObjectTreeProps) {
  const [overrides, setOverrides] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [renaming, setRenaming] = useState<{ key: string; value: string } | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const press = useRef<Press | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const rows = useMemo(() => buildRows(document, overrides), [document, overrides]);
  const rowsByKey = useMemo(() => new Map(rows.map((row) => [row.key, row])), [rows]);

  // Whatever is selected, in the view or the cut list, is shown: the folders it is in open up.
  // This happens as the selection changes, so a folder closed by hand afterwards stays closed.
  const [revealedFor, setRevealedFor] = useState({ selection: NOTHING, highlighted: NOTHING });
  if (revealedFor.selection !== selection || revealedFor.highlighted !== highlighted) {
    setRevealedFor({ selection, highlighted });
    const reveal: string[] = [];
    for (const id of selection) {
      if (document.guides.some((guide) => guide.id === id)) reveal.push(GUIDES_KEY);
      else reveal.push(...ancestorsOf(document, id));
    }
    for (const partId of highlighted) {
      const cabinetId = partId.slice(0, partId.indexOf('/'));
      reveal.push(cabinetId, partsKey(cabinetId), ...ancestorsOf(document, cabinetId));
    }
    if (!reveal.every((key) => overrides.get(key) === true)) {
      const next = new Map(overrides);
      for (const key of reveal) next.set(key, true);
      setOverrides(next);
    }
  }

  // ...and scrolled to, once each time the selection changes.
  const scrolledFor = useRef<unknown>(null);
  useLayoutEffect(() => {
    const marker = highlighted.size > 0 ? highlighted : selection;
    if (scrolledFor.current === marker || marker.size === 0) return;
    const row = listRef.current?.querySelector('[data-state="selected"]');
    if (!row) return;
    scrolledFor.current = marker;
    row.scrollIntoView({ block: 'nearest' });
  });

  const toggle = (row: Row) => {
    setOverrides((current) => new Map(current).set(row.key, !row.open));
  };

  /** What a click on a row picks. */
  const choose = (row: Row, additive: boolean) => {
    if (row.kind === 'root' || row.kind === 'guides') {
      editor.setSelection([]);
      return;
    }
    if (row.kind === 'parts') {
      toggle(row);
      return;
    }
    if (CLEARING_TOOLS.has(tool)) editor.setTool('select');
    if (row.kind === 'part') {
      const parts = new Set(additive ? highlighted : []);
      if (!parts.delete(row.id!)) parts.add(row.id!);
      if (parts.size === 0) editor.setSelection([]);
      else editor.highlightParts(parts, [...parts].map((id) => id.slice(0, id.indexOf('/'))));
      return;
    }
    if (additive) editor.toggleSelected(row.id!);
    else editor.setSelection([row.id!]);
  };

  /** What dragging a row carries: the whole selection when the row is part of it, otherwise only that row. */
  const carried = (row: Row): string[] => {
    if (!selection.has(row.id!)) return [row.id!];
    return outermost(
      document,
      [...selection].filter((id) => treeItemKind(document, id) !== undefined),
    );
  };

  const rowAt = (x: number, y: number): { key: string | null; inList: boolean } => {
    const element = globalThis.document.elementFromPoint(x, y);
    const list = listRef.current;
    if (!element || !list || !list.contains(element)) return { key: null, inList: false };
    const rowElement = element.closest<HTMLElement>('[data-key]');
    return { key: rowElement?.dataset.key ?? null, inList: true };
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || renaming) return;
    const target = event.target as HTMLElement;
    if (target.closest('button, input')) return;
    const key = target.closest<HTMLElement>('[data-key]')?.dataset.key;
    const row = key === undefined ? undefined : rowsByKey.get(key);
    if (!row) return;
    press.current = { row, x: event.clientX, y: event.clientY, additive: event.shiftKey || event.ctrlKey || event.metaKey };
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const pressed = press.current;
    if (!pressed) {
      const key = (event.target as HTMLElement).closest<HTMLElement>('[data-key]')?.dataset.key;
      const row = key === undefined ? undefined : rowsByKey.get(key);
      const id = row?.kind === 'cabinet' || row?.kind === 'board' ? row.id : row?.kind === 'part' ? row.cabinetId! : null;
      editor.setHovered(id ?? null);
      return;
    }
    const draggable = pressed.row.kind === 'group' || pressed.row.kind === 'cabinet' || pressed.row.kind === 'board';
    if (!draggable) return;
    if (!drag && Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) < DRAG_START) return;
    // Only a drag holds on to the pointer, so a plain click or double-click still lands on its row.
    if (!drag) event.currentTarget.setPointerCapture(event.pointerId);

    const ids = drag?.ids ?? carried(pressed.row);
    const label = drag?.label ?? (ids.length === 1 ? (treeItem(document, ids[0]!)?.name ?? '') : `${ids.length} items`);
    const { key, inList } = rowAt(event.clientX, event.clientY);
    let target: string | null | undefined = undefined;
    if (inList) {
      target = dropParent(key === null ? undefined : rowsByKey.get(key));
      // Letting go where everything already is would change nothing.
      if (target !== undefined && (!canParent(document, ids, target) || ids.every((id) => parentOf(document, id) === target))) {
        target = undefined;
      }
    }
    setDrag({ ids, label, x: event.clientX, y: event.clientY, overKey: inList ? key : null, target });
    editor.setHovered(null);

    // Near the top or bottom edge, the list scrolls to reach rows out of sight.
    const list = listRef.current;
    if (list) {
      const bounds = list.getBoundingClientRect();
      if (event.clientY < bounds.top + 24) list.scrollTop -= 10;
      else if (event.clientY > bounds.bottom - 24) list.scrollTop += 10;
    }
  };

  const finish = (event: React.PointerEvent<HTMLDivElement>, apply: boolean) => {
    const pressed = press.current;
    press.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (!pressed) return;
    if (drag) {
      setDrag(null);
      if (apply && drag.target !== undefined && editor.setParent(drag.ids, drag.target) && drag.target !== null) {
        // What was dropped stays in sight: the row it went into opens.
        const target = drag.target;
        setOverrides((current) => new Map(current).set(target, true));
      }
      return;
    }
    if (apply) choose(pressed.row, pressed.additive);
  };

  const startRename = (row: Row) => {
    if (row.kind === 'root' || row.kind === 'group' || row.kind === 'cabinet' || row.kind === 'board') {
      setRenaming({ key: row.key, value: row.name });
    }
  };

  const commitRename = () => {
    if (!renaming) return;
    const row = rowsByKey.get(renaming.key);
    const name = renaming.value.trim();
    setRenaming(null);
    if (!row || name === '' || name === row.name) return;
    if (row.kind === 'root') editor.renameProject(name);
    else if (row.kind === 'group') editor.renameGroup(row.id!, name);
    else if (row.kind === 'cabinet') editor.renameCabinets([row.id!], name);
    else if (row.kind === 'board') editor.renameBoards([row.id!], name);
  };

  const stateOf = (row: Row): 'selected' | 'inside' | undefined => {
    if (row.kind === 'part') {
      if (highlighted.has(row.id!)) return 'selected';
      return selection.has(row.cabinetId!) || ancestorsOf(document, row.cabinetId!).some((id) => selection.has(id))
        ? 'inside'
        : undefined;
    }
    if (row.id === null) return undefined;
    if (selection.has(row.id) && highlighted.size === 0) return 'selected';
    if (row.kind === 'guide') return undefined;
    return ancestorsOf(document, row.id).some((id) => selection.has(id)) || selection.has(row.id) ? 'inside' : undefined;
  };

  const anyGroupSelected = [...selection].some((id) => treeItemKind(document, id) === 'group');
  const anyItemSelected = [...selection].some((id) => treeItemKind(document, id) !== undefined);
  const items = [...document.boards, ...document.cabinets, ...document.groups];
  const nothingYet = items.length === 0;
  // How to nest things is said until the first time something is, and then stays out of the way.
  const neverNested = items.length > 1 && items.every((item) => item.parentId === undefined);

  return (
    <aside className="object-tree" aria-label="Objects">
      <header className="dock-header">
        <h2>Objects</h2>
        <div className="dock-actions">
          {anyItemSelected && (
            <button
              type="button"
              className="quiet-button"
              onClick={() => editor.groupSelection()}
              {...tip('Put the selection into a new group', { keys: 'Ctrl G' })}
            >
              Group
            </button>
          )}
          {anyGroupSelected && (
            <button
              type="button"
              className="quiet-button"
              onClick={() => editor.ungroupSelection()}
              {...tip('Take the group apart', { keys: 'Ctrl Shift G', note: 'What is inside stays in the model.' })}
            >
              Ungroup
            </button>
          )}
          <button
            type="button"
            className="icon-button"
            aria-label="Close objects"
            onClick={onClose}
            {...tip('Close', { keys: 'N' })}
          >
            <CloseIcon />
          </button>
        </div>
      </header>
      <div
        ref={listRef}
        className="object-tree-list"
        role="tree"
        aria-label="Objects in the model"
        data-dragging={drag ? true : undefined}
        data-drop-root={drag && drag.overKey === null && drag.target === null ? true : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(event) => finish(event, true)}
        onPointerCancel={(event) => finish(event, false)}
        onPointerLeave={() => {
          if (!press.current) editor.setHovered(null);
        }}
      >
        {rows.map((row) => {
          const state = stateOf(row);
          const dropHere = drag !== null && drag.overKey === row.key && drag.target !== undefined;
          const dragged = drag !== null && row.id !== null && drag.ids.includes(row.id);
          const isHovered = hovered !== null && row.kind !== 'part' && row.id === hovered;
          return (
            <div
              key={row.key}
              className="tree-row"
              role="treeitem"
              aria-level={row.depth + 1}
              aria-expanded={row.count > 0 && row.kind !== 'part' ? row.open : undefined}
              aria-selected={state === 'selected'}
              data-key={row.key}
              data-kind={row.kind}
              data-state={state}
              data-drop={dropHere || undefined}
              data-dragged={dragged || undefined}
              data-hovered={(isHovered && !drag) || undefined}
              style={{ paddingLeft: 6 + row.depth * 16 }}
              onDoubleClick={() => (row.kind === 'parts' || row.kind === 'guides' ? undefined : startRename(row))}
            >
              {row.count > 0 && row.kind !== 'root' ? (
                <button
                  type="button"
                  className="tree-caret"
                  aria-label={row.open ? `Close ${row.name}` : `Open ${row.name}`}
                  data-open={row.open || undefined}
                  onClick={() => toggle(row)}
                >
                  <CaretIcon />
                </button>
              ) : (
                <span className="tree-caret-space" />
              )}
              <RowIcon kind={row.kind} />
              {renaming?.key === row.key ? (
                <input
                  className="tree-rename"
                  value={renaming.value}
                  autoFocus
                  onFocus={(event) => event.currentTarget.select()}
                  onChange={(event) => setRenaming({ key: row.key, value: event.currentTarget.value })}
                  onBlur={commitRename}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') commitRename();
                    else if (event.key === 'Escape') setRenaming(null);
                    event.stopPropagation();
                  }}
                />
              ) : (
                <span className="tree-name" title={row.name}>
                  {row.name}
                </span>
              )}
              {(row.kind === 'group' || row.kind === 'parts' || row.kind === 'guides') && (
                <span className="tree-count">{row.count}</span>
              )}
            </div>
          );
        })}
        <div className="tree-tail" />
      </div>
      {nothingYet && <p className="dock-hint">Every board, cabinet, and group you add is listed here.</p>}
      {neverNested && (
        <p className="dock-hint">
          Drag a row onto another to put it inside. Drag it to the top row to take it out again.
        </p>
      )}
      {drag && (
        <div className="tree-ghost" style={{ left: drag.x + 14, top: drag.y + 10 }} data-blocked={drag.target === undefined || undefined}>
          {drag.label}
          {drag.target !== undefined && (
            <span className="tree-ghost-to">
              {' '}
              into {drag.target === null ? 'the top' : (treeItem(document, drag.target)?.name ?? '')}
            </span>
          )}
        </div>
      )}
    </aside>
  );
}

function CaretIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M4 2.5L8 6l-4 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function RowIcon({ kind }: { kind: RowKind }) {
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };
  let shape: React.JSX.Element;
  switch (kind) {
    case 'root':
      shape = (
        <>
          <path {...common} d="M8 1.8l5.5 3v6.4L8 14.2l-5.5-3V4.8z" />
          <path {...common} d="M2.5 4.8L8 7.8l5.5-3M8 7.8v6.4" />
        </>
      );
      break;
    case 'group':
    case 'parts':
    case 'guides':
      shape = <path {...common} d="M1.8 4.2c0-.7.5-1.2 1.2-1.2h3l1.4 1.6H13c.7 0 1.2.5 1.2 1.2v6.2c0 .7-.5 1.2-1.2 1.2H3c-.7 0-1.2-.5-1.2-1.2z" />;
      break;
    case 'cabinet':
      shape = (
        <>
          <rect {...common} x="2.5" y="2" width="11" height="12" rx="0.8" />
          <path {...common} d="M2.5 6h11M8 6v8" />
        </>
      );
      break;
    case 'board':
    case 'part':
      shape = <rect {...common} x="1.8" y="5.5" width="12.4" height="5" rx="0.6" />;
      break;
    case 'guide':
      shape = <path {...common} strokeDasharray="2 2" d="M1.8 8h12.4" />;
      break;
  }
  return (
    <svg className="tree-icon" data-kind={kind} width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      {shape}
    </svg>
  );
}
