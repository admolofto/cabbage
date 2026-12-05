import type { CutGroup, PartSize } from '../core/cut-list';
import { formatLength, toMm, type UnitSettings } from '../core/units';

/** Room for the part itself, in drawing pixels. Labels sit outside it. */
const BOX_WIDTH = 130;
const BOX_HEIGHT = 40;
/** So a thin strip, such as a stretcher, still shows as a shape. */
const MIN_SIDE = 3;
const LABEL_ROOM_RIGHT = 62;
const LABEL_ROOM_BELOW = 14;
const PAD = 1.5;

/**
 * One scale for every drawing in the cut list, so parts can be compared by
 * eye: the longest length and the widest width both just fit.
 */
export function drawingScale(groups: readonly CutGroup[]): number {
  let longest = 0;
  let widest = 0;
  for (const group of groups) {
    for (const part of group.parts) {
      longest = Math.max(longest, toMm(part.length));
      widest = Math.max(widest, toMm(part.width));
    }
  }
  if (longest === 0 || widest === 0) return 1;
  return Math.min(BOX_WIDTH / longest, BOX_HEIGHT / widest);
}

interface PartDrawingProps {
  part: PartSize;
  grain: boolean;
  /** Drawing pixels per millimeter, from `drawingScale`. */
  scale: number;
  units: UnitSettings;
}

/**
 * A part as it lies on the bench: length across, width up, to the same scale
 * as every other part in the list. Grain shows as lines along the length, and
 * banded edges as heavy lines.
 */
export function PartDrawing({ part, grain, scale, units }: PartDrawingProps) {
  const w = Math.max(MIN_SIDE, toMm(part.length) * scale);
  const h = Math.max(MIN_SIDE, toMm(part.width) * scale);
  const x = PAD;
  const y = PAD + (BOX_HEIGHT - h) / 2;
  const viewWidth = BOX_WIDTH + LABEL_ROOM_RIGHT + PAD * 2;
  const viewHeight = BOX_HEIGHT + LABEL_ROOM_BELOW + PAD * 2;

  // Grain lines, about every 5 drawing pixels, never touching the edges.
  const grainLines: number[] = [];
  if (grain && h >= 6) {
    const count = Math.max(1, Math.floor(h / 5) - 1);
    for (let i = 1; i <= count; i += 1) grainLines.push(y + (h * i) / (count + 1));
  }

  // Which edge of a pair is banded is not recorded, only how many, so they are drawn bottom and right first.
  const bands: [number, number, number, number][] = [];
  if (part.bandedLengthEdges >= 1) bands.push([x, y + h, x + w, y + h]);
  if (part.bandedLengthEdges >= 2) bands.push([x, y, x + w, y]);
  if (part.bandedWidthEdges >= 1) bands.push([x + w, y, x + w, y + h]);
  if (part.bandedWidthEdges >= 2) bands.push([x, y, x, y + h]);

  const length = formatLength(part.length, units);
  const width = formatLength(part.width, units);

  return (
    <svg
      className="part-drawing"
      viewBox={`0 0 ${viewWidth} ${viewHeight}`}
      width={viewWidth}
      height={viewHeight}
      role="img"
      aria-label={`${length} by ${width}${grain ? ', grain along the length' : ''}`}
    >
      <rect className="part-drawing-board" x={x} y={y} width={w} height={h} />
      {grainLines.map((lineY, index) => (
        <line
          key={index}
          className="part-drawing-grain"
          x1={x + Math.min(3, w / 6)}
          x2={x + w - Math.min(3, w / 6)}
          y1={lineY}
          y2={lineY}
          // Grain wanders a little; every other line is shortened so it reads as wood, not hatching.
          strokeDasharray={index % 2 === 1 ? `${w * 0.55} ${w}` : undefined}
        />
      ))}
      {bands.map(([x1, y1, x2, y2], index) => (
        <line key={index} className="part-drawing-band" x1={x1} y1={y1} x2={x2} y2={y2} />
      ))}
      <text className="part-drawing-label" x={x + w / 2} y={y + h + 11} textAnchor="middle">
        {length}
      </text>
      <text className="part-drawing-label" x={x + w + 5} y={y + h / 2 + 3.5}>
        {width}
      </text>
    </svg>
  );
}
