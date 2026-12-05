import { boxFromCorners, tidyBoard, type Board, type Box } from '../core/board';
import { createId, modelBoards, nextBoardName, type CabbageDocument } from '../core/document';
import type { Editor } from '../core/editor';
import { parseLength, parseLengthList } from '../core/parse-length';
import { formatLength, type Length } from '../core/units';
import { AXES, AXIS_NAMES, otherAxes, withAxis, type Axis, type Vec3L } from '../core/vec';
import { findSnap, toMillimeters, type Snap } from '../inference/inference';
import { DRAG_THRESHOLD, quantize, sign, stepNear } from './steps';
import {
  NO_PREVIEW,
  axisMarker,
  markerFor,
  type DimensionLabel,
  type SnapMarker,
  type Tool,
  type ToolPointer,
  type ToolPreview,
} from './tool';

/**
 * Draws a board as one action in two parts, the way a cut line is laid out:
 * click a start point and draw the first edge along an axis, then sweep out
 * from that edge to set the width. The second click makes a board of the
 * thickness picked for new boards. Raising it to a height or a different
 * thickness is a separate action with Push/Pull, or a typed thickness right
 * after drawing.
 *
 * The edge follows whichever axis the cursor heads along, preferring the
 * floor or the face it started on. The sweep goes square to the edge, either
 * way. Arrow keys lock an axis: Right for X, Left for Y, Up for Z, Down to go
 * back to automatic. Each part also takes a typed length.
 */

interface IdlePhase {
  kind: 'idle';
}

/** Where the drawing started, and what it started on. */
interface Origin {
  start: Vec3L;
  /** The axis square to the floor or the board face the first click landed on. */
  planeAxis: Axis;
  /** When the first click was on a board face, the side that face looks toward. */
  outward: 1 | -1 | 0;
}

interface LinePhase extends Origin {
  kind: 'line';
  lockedAxis: Axis | null;
  /** The axis the edge follows, once the cursor heads along one. */
  axis: Axis | null;
  end: Vec3L;
  /** Where the button went down, to tell a click from a drag. */
  pressedAt: { x: number; y: number } | null;
}

interface WidthPhase extends Origin {
  kind: 'width';
  lineAxis: Axis;
  end: Vec3L;
  lockedAxis: Axis | null;
  /** The axis the edge is swept along, once the cursor heads along one. */
  axis: Axis | null;
  /** Signed width along `axis`. Zero until the cursor moves off the edge. */
  width: Length;
}

type Phase = IdlePhase | LinePhase | WidthPhase;

/** The board just drawn, kept so a typed thickness can still correct it. */
interface LastBoard {
  board: Board;
  face: Box;
  /** The axis the face was given its thickness along. */
  axis: Axis;
  direction: 1 | -1;
  /** The model as it stood with this board in it. Any other change ends the chance to correct it. */
  document: CabbageDocument;
}

/**
 * Leaving the floor or the starting face takes a clear move: the axis square
 * to it counts as this many times farther from the cursor, plus a few pixels.
 */
const OFF_PLANE_PENALTY = 1.5;
const OFF_PLANE_PIXELS = 4;

const ARROW_AXES: Record<string, Axis | null> = { ArrowRight: 0, ArrowLeft: 1, ArrowUp: 2, ArrowDown: null };

const HINTS = {
  idle: 'Click to start the first edge of a board.',
  line: 'Draw the first edge and click, or type its length. Two lengths such as 24, 12 make the board at once.',
  width: 'Sweep out from the edge and click, or type the width. Use Push/Pull to raise it after.',
} as const;

/** True for a point along an edge or a guide, which is free in one direction. */
function onLine(snap: Snap): boolean {
  return snap.kind === 'edge' || snap.kind === 'guide';
}

/** The axis that is neither of two different axes. */
function thirdAxis(a: Axis, b: Axis): Axis {
  return (3 - a - b) as Axis;
}

export class BoardTool implements Tool {
  readonly id = 'board' as const;

  private phase: Phase = { kind: 'idle' };
  private hover: Snap | null = null;
  private marker: SnapMarker | null = null;
  private lastPointer: ToolPointer | null = null;
  private lastBoard: LastBoard | null = null;

  constructor(private readonly editor: Editor) {}

  activate(): void {
    this.reset();
  }

  deactivate(): void {
    this.reset();
    this.lastPointer = null;
  }

  pointerMove(pointer: ToolPointer): void {
    this.lastPointer = pointer;
    const phase = this.phase;
    if (phase.kind === 'idle') this.moveIdle(pointer);
    else if (phase.kind === 'line') this.moveLine(phase, pointer);
    else this.moveWidth(phase, pointer);
    this.report();
  }

  pointerDown(pointer: ToolPointer): void {
    this.pointerMove(pointer);
    const phase = this.phase;
    if (phase.kind === 'idle') {
      if (!this.hover) return;
      const onFace = this.hover.kind === 'face' ? this.hover.face : undefined;
      this.lastBoard = null;
      this.phase = {
        kind: 'line',
        start: this.hover.point,
        planeAxis: onFace?.axis ?? 2,
        outward: onFace?.sign ?? 0,
        lockedAxis: null,
        axis: null,
        end: this.hover.point,
        pressedAt: { ...pointer.view.cursor },
      };
    } else if (phase.kind === 'line') {
      this.finishLine(phase);
    } else {
      this.finishWidth(phase, pointer);
    }
    this.report();
  }

  pointerUp(pointer: ToolPointer): void {
    const phase = this.phase;
    if (phase.kind !== 'line' || !phase.pressedAt) return;
    const { x, y } = pointer.view.cursor;
    const dragged = Math.hypot(x - phase.pressedAt.x, y - phase.pressedAt.y) > DRAG_THRESHOLD;
    phase.pressedAt = null;
    // Press, drag, and release draws the edge in one motion, the same as two clicks.
    if (dragged) {
      this.pointerMove(pointer);
      this.finishLine(phase);
      this.report();
    }
  }

  pointerLeave(): void {
    if (this.phase.kind === 'idle') {
      this.hover = null;
      this.marker = null;
    }
  }

  keyDown(key: string): boolean {
    const phase = this.phase;
    if (phase.kind === 'idle' || !(key in ARROW_AXES)) return false;
    const axis = ARROW_AXES[key]!;
    // The sweep cannot go along the edge itself.
    if (phase.kind === 'width' && axis === phase.lineAxis) return true;
    // Pressing the same arrow again releases the lock.
    phase.lockedAxis = axis === null || phase.lockedAxis === axis ? null : axis;
    if (this.lastPointer) this.pointerMove(this.lastPointer);
    this.report();
    return true;
  }

  acceptsMeasurement(): boolean {
    return this.phase.kind !== 'idle' || this.correctable() !== null;
  }

  busy(): boolean {
    return this.phase.kind !== 'idle';
  }

  refresh(): void {
    this.report();
  }

  applyMeasurement(text: string): boolean {
    const { units } = this.editor.getState();
    const phase = this.phase;

    if (phase.kind === 'line') {
      const sizes = parseLengthList(text, units.system);
      if (!sizes || sizes.length > 2) return false;
      const [length, width] = sizes;
      if (length === 0 || width === 0) return false;
      const axis = phase.axis ?? phase.lockedAxis ?? otherAxes(phase.planeAxis)[0];
      // A typed length goes the way the cursor is already heading.
      const end =
        length === null || length === undefined
          ? phase.end
          : withAxis(phase.start, axis, phase.start[axis] + sign(phase.end[axis] - phase.start[axis]) * sign(length) * Math.abs(length));
      if (end[axis] === phase.start[axis]) return false;
      const widthPhase = this.beginWidth({ ...phase, axis, end });
      if (width !== null && width !== undefined) this.applyWidth(widthPhase, width);
      this.report();
      return true;
    }

    const value = parseLength(text, units.system);
    if (value === null || value === 0) return false;

    if (phase.kind === 'width') {
      this.applyWidth(phase, value);
      this.report();
      return true;
    }

    const last = this.correctable();
    if (last) {
      // Retyping right after drawing corrects the thickness instead of starting over.
      const { face, direction, axis } = last;
      const board = tidyBoard({
        ...last.board,
        ...this.solid(face, axis, direction * sign(value) * Math.abs(value)),
      });
      this.editor.replaceBoardInPlace(board);
      this.lastBoard = { ...last, board, document: this.editor.getState().document };
      this.report();
      return true;
    }
    return false;
  }

  cancel(): boolean {
    const phase = this.phase;
    if (phase.kind === 'idle') return false;
    if (phase.kind === 'width') {
      // Back to the first edge, still anchored at the same start.
      const { start, planeAxis, outward, lineAxis, end } = phase;
      this.phase = { kind: 'line', start, planeAxis, outward, lockedAxis: null, axis: lineAxis, end, pressedAt: null };
      if (this.lastPointer) this.moveLine(this.phase, this.lastPointer);
    } else {
      this.phase = { kind: 'idle' };
      this.marker = null;
      if (this.lastPointer) this.moveIdle(this.lastPointer);
    }
    this.report();
    return true;
  }

  preview(): ToolPreview {
    const phase = this.phase;
    if (phase.kind === 'idle') {
      return this.marker ? { ...NO_PREVIEW, marker: this.marker } : NO_PREVIEW;
    }
    if (phase.kind === 'line') {
      const { start, end, axis } = phase;
      if (axis === null || end[axis] === start[axis]) return { ...NO_PREVIEW, marker: this.marker };
      return {
        ...NO_PREVIEW,
        marker: this.marker,
        lines: [{ from: start, to: end, axis }],
        dimensions: [{ from: start, to: end, text: this.format(end[axis] - start[axis]) }],
      };
    }
    const { start, end, lineAxis } = phase;
    const edge: DimensionLabel = { from: start, to: end, text: this.format(end[lineAxis] - start[lineAxis]) };
    if (phase.axis === null || phase.width === 0) {
      return { ...NO_PREVIEW, marker: this.marker, lines: [{ from: start, to: end, axis: lineAxis }], dimensions: [edge] };
    }
    const far = withAxis(end, phase.axis, end[phase.axis] + phase.width);
    const shape = this.shape(phase, phase.axis, phase.width, this.lastPointer);
    return {
      ...NO_PREVIEW,
      marker: this.marker,
      outline: [start, end, far, withAxis(start, phase.axis, start[phase.axis] + phase.width)],
      boxes: [this.solid(shape.face, shape.axis, shape.thickness)],
      dimensions: [edge, { from: end, to: far, text: this.format(phase.width) }],
    };
  }

  // Steps

  private moveIdle(pointer: ToolPointer): void {
    const { document } = this.editor.getState();
    let snap = findSnap(modelBoards(document, this.editor.getState().showFronts), pointer.view, undefined, document.guides);
    if (snap && (snap.kind === 'floor' || snap.kind === 'face')) {
      // A free point lands on round numbers, so drawn positions and sizes come out clean.
      let point = snap.point;
      for (const along of otherAxes(snap.face?.axis ?? 2)) {
        point = withAxis(point, along, quantize(point[along], this.stepNear(pointer, snap.point, along)));
      }
      snap = { ...snap, point };
    } else if (snap && onLine(snap) && snap.edgeAxis !== undefined) {
      // Along an edge the point is free in one direction, and gets round numbers there too.
      const along = snap.edgeAxis;
      const rounded = quantize(snap.point[along], this.stepNear(pointer, snap.point, along));
      snap = { ...snap, point: withAxis(snap.point, along, rounded) };
    }
    this.hover = snap;
    this.marker = markerFor(snap);
  }

  /**
   * Follows the cursor along whichever of the allowed axes passes closest to
   * it on screen, from a point. Axes square to the starting plane need a
   * clearer move to win. A snap carried onto the axis keeps its exact place;
   * otherwise the length lands on a round step.
   */
  private follow(
    pointer: ToolPointer,
    through: Vec3L,
    axes: readonly Axis[],
    reluctant: Axis | null,
  ): { axis: Axis; point: Vec3L; snap: Snap } | null {
    const { document } = this.editor.getState();
    const boards = modelBoards(document, this.editor.getState().showFronts);
    const { view } = pointer;
    let best: { axis: Axis; point: Vec3L; snap: Snap; score: number } | null = null;
    for (const axis of axes) {
      const snap = findSnap(boards, view, { kind: 'line', axis, through }, document.guides);
      if (!snap) continue;
      const free = snap.kind === 'free' || (onLine(snap) && snap.edgeAxis === axis);
      const point = free
        ? withAxis(snap.point, axis, through[axis] + quantize(snap.point[axis] - through[axis], this.stepNear(pointer, snap.point, axis)))
        : snap.point;
      const screen = view.project(toMillimeters(point));
      if (!screen) continue;
      const pixels = Math.hypot(screen.x - view.cursor.x, screen.y - view.cursor.y);
      const score = axis === reluctant && axes.length > 1 ? pixels * OFF_PLANE_PENALTY + OFF_PLANE_PIXELS : pixels;
      if (!best || score < best.score) best = { axis, point, snap, score };
    }
    return best;
  }

  private moveLine(phase: LinePhase, pointer: ToolPointer): void {
    const axes = phase.lockedAxis !== null ? [phase.lockedAxis] : AXES;
    const found = this.follow(pointer, phase.start, axes, phase.planeAxis);
    if (!found) return;
    phase.axis = found.axis;
    phase.end = withAxis(phase.start, found.axis, found.point[found.axis]);
    this.marker = found.snap.kind === 'free' ? axisMarker(phase.end, found.axis) : markerFor(found.snap);
  }

  private finishLine(phase: LinePhase): void {
    if (phase.axis === null || phase.end[phase.axis] === phase.start[phase.axis]) return;
    this.beginWidth(phase);
  }

  private beginWidth(phase: LinePhase): WidthPhase {
    const { start, planeAxis, outward, end } = phase;
    const width: WidthPhase = {
      kind: 'width',
      start,
      planeAxis,
      outward,
      lineAxis: phase.axis!,
      end,
      lockedAxis: null,
      axis: null,
      width: 0,
    };
    this.phase = width;
    this.marker = null;
    if (this.lastPointer) this.moveWidth(width, this.lastPointer);
    return width;
  }

  /**
   * Sweeps the edge out square to itself. On the floor or a board face the
   * sweep stays on that surface, unless the cursor heads straight off it from
   * one end of the edge, or an arrow key locks the way. An edge that stands
   * square to its surface sweeps whichever way along the level the cursor goes.
   */
  private moveWidth(phase: WidthPhase, pointer: ToolPointer): void {
    const { start, end, lineAxis, planeAxis } = phase;
    const { document } = this.editor.getState();
    const boards = modelBoards(document, this.editor.getState().showFronts);
    const { view } = pointer;

    // The point on the edge nearest the cursor, so the whole edge moves out together.
    const along = findSnap([], view, { kind: 'line', axis: lineAxis, through: start });
    const low = Math.min(start[lineAxis], end[lineAxis]);
    const high = Math.max(start[lineAxis], end[lineAxis]);
    const at = along ? Math.min(high, Math.max(low, along.point[lineAxis])) : end[lineAxis];
    const through = withAxis(start, lineAxis, at);

    const settle = (axis: Axis, snap: Snap, from: Vec3L): void => {
      const free = snap.kind === 'free' || (onLine(snap) && snap.edgeAxis === axis);
      const offset = snap.point[axis] - start[axis];
      phase.axis = axis;
      phase.width = free ? quantize(offset, this.stepNear(pointer, snap.point, axis)) : offset;
      const tip = withAxis(from, axis, start[axis] + phase.width);
      this.marker = phase.width === 0 ? null : free ? axisMarker(tip, axis) : markerFor(snap);
    };

    if (phase.lockedAxis !== null) {
      const snap = findSnap(boards, view, { kind: 'line', axis: phase.lockedAxis, through }, document.guides);
      if (snap) settle(phase.lockedAxis, snap, through);
      return;
    }

    if (lineAxis !== planeAxis) {
      // Straight off the surface from either end of the edge.
      for (const corner of [end, start]) {
        const up = findSnap([], view, { kind: 'line', axis: planeAxis, through: corner });
        if (!up || up.point[planeAxis] === corner[planeAxis]) continue;
        const screen = view.project(toMillimeters(up.point));
        if (screen && Math.hypot(screen.x - view.cursor.x, screen.y - view.cursor.y) <= view.tolerance) {
          settle(planeAxis, up, corner);
          return;
        }
      }
      const across = thirdAxis(lineAxis, planeAxis);
      const snap = findSnap(boards, view, { kind: 'plane', axis: planeAxis, value: start[planeAxis] }, document.guides);
      if (snap) settle(across, snap, withAxis(snap.point, across, start[across]));
      return;
    }

    // An edge standing off its surface sweeps flat across the view: of the two
    // upright planes through the edge, the one the cursor is beside and that
    // faces the viewer more squarely.
    let best: { axis: Axis; snap: Snap; score: number } | null = null;
    for (const axis of otherAxes(lineAxis)) {
      const normal = thirdAxis(lineAxis, axis);
      const snap = findSnap(boards, view, { kind: 'plane', axis: normal, value: start[normal] }, document.guides);
      if (!snap) continue;
      const beside = snap.point[lineAxis] >= low && snap.point[lineAxis] <= high;
      const score = (beside ? 0 : 1) - Math.abs(pointer.cameraDirection.getComponent(normal)) / 2;
      if (!best || score < best.score) best = { axis, snap, score };
    }
    if (best) settle(best.axis, best.snap, withAxis(best.snap.point, best.axis, start[best.axis]));
  }

  private applyWidth(phase: WidthPhase, value: Length): void {
    const axis = phase.lockedAxis ?? (phase.width !== 0 && phase.axis !== null ? phase.axis : this.defaultWidthAxis(phase));
    phase.axis = axis;
    // A typed width goes the way the cursor is already heading.
    phase.width = sign(phase.width) * sign(value) * Math.abs(value);
    this.finishWidth(phase, this.lastPointer);
  }

  /** Before the cursor has picked a way, a typed width stays on the floor or the starting face. */
  private defaultWidthAxis(phase: WidthPhase): Axis {
    if (phase.lineAxis !== phase.planeAxis) return thirdAxis(phase.lineAxis, phase.planeAxis);
    return otherAxes(phase.lineAxis)[0];
  }

  private finishWidth(phase: WidthPhase, pointer: ToolPointer | null): void {
    if (phase.axis === null || phase.width === 0) return;
    const { document, stock } = this.editor.getState();
    const { face, axis, thickness } = this.shape(phase, phase.axis, phase.width, pointer);
    // Its thickness is whichever way it ends up thinnest, which need not be the way it was made.
    const board: Board = tidyBoard({
      id: createId(),
      name: nextBoardName(document),
      thicknessAxis: axis,
      materialId: stock.materialId,
      ...this.solid(face, axis, thickness),
    });
    this.editor.addBoards([board], 'Draw board');
    this.lastBoard = { board, face, axis, direction: sign(thickness), document: this.editor.getState().document };
    this.phase = { kind: 'idle' };
    this.marker = null;
    if (this.lastPointer) this.moveIdle(this.lastPointer);
  }

  /** The flat face the two parts outline, and how the usual thickness is added to it. */
  private shape(
    phase: WidthPhase,
    widthAxis: Axis,
    width: Length,
    pointer: ToolPointer | null,
  ): { face: Box; axis: Axis; thickness: Length } {
    const { start, end, planeAxis, outward } = phase;
    const far = withAxis(end, widthAxis, end[widthAxis] + width);
    const axis = thirdAxis(phase.lineAxis, widthAxis);
    // Grow away from the face it was drawn on, up from the floor, or otherwise toward the viewer.
    let direction: 1 | -1;
    if (outward !== 0 && axis === planeAxis) direction = outward;
    else if (axis === 2 && start[2] === 0) direction = 1;
    else direction = pointer && pointer.cameraDirection.getComponent(axis) > 0 ? -1 : 1;
    return { face: boxFromCorners(start, far), axis, thickness: direction * this.editor.getState().stock.thickness };
  }

  // Helpers

  private stepNear(pointer: ToolPointer, point: Vec3L, axis: Axis): Length {
    return stepNear(this.editor.getState().units, pointer, point, axis);
  }

  /** Gives a flat face its thickness, growing in the direction of the sign. */
  private solid(face: Box, axis: Axis, thickness: Length): Box {
    const base = face.min[axis];
    return {
      min: withAxis(face.min, axis, thickness > 0 ? base : base + thickness),
      size: withAxis(face.size, axis, Math.abs(thickness)),
    };
  }

  /** The board just drawn, while it is still the latest change to the model. */
  private correctable(): LastBoard | null {
    const last = this.lastBoard;
    return last && last.document === this.editor.getState().document ? last : null;
  }

  private format(length: Length): string {
    return formatLength(Math.abs(length), this.editor.getState().units);
  }

  private reset(): void {
    this.phase = { kind: 'idle' };
    this.hover = null;
    this.marker = null;
    this.lastBoard = null;
    this.report();
  }

  /** Keeps the status bar's hint and measurement box in step with the tool. */
  private report(): void {
    const phase = this.phase;
    const editor = this.editor;
    if (editor.getState().tool !== this.id) return;
    editor.setHint(HINTS[phase.kind]);

    if (phase.kind === 'line') {
      const axis = phase.axis ?? phase.lockedAxis;
      const label = axis === null ? 'Length' : `Length ${AXIS_NAMES[axis]}`;
      editor.setMeasurement(label, axis === null ? '' : this.format(phase.end[axis] - phase.start[axis]));
    } else if (phase.kind === 'width') {
      const axis = phase.lockedAxis ?? (phase.width !== 0 ? phase.axis : null);
      editor.setMeasurement(axis === null ? 'Width' : `Width ${AXIS_NAMES[axis]}`, this.format(phase.width));
    } else if (this.correctable()) {
      const { board, axis } = this.correctable()!;
      editor.setMeasurement('Thickness', this.format(board.size[axis]));
    } else {
      editor.setMeasurement('Size', '');
    }
  }
}
