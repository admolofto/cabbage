import { useEffect, type ReactNode } from 'react';
import type { CutInstruction, Rect } from '../core/cut-instructions';
import type { ResolvedCutting } from '../core/cutting';
import { inchFraction, toMm, type UnitSystem } from '../core/units';
import { CloseIcon } from './icons';
import { TapeBlade } from './MeasureTape';

/** The room the piece is drawn in, in pixels. */
const BOX_W = 900;
const BOX_H = 300;
/** Room around the piece for the tape reading and the labels. */
const PAD = 56;
/** How wide the track is drawn: about the width of a real track. */
const TRACK_WIDTH = inchFraction(8);

interface CutCloseUpProps {
  step: CutInstruction;
  total: number;
  sheetTitle: string;
  settings: ResolvedCutting;
  system: UnitSystem;
  format: (length: number) => string;
  onStep: (order: number) => void;
  onClose: () => void;
  /** A small map of the sheet with the piece picked out. */
  map: ReactNode;
}

/**
 * One cut, close up: only the piece in your hands, drawn to scale, with the
 * edge the tape hooks on, the reading, a pencil mark at each end of the cut,
 * the track on its side of the marks and the kerf on the other, and what
 * comes off and what is left. The arrow keys step to the cut before or after.
 */
export function CutCloseUp({ step, total, sheetTitle, settings, system, format, onStep, onClose, map }: CutCloseUpProps) {
  useEffect(() => {
    // Caught before anything else on the page, so arrow keys step through cuts instead of driving a tool.
    const onKey = (event: KeyboardEvent) => {
      const next = event.key === 'ArrowRight' || event.key === 'ArrowDown';
      const back = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
      if (!next && !back && event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') onClose();
      else onStep(step.order + (next ? 1 : -1));
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [step.order, onStep, onClose]);

  const rip = step.direction === 'rip';
  const facts: [string, ReactNode][] = [
    ['Piece in your hands', step.piece],
    ['Measured from', step.from],
    [
      'Track',
      <>
        On {step.trackOn.toLowerCase()}, its edge on the marks
        {step.supportTrack && <div className="cut-warning">Support the track: neither piece is wide enough</div>}
      </>,
    ],
    [
      'Cut length',
      <>
        {format(step.length)}
        {step.trackName && <span className="cut-detail">, {step.trackName}</span>}
      </>,
    ],
    ['Comes off', <span className={step.letter ? 'cut-part' : undefined}>{step.comesOff}</span>],
    ['Left over', step.leftOver],
  ];

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div
        className="dialog closeup"
        role="dialog"
        aria-label={`Cut ${step.order} of ${total}`}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="closeup-header">
          <h2>
            Cut {step.order} of {total}
            <span>
              {sheetTitle} · {step.group}
            </span>
          </h2>
          <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
            <CloseIcon />
          </button>
        </header>
        <div className="closeup-body">
          <PieceDrawing step={step} format={format} rip={rip} />
          <section className="closeup-tape" aria-label="Tape reading">
            <div>
              <h3>Mark at</h3>
              <strong className="closeup-reading">{format(step.reading)}</strong>
              {step.plusKerf && (
                <span className="cut-note">
                  {format(step.size)} strip plus {format(settings.kerf)} kerf
                </span>
              )}
              {step.sameAsBefore && <span className="cut-same">Same setting as cut {step.order - 1}</span>}
            </div>
            <TapeBlade length={step.reading} system={system} width={620} height={52} pixelsPerStep={8} />
          </section>
          <dl className="closeup-facts">
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <div className="closeup-map">{map}</div>
        </div>
        <footer className="closeup-footer">
          <button
            type="button"
            className="toggle-button"
            disabled={step.order <= 1}
            onClick={() => onStep(step.order - 1)}
          >
            {step.order <= 1 ? 'First cut' : `← Cut ${step.order - 1}`}
          </button>
          <button
            type="button"
            className="solid-button"
            disabled={step.order >= total}
            onClick={() => onStep(step.order + 1)}
          >
            {step.order >= total ? 'Last cut' : `Cut ${step.order + 1} →`}
          </button>
        </footer>
      </div>
    </div>
  );
}

interface PieceDrawingProps {
  step: CutInstruction;
  format: (length: number) => string;
  rip: boolean;
}

/** The piece being cut, to scale, lying the way it lies on the sheet map. */
function PieceDrawing({ step, format, rip }: PieceDrawingProps) {
  const { piece, low, high, edge, mark, kerfFrom, kerfTo } = step.geometry;
  const scale = Math.min(BOX_W / toMm(piece.w), BOX_H / toMm(piece.h));
  const px = (length: number) => toMm(length) * scale;
  const w = px(piece.w);
  const h = px(piece.h);
  // Local coordinates: the piece's corner on edge A and end B is (0, h), y going up the page.
  const X = (x: number) => px(x - piece.x);
  const Y = (y: number) => h - px(y - piece.y);
  const box = (r: Rect) => ({ x: X(r.x), y: Y(r.y + r.h), width: px(r.w), height: px(r.h) });

  // The track lies along the cut on its side of the marks.
  const trackOnLow = step.track === 'measured';
  const trackDepth = Math.min(
    TRACK_WIDTH,
    trackOnLow ? mark - edge : (rip ? piece.y + piece.h : piece.x + piece.w) - mark,
  );
  const trackFrom = trackOnLow ? mark - trackDepth : mark;
  const trackRect: Rect = rip
    ? { x: piece.x, y: trackFrom, w: piece.w, h: trackDepth }
    : { x: trackFrom, y: piece.y, w: trackDepth, h: piece.h };
  const kerfRect: Rect = rip
    ? { x: piece.x, y: kerfFrom, w: piece.w, h: kerfTo - kerfFrom }
    : { x: kerfFrom, y: piece.y, w: kerfTo - kerfFrom, h: piece.h };

  // The reading, drawn as a dimension from the edge to the marks, near the start of the cut.
  const dimAt = rip ? X(piece.x) + Math.min(60, w * 0.2) : Y(piece.y) - Math.min(40, h * 0.25);
  const markTick = 9;

  const label = (r: Rect, text: string, className: string) => {
    const b = box(r);
    if (b.width < 50 || b.height < 14) return null;
    return (
      <text x={b.x + b.width / 2} y={b.y + b.height / 2 + 4} textAnchor="middle" className={className}>
        {text}
      </text>
    );
  };

  return (
    <svg
      className="closeup-drawing"
      viewBox={`${-PAD} ${-PAD} ${w + PAD * 2} ${h + PAD * 2}`}
      width={w + PAD * 2}
      height={h + PAD * 2}
      role="img"
      aria-label={`${step.piece}, cut ${format(step.reading)} from ${step.from.toLowerCase()}`}
    >
      <rect className="closeup-piece" x={0} y={0} width={w} height={h} />
      {low.w > 0 && low.h > 0 && <rect className="closeup-low" {...box(low)} />}
      <rect className="closeup-track" {...box(trackRect)} />
      {label(trackRect, 'Track', 'closeup-label closeup-track-label')}
      <rect className="closeup-kerf" {...box(kerfRect)} />
      {label(low, shortName(step.comesOff), 'closeup-label')}
      {label(high, shortName(step.leftOver), 'closeup-label closeup-label-soft')}
      {/* The edge the tape hooks on. */}
      {rip ? (
        <line className="closeup-edge" x1={0} y1={Y(edge)} x2={w} y2={Y(edge)} />
      ) : (
        <line className="closeup-edge" x1={X(edge)} y1={0} x2={X(edge)} y2={h} />
      )}
      {/* The cut line, and a pencil mark at each end of it. */}
      {rip ? (
        <>
          <line className="closeup-cut" x1={0} y1={Y(mark)} x2={w} y2={Y(mark)} />
          <line className="closeup-mark" x1={-markTick} y1={Y(mark)} x2={markTick} y2={Y(mark)} />
          <line className="closeup-mark" x1={w - markTick} y1={Y(mark)} x2={w + markTick} y2={Y(mark)} />
        </>
      ) : (
        <>
          <line className="closeup-cut" x1={X(mark)} y1={0} x2={X(mark)} y2={h} />
          <line className="closeup-mark" x1={X(mark)} y1={-markTick} x2={X(mark)} y2={markTick} />
          <line className="closeup-mark" x1={X(mark)} y1={h - markTick} x2={X(mark)} y2={h + markTick} />
        </>
      )}
      {/* The tape: from the edge to the marks. */}
      {rip ? (
        <g className="closeup-dim">
          <line x1={dimAt} y1={Y(edge)} x2={dimAt} y2={Y(mark)} />
          <text x={dimAt + 6} y={(Y(edge) + Y(mark)) / 2 + 4}>
            {format(step.reading)}
          </text>
        </g>
      ) : (
        <g className="closeup-dim">
          <line x1={X(edge)} y1={dimAt} x2={X(mark)} y2={dimAt} />
          <text x={(X(edge) + X(mark)) / 2} y={dimAt - 6} textAnchor="middle">
            {format(step.reading)}
          </text>
        </g>
      )}
      <text className="closeup-caption" x={w / 2} y={-PAD / 2 + 4} textAnchor="middle">
        {format(step.length)} cut · {step.trackName ?? 'track'} on {step.trackOn.toLowerCase()}
      </text>
    </svg>
  );
}

/** A piece's name without the size on the end: "C Stretcher, 25 1/2" x 4"" becomes "C Stretcher". */
function shortName(text: string): string {
  const parts = text.split(', ');
  return parts.length > 1 && /\d/.test(parts[parts.length - 1]!) ? parts.slice(0, -1).join(', ') : text;
}
