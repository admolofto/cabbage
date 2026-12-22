import type { ToolId } from '../core/editor';
import {
  BoardIcon,
  CabinetIcon,
  MoveIcon,
  OrbitIcon,
  PanIcon,
  PullIcon,
  RotateIcon,
  SelectIcon,
  TapeIcon,
} from './icons';

export interface ToolInfo {
  id: ToolId;
  label: string;
  key: string;
  /** One line for the tip: what it does, or the quicker way to it. */
  note: string;
  Icon: () => React.JSX.Element;
}

/** The tools, in the order of the rail: pick, make, change, look around. */
export const TOOL_GROUPS: readonly (readonly ToolInfo[])[] = [
  [{ id: 'select', label: 'Select', key: 'Space', note: 'Click to pick, or drag a box around several.', Icon: SelectIcon }],
  [
    { id: 'board', label: 'Board', key: 'B', note: 'Draw an edge, then sweep out the width.', Icon: BoardIcon },
    { id: 'cabinet', label: 'Cabinet', key: 'C', note: 'Place a base, wall, or tall cabinet.', Icon: CabinetIcon },
  ],
  [
    { id: 'pull', label: 'Pull', key: 'P', note: 'Push or pull a face to change a size.', Icon: PullIcon },
    { id: 'move', label: 'Move', key: 'M', note: 'Carry something by any point. Ctrl makes a copy.', Icon: MoveIcon },
    { id: 'rotate', label: 'Rotate', key: 'R', note: 'Turn around a point, a quarter at a time.', Icon: RotateIcon },
    { id: 'tape', label: 'Tape', key: 'T', note: 'Measure, or pull a guide off an edge.', Icon: TapeIcon },
  ],
  [
    { id: 'orbit', label: 'Orbit', key: 'O', note: 'Quicker: drag with the middle button.', Icon: OrbitIcon },
    { id: 'pan', label: 'Pan', key: 'H', note: 'Quicker: drag with the right button.', Icon: PanIcon },
  ],
];

export const TOOLS: readonly ToolInfo[] = TOOL_GROUPS.flat();

export const TOOL_LABELS = Object.fromEntries(TOOLS.map(({ id, label }) => [id, label])) as Record<ToolId, string>;
