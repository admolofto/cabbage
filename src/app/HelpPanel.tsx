import { useState, type ReactNode } from 'react';
import type { ToolId } from '../core/editor';
import { ChevronIcon, CloseIcon } from './icons';
import { TOOLS } from './tool-list';
import { tip } from './Tooltips';

/** How each tool works, step by step. */
const TOOL_HELP: Record<ToolId, ReactNode> = {
  select: (
    <>
      <p>
        Click a board, cabinet, or guide. <kbd>Shift</kbd> and click adds or removes one.
      </p>
      <p>Drag a box to the right to take what is fully inside it, or to the left to take anything it touches.</p>
      <p>
        <kbd>Delete</kbd> removes the selection, and <kbd>Ctrl A</kbd> selects everything.
      </p>
    </>
  ),
  board: (
    <>
      <p>
        Click a start point, draw the first edge and click, then sweep out the width and click. The board gets the
        thickness picked at the top left.
      </p>
      <p>
        Type <kbd>24</kbd> for each length in turn, or <kbd>24, 12</kbd> for both at once.
      </p>
      <p>
        To stand a board up, sweep straight up from an end of the edge or press <kbd>↑</kbd>. Use Pull to raise it
        after.
      </p>
    </>
  ),
  cabinet: (
    <>
      <p>
        Pick base, wall, or tall at the top left, then click to place one. It is held by a back corner, so clicking
        the back corner of another cabinet sets it alongside.
      </p>
      <p>
        Type a width, or <kbd>30, 34 1/2, 24</kbd> for width, height, and depth.
      </p>
      <p>
        Select a cabinet to change its sizes, shelves, doors and drawers, and materials. <kbd>D</kbd> hides the doors
        and drawer fronts so you can see inside.
      </p>
    </>
  ),
  pull: (
    <>
      <p>
        Click a face, move, and click. Type a distance, or <kbd>=30</kbd> to set the full size.
      </p>
      <p>On a cabinet, pulling an outside face resizes the whole cabinet.</p>
    </>
  ),
  move: (
    <>
      <p>Click a point on a board or cabinet, then click where that point goes.</p>
      <p>
        <kbd>Ctrl</kbd> makes a copy. After a copy, type <kbd>3x</kbd> for three in a row, or <kbd>/3</kbd> to space
        three evenly.
      </p>
    </>
  ),
  rotate: (
    <p>
      Click the point to turn about, then type <kbd>90</kbd>. Or click a point to grab and swing it around. Turns are
      a quarter at a time for now.
    </p>
  ),
  tape: (
    <p>Click two points to measure between them. Start on an edge to pull a guide off it, then click or type its offset.</p>
  ),
  orbit: <p>Drag to turn the view around the point you grabbed. The middle mouse button does it from any tool.</p>,
  pan: (
    <p>
      Drag to slide the view. The right mouse button does it from any tool, and so does <kbd>Shift</kbd> with the
      middle button.
    </p>
  ),
};

interface HelpPanelProps {
  tool: ToolId;
  onClose: () => void;
}

/**
 * How to work the app, docked beside the view so it can be followed while
 * trying things. The tool in hand is the one that is open.
 */
export function HelpPanel({ tool, onClose }: HelpPanelProps) {
  const [open, setOpen] = useState<ToolId | null>(tool);
  const [openFor, setOpenFor] = useState(tool);
  if (openFor !== tool) {
    setOpenFor(tool);
    setOpen(tool);
  }

  return (
    <aside className="help-panel" aria-label="Help">
      <header className="dock-header">
        <h2>Help</h2>
        <button type="button" className="icon-button" aria-label="Close help" onClick={onClose} {...tip('Close', { keys: '?' })}>
          <CloseIcon />
        </button>
      </header>
      <div className="help-body">
        <section>
          <h3>While you draw</h3>
          <dl>
            <dt>Size</dt>
            <dd>
              Type it and press <kbd>Enter</kbd>, without clicking a box. Sums work: <kbd>36 - 3/4 * 2</kbd>. Typing
              again right after corrects it.
            </dd>
            <dt>Direction</dt>
            <dd>
              <kbd>→</kbd> locks to <b data-axis="X">X</b>, <kbd>←</kbd> to <b data-axis="Y">Y</b>, <kbd>↑</kbd> to{' '}
              <b data-axis="Z">Z</b>, and <kbd>↓</kbd> lets go. Or hold <kbd>Shift</kbd> to keep the one you are on.
            </dd>
            <dt>Mistakes</dt>
            <dd>
              <kbd>Esc</kbd> backs out of a step. <kbd>Ctrl Z</kbd> undoes, and <kbd>Ctrl Shift Z</kbd> puts it back.
            </dd>
          </dl>
        </section>

        <section>
          <h3>Tools</h3>
          <ul className="help-tools">
            {TOOLS.map(({ id, label, key, Icon }) => (
              <li key={id} data-active={id === tool || undefined}>
                <button type="button" aria-expanded={open === id} onClick={() => setOpen(open === id ? null : id)}>
                  <Icon />
                  <span>{label}</span>
                  <kbd>{key}</kbd>
                  <ChevronIcon />
                </button>
                {open === id && <div className="help-tool-text">{TOOL_HELP[id]}</div>}
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h3>Looking around</h3>
          <dl>
            <dt>Orbit</dt>
            <dd>Drag with the middle button</dd>
            <dt>Pan</dt>
            <dd>Drag with the right button</dd>
            <dt>Zoom</dt>
            <dd>Scroll. The view heads for the cursor.</dd>
            <dt>Fit</dt>
            <dd>
              <kbd>F</kbd> brings the whole model into view
            </dd>
            <dt>Touch</dt>
            <dd>One finger aims, and places when it lifts. Two fingers pan and zoom.</dd>
          </dl>
        </section>

        <section>
          <h3>Panels and files</h3>
          <dl>
            <dt>
              <kbd>N</kbd>
            </dt>
            <dd>
              Objects. Drag a row onto another to put it inside, or onto the top row to take it out. <kbd>Ctrl G</kbd>{' '}
              groups the selection, and <kbd>Ctrl Shift G</kbd> takes a group apart. Double-click a name to change it.
            </dd>
            <dt>
              <kbd>L</kbd>
            </dt>
            <dd>
              Cut list. Click a line to see that part in the model. Switch to Sheets for the layout of each sheet and
              its cuts in order.
            </dd>
            <dt>
              <kbd>Ctrl S</kbd>
            </dt>
            <dd>
              Saves to a file, and <kbd>Ctrl O</kbd> opens one. Your work is also kept in this browser as you go.
            </dd>
          </dl>
        </section>
      </div>
    </aside>
  );
}
