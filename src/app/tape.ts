import { NM_PER_INCH, NM_PER_MM, type Length, type UnitSystem } from '../core/units';

/** One printed line across the blade of a tape measure. */
export interface TapeLine {
  /** Pixels from the left end of the window onto the blade. */
  x: number;
  /** How far the line reaches across the blade, from 0 to 1. The rounder the measurement, the longer the line. */
  reach: number;
}

export interface TapeNumber {
  x: number;
  text: string;
  /** Whole feet, and every 100 mm, are printed in red. */
  major: boolean;
}

export interface TapeWindow {
  lines: TapeLine[];
  numbers: TapeNumber[];
  /** Where the blade starts, when its zero end is in sight. */
  hook: number | null;
}

interface Scale {
  /** The finest line printed. */
  step: Length;
  /** Steps between numbers. */
  numbered: number;
  /** Numbers between red ones, counted in numbers. */
  majorEvery: number;
  reachOf: (step: number) => number;
  textOf: (number: number) => string;
}

const SCALES: Record<UnitSystem, Scale> = {
  // Sixteenths, with a number on every inch.
  imperial: {
    step: NM_PER_INCH / 16,
    numbered: 16,
    majorEvery: 12,
    reachOf: (step) => (step % 16 === 0 ? 1 : step % 8 === 0 ? 0.6 : step % 4 === 0 ? 0.46 : step % 2 === 0 ? 0.34 : 0.22),
    textOf: (inches) => String(inches),
  },
  // Millimeters, with a number on every ten.
  metric: {
    step: NM_PER_MM,
    numbered: 10,
    majorEvery: 10,
    reachOf: (step) => (step % 10 === 0 ? 1 : step % 5 === 0 ? 0.46 : 0.28),
    textOf: (tens) => String(tens * 10),
  },
};

/**
 * The stretch of a tape measure around one length, which lands in the middle
 * of the window. Lines are `pixelsPerStep` apart, so what is printed is the
 * same size however long the length is, the way a real tape is.
 */
export function tapeWindow(length: Length, system: UnitSystem, width: number, pixelsPerStep: number): TapeWindow {
  const { step, numbered, majorEvery, reachOf, textOf } = SCALES[system];
  const at = length / step;
  const xOf = (steps: number) => width / 2 + (steps - at) * pixelsPerStep;
  const half = width / 2 / pixelsPerStep;
  const first = Math.max(0, Math.ceil(at - half));
  const last = Math.floor(at + half);

  const lines: TapeLine[] = [];
  for (let steps = first; steps <= last; steps += 1) lines.push({ x: xOf(steps), reach: reachOf(steps) });

  // A number sits just before its line, so one whose line is out of sight on the right can still show.
  const numbers: TapeNumber[] = [];
  for (let index = Math.max(1, Math.ceil(first / numbered)); index <= Math.ceil(last / numbered); index += 1) {
    numbers.push({ x: xOf(index * numbered), text: textOf(index), major: index % majorEvery === 0 });
  }
  return { lines, numbers, hook: at - half <= 0 ? xOf(0) : null };
}
