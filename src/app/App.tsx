import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { boardDimensions } from '../core/board';
import { usualSize } from '../core/cabinet';
import { modelBoards } from '../core/document';
import type { Editor, EditorState, ToolId } from '../core/editor';
import { panelItems, withDescendants } from '../core/groups';
import { formatLength, formatLengthParts, type Length } from '../core/units';
import type { ToolManager } from '../tools/tool-manager';
import { CabinetPanel } from './CabinetPanel';
import { CutListPanel } from './CutListPanel';
import type { ViewName } from '../viewport/camera-math';
import type { FloorPoint } from '../viewport/engine';
import { Viewport, type ViewportHandle } from '../viewport/Viewport';
import { HelpPanel } from './HelpPanel';
import { Inspector, MixedPanel } from './Inspector';
import { MeasureTape } from './MeasureTape';
import { ObjectTree } from './ObjectTree';
import { ProjectBar, ReplaceDialog, useProject } from './ProjectBar';
import { StockPicker } from './StockPicker';
import { TooltipLayer, tip } from './Tooltips';
import { UnitsMenu } from './UnitsMenu';
import { WelcomeCard } from './WelcomeCard';
import { FitIcon, FrontsIcon, HelpIcon, LogoMark, RedoIcon, UndoIcon } from './icons';
import { TOOL_GROUPS, TOOL_LABELS } from './tool-list';

/** Holds "no" while the object tree is closed. It starts open, except where it would cover most of the view. */
const TREE_OPEN_KEY = 'cabbage.tree-open';
/** How much of the window's height the cut list takes, from 0 to 1. */
const CUT_LIST_SHARE_KEY = 'cabbage.cutlist.share';
/** The same width at which the stylesheet lets the object tree cover the view instead of sitting beside it. */
const NARROW = '(max-width: 860px)';

const VIEWS: readonly { view: ViewName; label: string; note: string }[] = [
  { view: 'home', label: 'Home', note: 'From the front and a little to the right' },
  { view: 'front', label: 'Front', note: 'Straight at the front' },
  { view: 'right', label: 'Right', note: 'From the right side' },
  { view: 'top', label: 'Top', note: 'Looking down' },
];

const NAVIGATION_HINTS: Partial<Record<ToolId, string>> = {
  orbit: 'Drag to orbit. Scroll to zoom toward the cursor. Hold Shift and drag to pan.',
  pan: 'Drag to pan. Scroll to zoom toward the cursor.',
};

/** Tools that measure nothing themselves, so the status bar gives the size of the selection instead. */
const SELECTION_TOOLS: ReadonlySet<ToolId> = new Set(['select', 'orbit', 'pan']);

function readFlag(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeFlag(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage can be unavailable. The choice simply lasts until the page is left.
  }
}

function readCutListShare(): number {
  const share = Number(readFlag(CUT_LIST_SHARE_KEY));
  return share >= 0.2 && share <= 0.8 ? share : 0.5;
}

function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

/** The selection in a few words for the status bar: its name and its size, or how many things it is. */
function describeSelection({ selection, document, units }: EditorState): { name: string; size: string } | null {
  if (selection.size === 0) return null;
  if (selection.size > 1) return { name: 'Selected', size: `${selection.size} items` };
  const sizes = (lengths: Length[]) => lengths.map((length) => formatLength(length, units)).join(' × ');
  const board = document.boards.find((candidate) => selection.has(candidate.id));
  if (board) {
    const { length, width, thickness } = boardDimensions(board);
    return { name: board.name, size: sizes([length, width, thickness]) };
  }
  const cabinet = document.cabinets.find((candidate) => selection.has(candidate.id));
  if (cabinet) return { name: cabinet.name, size: sizes([cabinet.width, cabinet.height, cabinet.depth]) };
  const group = document.groups.find((candidate) => selection.has(candidate.id));
  if (group) {
    const inside = withDescendants(document, [group.id]).size - 1;
    return { name: group.name, size: inside === 1 ? '1 item inside' : `${inside} items inside` };
  }
  return { name: 'Selected', size: 'Guide' };
}

interface AppProps {
  editor: Editor;
  tools: ToolManager;
}

export function App({ editor, tools }: AppProps) {
  const state = useSyncExternalStore(editor.subscribe, editor.getState);
  const [floorPoint, setFloorPoint] = useState<FloorPoint | null>(null);
  const [gridMinor, setGridMinor] = useState<Length | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [cutListOpen, setCutListOpen] = useState(false);
  const [treeOpen, setTreeOpen] = useState(
    () => readFlag(TREE_OPEN_KEY) !== 'no' && !window.matchMedia(NARROW).matches,
  );
  /** The cut list fills the window, or shares it with the 3D view so picked parts can be seen. */
  const [cutListFull, setCutListFull] = useState(false);
  const [cutListShare, setCutListShare] = useState(readCutListShare);
  const viewportRef = useRef<ViewportHandle>(null);
  const { units, tool, document: model, selection } = state;

  const fitView = useCallback(() => viewportRef.current?.fit(), []);
  const project = useProject(editor, fitView);
  // A selected group shows the panel for what is inside it.
  const panelIds = useMemo(() => panelItems(model, selection), [model, selection]);
  const selectedBoards = useMemo(
    () => model.boards.filter((board) => panelIds.has(board.id)),
    [model.boards, panelIds],
  );
  const selectedCabinets = useMemo(
    () => model.cabinets.filter((cabinet) => panelIds.has(cabinet.id)),
    [model.cabinets, panelIds],
  );

  const toggleTree = useCallback(() => {
    setTreeOpen((open) => {
      writeFlag(TREE_OPEN_KEY, open ? 'no' : 'yes');
      return !open;
    });
  }, []);

  const changeCutListShare = useCallback((share: number) => {
    const kept = Math.min(0.8, Math.max(0.2, share));
    setCutListShare(kept);
    writeFlag(CUT_LIST_SHARE_KEY, kept.toFixed(3));
  }, []);

  const addSampleCabinet = useCallback(() => {
    // A base cabinet with its front left corner at the origin.
    const { depth } = usualSize('base', editor.getState().units.system);
    editor.placeCabinet([0, depth, 0], undefined, 'base');
    viewportRef.current?.fit();
  }, [editor]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // File keys work even while typing in a box, and never reach the browser's own Save and Open.
      const fileKey = (event.ctrlKey || event.metaKey) && !event.altKey ? event.key.toLowerCase() : '';
      if (fileKey === 's' || fileKey === 'o') {
        event.preventDefault();
        if (event.repeat) return;
        if (fileKey === 's') void project.save(event.shiftKey);
        else project.request('open');
        return;
      }
      if (isTypingTarget(event.target) || project.asking) return;
      // Holding a modifier key down repeats it. Only the first press counts.
      if (event.repeat && (event.key === 'Control' || event.key === 'Meta')) return;
      // A focused button keeps Space and Enter for itself.
      if (event.target instanceof HTMLButtonElement && (event.key === ' ' || event.key === 'Enter')) return;

      const command = event.ctrlKey || event.metaKey;
      const typing = editor.getState().measurement.typed !== null;
      let used: boolean;
      if (!command && !event.altKey && !typing && event.key === '?') {
        setHelpOpen((open) => !open);
        used = true;
      } else {
        used = tools.key({ key: event.key, command, shift: event.shiftKey, alt: event.altKey });
      }
      if (!used && !command && !event.altKey) {
        if (event.key.toLowerCase() === 'f') {
          viewportRef.current?.fit();
          used = true;
        } else if (event.key.toLowerCase() === 'l') {
          setCutListOpen((open) => !open);
          used = true;
        } else if (event.key.toLowerCase() === 'n') {
          toggleTree();
          used = true;
        } else if (event.key.toLowerCase() === 'd') {
          editor.setShowFronts(!editor.getState().showFronts);
          used = true;
        } else if (event.key === 'Escape') {
          setHelpOpen(false);
          used = true;
        }
      }
      if (used) event.preventDefault();
    };

    // A button clicked with the mouse gives the keyboard back, so the next key goes to the tool.
    const onClick = (event: MouseEvent) => {
      const focused = document.activeElement;
      if (event.detail > 0 && focused instanceof HTMLButtonElement) focused.blur();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('click', onClick);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('click', onClick);
    };
  }, [editor, tools, project, toggleTree]);

  const partCount = modelBoards(model).length;
  const empty = partCount === 0;
  const selectionTool = SELECTION_TOOLS.has(tool);
  const selected = selectionTool ? describeSelection(state) : null;

  return (
    <div
      className="app"
      data-cutlist={cutListOpen || undefined}
      data-cutlist-full={(cutListOpen && cutListFull) || undefined}
    >
      <header className="topbar">
        <div className="brand">
          <LogoMark />
          <span className="brand-name">Cabbage</span>
        </div>
        <ProjectBar editor={editor} state={state} project={project} />
        <div className="history-controls">
          <button
            type="button"
            className="icon-button"
            aria-label="Undo"
            disabled={!state.canUndo}
            onClick={() => editor.undo()}
            {...tip(state.undoLabel ? `Undo ${state.undoLabel.toLowerCase()}` : 'Nothing to undo', { keys: 'Ctrl Z' })}
          >
            <UndoIcon />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label="Redo"
            disabled={!state.canRedo}
            onClick={() => editor.redo()}
            {...tip(state.redoLabel ? `Redo ${state.redoLabel.toLowerCase()}` : 'Nothing to redo', {
              keys: 'Ctrl Shift Z',
            })}
          >
            <RedoIcon />
          </button>
        </div>

        <div className="topbar-end">
          <UnitsMenu units={units} onChange={(change) => editor.setUnits(change)} />
          <button
            type="button"
            className="icon-button"
            aria-label="Help"
            aria-pressed={helpOpen}
            onClick={() => setHelpOpen(!helpOpen)}
            {...tip('Help', { keys: '?' })}
          >
            <HelpIcon />
          </button>
          <button
            type="button"
            className="bar-button"
            aria-pressed={treeOpen}
            onClick={toggleTree}
            {...tip('Objects', { keys: 'N', note: 'Every board, cabinet, and group in the model.' })}
          >
            Objects
          </button>
          <button
            type="button"
            className="bar-button cutlist-button"
            aria-pressed={cutListOpen}
            onClick={() => setCutListOpen(!cutListOpen)}
            {...tip('Cut list', { keys: 'L', note: 'Every part to cut, and how to cut the sheets.' })}
          >
            Cut list
            {!empty && <span className="part-count">{partCount}</span>}
          </button>
        </div>
      </header>

      <main className="stage">
        <div className="stage-main">
          {treeOpen && (
            <ObjectTree
              editor={editor}
              document={model}
              selection={selection}
              highlighted={state.highlighted}
              hovered={state.hovered}
              tool={tool}
              onClose={toggleTree}
            />
          )}
          <div className="view-area">
            <Viewport
              ref={viewportRef}
              editor={editor}
              tools={tools}
              onFloorPoint={setFloorPoint}
              onGridChange={setGridMinor}
            />

            <nav className="toolrail" aria-label="Tools">
              {TOOL_GROUPS.map((group) => (
                <div key={group[0]!.id} className="tool-group">
                  {group.map(({ id, label, key, note, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      className="tool-button"
                      aria-label={label}
                      aria-pressed={tool === id}
                      onClick={() => editor.setTool(id)}
                      {...tip(label, { keys: key, note, side: 'right' })}
                    >
                      <Icon />
                      <span className="tool-label">{label}</span>
                    </button>
                  ))}
                </div>
              ))}
            </nav>

            <div className="viewbar" role="group" aria-label="View">
              <button
                type="button"
                className="icon-button"
                aria-label="Fit the model in view"
                onClick={() => viewportRef.current?.fit()}
                {...tip('Fit', { keys: 'F', note: 'Bring the whole model into view.' })}
              >
                <FitIcon />
              </button>
              {VIEWS.map(({ view, label, note }) => (
                <button
                  key={view}
                  type="button"
                  className="view-button"
                  onClick={() => viewportRef.current?.showView(view)}
                  {...tip(`${label} view`, { note })}
                >
                  {label}
                </button>
              ))}
              {model.cabinets.length > 0 && (
                <button
                  type="button"
                  className="view-button fronts-button"
                  aria-label="Show doors and drawer fronts"
                  aria-pressed={state.showFronts}
                  onClick={() => editor.setShowFronts(!state.showFronts)}
                  {...tip(state.showFronts ? 'Hide the fronts' : 'Show the fronts', {
                    keys: 'D',
                    note: 'Doors and drawer fronts. They stay in the cut list either way.',
                  })}
                >
                  <FrontsIcon open={!state.showFronts} />
                  Fronts
                </button>
              )}
            </div>

            {(tool === 'board' || tool === 'cabinet') && (
              <StockPicker
                editor={editor}
                stock={state.stock}
                materials={model.materials}
                units={units}
                cabinetKind={tool === 'cabinet' ? state.cabinetKind : null}
              />
            )}

            {empty && selectionTool && (
              <WelcomeCard
                onPlaceCabinet={() => editor.setTool('cabinet')}
                onDrawBoard={() => editor.setTool('board')}
                onOpen={() => project.request('open')}
                onAddSample={addSampleCabinet}
              />
            )}

            {selectedBoards.length > 0 && selectedCabinets.length === 0 && (
              <Inspector editor={editor} boards={selectedBoards} materials={model.materials} units={units} />
            )}
            {selectedCabinets.length > 0 && selectedBoards.length === 0 && (
              <CabinetPanel editor={editor} cabinets={selectedCabinets} materials={model.materials} units={units} />
            )}
            {selectedCabinets.length > 0 && selectedBoards.length > 0 && (
              <MixedPanel editor={editor} boards={selectedBoards} cabinets={selectedCabinets} />
            )}

            {!selectionTool && <MeasureTape state={state} editor={editor} tools={tools} />}

            {project.notice && (
              <p className="notice" role="status">
                {project.notice}
              </p>
            )}
          </div>
          {helpOpen && <HelpPanel tool={tool} onClose={() => setHelpOpen(false)} />}
        </div>

        {cutListOpen && (
          <CutListPanel
            editor={editor}
            document={model}
            selection={selection}
            highlighted={state.highlighted}
            units={units}
            share={cutListShare}
            onShareChange={changeCutListShare}
            full={cutListFull}
            onToggleFull={() => setCutListFull((full) => !full)}
            onClose={() => setCutListOpen(false)}
          />
        )}
      </main>

      {project.asking && (
        <ReplaceDialog kind={project.asking} unsaved={state.unsaved} name={model.name} project={project} />
      )}

      <footer className="statusbar">
        <span className="status-hint">
          <strong>{TOOL_LABELS[tool]}</strong>
          {NAVIGATION_HINTS[tool] ?? state.hint}
        </span>
        <span className="status-readouts">
          {selected && (
            <span className="readout readout-selection">
              <span className="readout-label">{selected.name}</span>
              {selected.size}
            </span>
          )}
          {floorPoint && (
            <span className="readout readout-floor" {...tip('Where the cursor meets the floor', { side: 'top' })}>
              <span className="readout-label">Floor</span>
              <b data-axis="X">X</b> {formatLengthParts(floorPoint.x, units).text}
              <b data-axis="Y">Y</b> {formatLengthParts(floorPoint.y, units).text}
            </span>
          )}
          {gridMinor !== null && (
            <span className="readout readout-grid" {...tip('Spacing of the fine grid lines', { side: 'top' })}>
              <span className="readout-label">Grid</span>
              {formatLength(gridMinor, units)}
            </span>
          )}
        </span>
      </footer>
      <TooltipLayer />
    </div>
  );
}
