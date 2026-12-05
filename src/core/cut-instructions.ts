import type { ResolvedCutting } from './cutting';
import type { LaidOutSheet, PlacedPart, SheetCut } from './sheet-layout';
import { inchFraction, mm, type Length, type UnitSystem } from './units';

/**
 * Cut instructions: the sheet layout's cuts, replayed in order, turned into
 * what a person with a tape and a track saw needs at each one. Every reading
 * is measured from an edge the saw has already cut. The track sits on the
 * piece that was measured, so the reading is its finished size and the kerf
 * falls in the other piece, unless that piece is too narrow to carry the
 * track. Then the track goes on the bigger piece and the reading adds the kerf.
 */

/** A piece of the sheet as it comes off the saw. x runs along the sheet, y across it. */
interface Piece {
  x: Length;
  y: Length;
  w: Length;
  h: Length;
  name: string;
  /** What "Rest of ..." names its remainders after: "sheet", "Strip 2", "Piece 3". */
  base: string;
  /** The cut that made each low edge, 0 for a factory edge. */
  left: number;
  bottom: number;
}

export type TrackSide = 'sheet' | 'measured' | 'remainder';

export interface Rect {
  x: Length;
  y: Length;
  w: Length;
  h: Length;
}

/** Where a cut is on the sheet, for drawing it: x along the sheet, y across it. */
export interface CutGeometry {
  /** The piece being cut. */
  piece: Rect;
  /** What comes off (the measured side) and what is left. */
  low: Rect;
  high: Rect;
  /** The edge the tape hooks on, as a coordinate across the cut: y for a rip, x for a crosscut. */
  edge: Length;
  /** Where the pencil marks go, the same way. The track's edge lines up on them. */
  mark: Length;
  /** The strip the blade takes out, the same way. */
  kerfFrom: Length;
  kerfTo: Length;
}

export interface CutInstruction {
  order: number;
  geometry: CutGeometry;
  direction: SheetCut['direction'];
  /** The heading of the run of cuts this one belongs to, such as "Square up" or "Crosscut Strip 2". */
  group: string;
  /** The piece in your hands. */
  piece: string;
  /** The number on the tape. */
  reading: Length;
  /** True when the reading is the piece plus the kerf, because the track sits on the other piece. */
  plusKerf: boolean;
  /** The size of what comes off, in the direction measured. */
  size: Length;
  /** The edge the tape hooks on. */
  from: string;
  track: TrackSide;
  /** What the track sits on, in words. */
  trackOn: string;
  /** True when neither piece is wide enough for the track, so it needs holding up. */
  supportTrack: boolean;
  /** How far the saw travels. */
  length: Length;
  /** Which track the cut needs, or null when the two reaches are the same. */
  trackName: 'short track' | 'long track' | 'too long for your track' | null;
  /** The named piece on the measured side. */
  comesOff: string;
  /** Part letter, when what comes off is a finished part. */
  letter: string | null;
  leftOver: string;
  /** True when the reading is the same as the cut before, so the tape need not move. */
  sameAsBefore: boolean;
}

/** An offcut this big or bigger is worth keeping. Anything smaller is scrap. */
const KEEP: Record<UnitSystem, { short: Length; long: Length }> = {
  imperial: { short: inchFraction(6), long: inchFraction(12) },
  metric: { short: mm(150), long: mm(300) },
};

/** "A", "B", ... "Z", "AA", "AB", ... */
export function partLetter(index: number): string {
  let letters = '';
  let n = index;
  do {
    letters = String.fromCharCode(65 + (n % 26)) + letters;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return letters;
}

export interface InstructionContext {
  cutting: ResolvedCutting;
  system: UnitSystem;
  /** Part letters by cut list line key. */
  letters: ReadonlyMap<string, string>;
  /** Writes a length the way the project shows them. */
  format: (length: Length) => string;
}

/** A piece that ends up holding no part: worth keeping, or scrap. */
export interface Leftover extends Rect {
  keep: boolean;
  name: string;
}

export interface CutPlan {
  steps: CutInstruction[];
  leftovers: Leftover[];
}

export function cutInstructions(sheet: LaidOutSheet, context: InstructionContext): CutInstruction[] {
  return cutPlan(sheet, context).steps;
}

/** The instructions for every cut on a sheet, and the offcuts and scrap left at the end. */
export function cutPlan(sheet: LaidOutSheet, context: InstructionContext): CutPlan {
  const { cutting, letters, format } = context;
  const { kerf, narrow } = cutting;
  const keep = KEEP[context.system];
  const tracksDiffer = cutting.shortTrack !== cutting.longTrack;

  let pieces: Piece[] = [
    {
      x: 0,
      y: 0,
      w: cutting.sheet.length,
      h: cutting.sheet.width,
      name: 'Sheet',
      base: 'sheet',
      left: 0,
      bottom: 0,
    },
  ];
  let strips = 0;
  let others = 0;
  const trimCut = { rip: 0, cross: 0 };
  const instructions: CutInstruction[] = [];

  const partsIn = (r: { x: Length; y: Length; w: Length; h: Length }) =>
    sheet.parts.filter((p) => p.x >= r.x && p.y >= r.y && p.x + p.w <= r.x + r.w && p.y + p.h <= r.y + r.h);
  const label = (part: PlacedPart) => `${letters.get(part.partKey) ?? '?'} ${part.name}`;
  const sizeOf = (part: PlacedPart) =>
    `${format(part.turned ? part.h : part.w)} x ${format(part.turned ? part.w : part.h)}`;

  /** Names a piece the saw has just made from `parent`: `low` is the measured side of the cut. */
  const nameOf = (
    r: { x: Length; y: Length; w: Length; h: Length },
    parent: Piece,
    low: boolean,
    rip: boolean,
  ): { name: string; base: string } => {
    const inside = partsIn(r);
    const across = rip ? r.h : r.w;
    const along = rip ? r.w : r.h;
    if (inside.length === 0) {
      const short = Math.min(r.w, r.h);
      const long = Math.max(r.w, r.h);
      if (short >= keep.short && long >= keep.long) {
        return { name: `Offcut ${format(across)} x ${format(along)}`, base: 'offcut' };
      }
      return { name: across > 0 ? `${format(across)} scrap` : 'Nothing but sawdust', base: 'scrap' };
    }
    if (inside.length === 1) {
      const part = inside[0]!;
      const wide = r.h > part.h;
      const long = r.w > part.w;
      if (!wide && !long) return { name: label(part), base: label(part) };
    }
    // What is left on the far side of a cut is still the same strip, panel, or sheet, only shorter.
    if (!low) {
      const name = parent.base === 'sheet' ? 'Rest of sheet' : `Rest of ${parent.base}`;
      return { name, base: parent.base };
    }
    if (inside.length === 1) {
      const part = inside[0]!;
      const wide = r.h > part.h;
      const long = r.w > part.w;
      const letter = letters.get(part.partKey) ?? '?';
      if (wide && !long) return { name: `${letter}, rip to width`, base: `${letter}, rip to width` };
      if (long && !wide) return { name: `${letter}, crosscut to length`, base: `${letter}, crosscut to length` };
    }
    if (low && parent.base === 'sheet') {
      strips += 1;
      const name = `${rip ? 'Strip' : 'Panel'} ${strips}`;
      return { name, base: name };
    }
    others += 1;
    return { name: `Piece ${others}`, base: `Piece ${others}` };
  };

  const edgeName = (made: number, rip: boolean, order: number): string => {
    if (made === 0) return rip ? 'Factory edge' : 'Factory end';
    if (made === trimCut.rip) return 'Edge A';
    if (made === trimCut.cross) return 'End B';
    if (made === order - 1) return rip ? 'Edge just cut' : 'End just cut';
    return rip ? `Edge from cut ${made}` : `End from cut ${made}`;
  };

  for (const cut of sheet.cuts) {
    const rip = cut.direction === 'rip';
    const at = rip ? cut.y1 : cut.x1;
    const index = pieces.findIndex((r) =>
      rip
        ? at > r.y && at < r.y + r.h && Math.abs(cut.x1 - r.x) <= kerf && Math.abs(cut.x2 - (r.x + r.w)) <= kerf
        : at > r.x && at < r.x + r.w && Math.abs(cut.y1 - r.y) <= kerf && Math.abs(cut.y2 - (r.y + r.h)) <= kerf,
    );
    // A layout always gives cuts that run through one piece; the tests hold it to that.
    if (index < 0) continue;
    const parent = pieces[index]!;
    const start = rip ? parent.y : parent.x;
    const end = rip ? parent.y + parent.h : parent.x + parent.w;
    const length = rip ? parent.w : parent.h;

    // A trim cut's kerf falls in the waste; every other cut's kerf falls beyond the measured piece.
    const lowEnd = cut.trim ? at - kerf : at;
    const highStart = cut.trim ? at : at + kerf;
    const lowRect = rip
      ? { x: parent.x, y: start, w: parent.w, h: Math.max(0, lowEnd - start) }
      : { x: start, y: parent.y, w: Math.max(0, lowEnd - start), h: parent.h };
    const highRect = rip
      ? { x: parent.x, y: highStart, w: parent.w, h: Math.max(0, end - highStart) }
      : { x: highStart, y: parent.y, w: Math.max(0, end - highStart), h: parent.h };

    const madeBy = rip ? parent.bottom : parent.left;
    const from = edgeName(madeBy, rip, cut.order);
    let low: Piece;
    let high: Piece;
    let instruction: Omit<CutInstruction, 'group' | 'sameAsBefore' | 'geometry'>;

    const trackName = !tracksDiffer
      ? null
      : length <= cutting.shortTrack
        ? 'short track'
        : length <= cutting.longTrack
          ? 'long track'
          : 'too long for your track';

    if (cut.trim) {
      if (rip) trimCut.rip = cut.order;
      else trimCut.cross = cut.order;
      low = { ...lowRect, name: 'Factory edge', base: 'scrap', left: parent.left, bottom: parent.bottom };
      high = {
        ...highRect,
        name: parent.name,
        base: parent.base,
        left: rip ? parent.left : cut.order,
        bottom: rip ? cut.order : parent.bottom,
      };
      instruction = {
        order: cut.order,
        direction: cut.direction,
        piece: parent.name,
        reading: at - start,
        plusKerf: false,
        size: at - start,
        from: rip ? 'Long factory edge' : 'Factory end',
        track: 'sheet',
        trackOn: 'The sheet',
        supportTrack: false,
        length,
        trackName,
        comesOff: rip ? 'Factory edge, leaving edge A' : 'Factory end, leaving end B',
        letter: null,
        leftOver: parent.name,
      };
    } else {
      const lowName = nameOf(lowRect, parent, true, rip);
      const highName = nameOf(highRect, parent, false, rip);
      low = {
        ...lowRect,
        ...lowName,
        left: parent.left,
        bottom: parent.bottom,
      };
      high = {
        ...highRect,
        ...highName,
        left: rip ? parent.left : cut.order,
        bottom: rip ? cut.order : parent.bottom,
      };
      const size = lowEnd - start;
      const rest = Math.max(0, end - highStart);
      const narrowPiece = narrow > 0 && size < narrow;
      const track: TrackSide = narrowPiece && rest > size ? 'remainder' : 'measured';
      const lowParts = partsIn(lowRect);
      const exactPart = lowParts.length === 1 && lowName.name === label(lowParts[0]!) ? lowParts[0]! : null;
      const comesOff = exactPart
        ? `${label(exactPart)}, ${sizeOf(exactPart)}`
        : lowName.base === 'scrap' || lowName.base === 'offcut'
          ? lowName.name
          : `${lowName.name}, ${format(size)} ${rip ? 'wide' : 'long'}`;
      const leftOver =
        highName.base === 'scrap' || highName.base === 'offcut' || highName.name === highName.base
          ? highName.name
          : `${highName.name}, ${format(rest)} ${rip ? 'wide' : 'long'}`;
      instruction = {
        order: cut.order,
        direction: cut.direction,
        piece: parent.name,
        reading: track === 'remainder' ? size + kerf : size,
        plusKerf: track === 'remainder',
        size,
        from,
        track,
        trackOn:
          track === 'remainder'
            ? exactPart
              ? 'The bigger piece'
              : 'The big piece'
            : exactPart
              ? 'The part'
              : `The ${rip ? 'strip' : 'piece'}`,
        supportTrack: narrowPiece && rest < narrow,
        length,
        trackName,
        comesOff,
        letter: exactPart ? (letters.get(exactPart.partKey) ?? null) : null,
        leftOver,
      };
    }

    const group = cut.trim
      ? 'Square up'
      : `${rip ? 'Rip' : 'Crosscut'} ${parent.base === 'sheet' ? 'the sheet' : parent.base}`;
    const previous = instructions[instructions.length - 1];
    instructions.push({
      ...instruction,
      geometry: {
        piece: { x: parent.x, y: parent.y, w: parent.w, h: parent.h },
        low: lowRect,
        high: highRect,
        edge: start,
        mark: start + instruction.reading,
        kerfFrom: lowEnd,
        kerfTo: highStart,
      },
      group,
      sameAsBefore:
        previous !== undefined &&
        previous.direction === instruction.direction &&
        previous.reading === instruction.reading &&
        previous.track === instruction.track &&
        !cut.trim,
    });
    pieces = [...pieces.slice(0, index), low, high, ...pieces.slice(index + 1)];
  }
  const leftovers = pieces
    .filter((piece) => piece.w > 0 && piece.h > 0 && partsIn(piece).length === 0)
    .map((piece): Leftover => {
      const short = Math.min(piece.w, piece.h);
      const long = Math.max(piece.w, piece.h);
      const keepIt = short >= keep.short && long >= keep.long;
      return {
        x: piece.x,
        y: piece.y,
        w: piece.w,
        h: piece.h,
        keep: keepIt,
        name: keepIt ? `Offcut ${format(piece.h)} x ${format(piece.w)}` : 'Scrap',
      };
    });
  return { steps: instructions, leftovers };
}
