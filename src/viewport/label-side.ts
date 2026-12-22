import type { ScreenPoint } from './clip';

/** Which side of a point its label sits on. */
export type LabelSide = 'below-right' | 'above-right' | 'below-left' | 'above-left';

export interface Size {
  width: number;
  height: number;
}

export interface Box extends Size {
  x: number;
  y: number;
}

/** How far a label stands off its point, across and up or down. The styles place it with the same numbers. */
export const LABEL_GAP = { x: 14, y: 8 };

/** In the order they are tried: below right is where the hand on the mouse hides least. */
const SIDES: readonly LabelSide[] = ['below-right', 'above-right', 'below-left', 'above-left'];

function labelBox(at: ScreenPoint, size: Size, side: LabelSide): Box {
  return {
    x: side.endsWith('right') ? at.x + LABEL_GAP.x : at.x - LABEL_GAP.x - size.width,
    y: side.startsWith('below') ? at.y + LABEL_GAP.y : at.y - LABEL_GAP.y - size.height,
    ...size,
  };
}

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** The first side of the point where its label is in view and covers none of the others. */
export function clearSide(at: ScreenPoint, size: Size, others: readonly Box[], view: Size): LabelSide {
  const clear = SIDES.find((side) => {
    const box = labelBox(at, size, side);
    const inView = box.x >= 0 && box.y >= 0 && box.x + box.width <= view.width && box.y + box.height <= view.height;
    return inView && !others.some((other) => overlaps(box, other));
  });
  return clear ?? SIDES[0]!;
}
