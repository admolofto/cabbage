import { describe, expect, it } from 'vitest';
import { cutInstructions, cutPlan, partLetter, type CutInstruction } from './cut-instructions';
import type { CutGroup, CutPart } from './cut-list';
import { resolveCutting, type LayoutMode } from './cutting';
import { BUILT_IN_MATERIALS } from './materials';
import { layOutGroup } from './sheet-layout';
import { DEFAULT_UNIT_SETTINGS, formatLength, inchFraction as inch } from './units';

const plywood = BUILT_IN_MATERIALS.find((m) => m.id === 'plywood')!;

function part(key: string, name: string, length: number, width: number, quantity: number): CutPart {
  const boardIds = Array.from({ length: quantity }, (_, i) => `${key}-${i}`);
  return {
    key,
    quantity,
    length: inch(length),
    width: inch(width),
    thickness: inch(0, 3, 4),
    bandedLengthEdges: 0,
    bandedWidthEdges: 0,
    names: [name],
    boardIds,
    boardNames: boardIds.map(() => name),
    ownerIds: boardIds,
    renamable: false,
    oversize: false,
  };
}

/** The sample sheet from the cut instructions design: one 27" base cabinet. */
const EXAMPLE: CutGroup = {
  key: 'plywood|3/4',
  material: plywood,
  thickness: inch(0, 3, 4),
  parts: [
    part('a', 'Side', 34.5, 23.75, 2),
    part('b', 'Bottom', 25.5, 23.75, 1),
    part('c', 'Stretcher', 25.5, 4, 2),
    part('d', 'Toe kick', 27, 4, 1),
  ],
  pieces: 6,
  area: 0,
  sheetsAtLeast: 1,
  banding: 0,
};
const LETTERS = new Map(EXAMPLE.parts.map((p, i) => [p.key, partLetter(i)]));
const format = (length: number) => formatLength(length, DEFAULT_UNIT_SETTINGS);

function instructionsFor(layout: LayoutMode): CutInstruction[] {
  const cutting = { ...resolveCutting(undefined, 'plywood', 'imperial'), layout };
  const result = layOutGroup(EXAMPLE, cutting);
  expect(result.sheets).toHaveLength(1);
  return cutInstructions(result.sheets[0]!, { cutting, system: 'imperial', letters: LETTERS, format });
}

describe('cut instructions', () => {
  it('letters parts A to Z, then AA', () => {
    expect([0, 1, 25, 26, 27, 51, 52].map(partLetter)).toEqual(['A', 'B', 'Z', 'AA', 'AB', 'AZ', 'BA']);
  });

  it('gives the worked example from the design, cut by cut', () => {
    for (const layout of ['rip', 'fewest'] as LayoutMode[]) {
      const steps = instructionsFor(layout);
      const table = steps.map((s) => [
        s.order,
        s.piece,
        format(s.reading),
        s.from,
        s.trackOn,
        format(s.length),
        s.comesOff,
        s.leftOver,
      ]);
      expect(table).toEqual([
        [1, 'Sheet', '1/4"', 'Long factory edge', 'The sheet', '96"', 'Factory edge, leaving edge A', 'Sheet'],
        [2, 'Sheet', '1/4"', 'Factory end', 'The sheet', '47 3/4"', 'Factory end, leaving end B', 'Sheet'],
        [3, 'Sheet', '4 1/8"', 'Edge A', 'The big piece', '95 3/4"', 'Strip 1, 4" wide', 'Rest of sheet, 43 5/8" wide'],
        [
          4,
          'Rest of sheet',
          '23 3/4"',
          'Edge just cut',
          'The strip',
          '95 3/4"',
          'Strip 2, 23 3/4" wide',
          'Offcut 19 3/4" x 95 3/4"',
        ],
        [
          5,
          'Strip 1',
          '25 1/2"',
          'End B',
          'The part',
          '4"',
          'C Stretcher, 25 1/2" x 4"',
          'Rest of Strip 1, 70 1/8" long',
        ],
        [
          6,
          'Rest of Strip 1',
          '25 1/2"',
          'End just cut',
          'The part',
          '4"',
          'C Stretcher, 25 1/2" x 4"',
          'Rest of Strip 1, 44 1/2" long',
        ],
        [7, 'Rest of Strip 1', '27"', 'End just cut', 'The part', '4"', 'D Toe kick, 27" x 4"', '17 3/8" scrap'],
        [
          8,
          'Strip 2',
          '34 1/2"',
          'End B',
          'The part',
          '23 3/4"',
          'A Side, 34 1/2" x 23 3/4"',
          'Rest of Strip 2, 61 1/8" long',
        ],
        [
          9,
          'Rest of Strip 2',
          '34 1/2"',
          'End just cut',
          'The part',
          '23 3/4"',
          'A Side, 34 1/2" x 23 3/4"',
          'Rest of Strip 2, 26 1/2" long',
        ],
        [
          10,
          'Rest of Strip 2',
          '25 1/2"',
          'End just cut',
          'The part',
          '23 3/4"',
          'B Bottom, 25 1/2" x 23 3/4"',
          '7/8" scrap',
        ],
      ]);
      expect(steps.filter((s) => s.trackName === 'long track').map((s) => s.order)).toEqual([1, 3, 4]);
      expect(steps.filter((s) => s.sameAsBefore).map((s) => s.order)).toEqual([6, 9]);
      expect(steps[2]!.plusKerf).toBe(true);
      expect(steps.map((s) => s.group)).toEqual([
        'Square up',
        'Square up',
        'Rip the sheet',
        'Rip the sheet',
        'Crosscut Strip 1',
        'Crosscut Strip 1',
        'Crosscut Strip 1',
        'Crosscut Strip 2',
        'Crosscut Strip 2',
        'Crosscut Strip 2',
      ]);
    }
  });

  it('says where each cut goes on the piece, and what is left at the end', () => {
    const cutting = { ...resolveCutting(undefined, 'plywood', 'imperial'), layout: 'rip' as LayoutMode };
    const [sheet] = layOutGroup(EXAMPLE, cutting).sheets;
    const plan = cutPlan(sheet!, { cutting, system: 'imperial', letters: LETTERS, format });
    const trim = inch(0, 1, 4);
    const kerf = inch(0, 1, 8);
    // Cut 3: the narrow strip, track on the big piece, so the marks are a kerf past the strip.
    const three = plan.steps[2]!.geometry;
    expect(three.edge).toBe(trim);
    expect(three.mark).toBe(trim + inch(4) + kerf);
    expect([three.kerfFrom, three.kerfTo]).toEqual([trim + inch(4), trim + inch(4) + kerf]);
    // Cut 8: a side off Strip 2, measured from end B, track on the side.
    const eight = plan.steps[7]!.geometry;
    expect(eight.edge).toBe(trim);
    expect(eight.mark).toBe(trim + inch(34.5));
    expect(eight.piece.h).toBe(inch(23.75));
    // One offcut worth keeping; the factory edges, the end of Strip 1 and the sliver after the bottom are scrap.
    expect(plan.leftovers.filter((left) => left.keep).map((left) => left.name)).toEqual(['Offcut 19 3/4" x 95 3/4"']);
    expect(plan.leftovers.filter((left) => !left.keep)).toHaveLength(4);
  });

  it('makes every part at its exact size when cut from the readings alone', () => {
    // Cut each sheet using only the readings, the edges and the track sides, and check the parts that come off.
    for (const layout of ['fewest', 'rip', 'crosscut'] as LayoutMode[]) {
      const cutting = { ...resolveCutting(undefined, 'plywood', 'imperial'), layout };
      const group: CutGroup = {
        ...EXAMPLE,
        parts: [...EXAMPLE.parts, part('e', 'Shelf', 25.375, 23.5, 2), part('f', 'Rail', 22, 3, 5)],
      };
      for (const sheet of layOutGroup(group, cutting).sheets) {
        for (const step of cutInstructions(sheet, { cutting, system: 'imperial', letters: LETTERS, format })) {
          const piece = step.plusKerf ? step.reading - cutting.kerf : step.reading;
          expect(piece).toBe(step.size);
          if (step.letter) {
            const made = sheet.parts.find(
              (p) => p.partKey === group.parts.find((q) => LETTERS.get(q.key) === step.letter)?.key,
            );
            expect(made).toBeDefined();
          }
        }
        // Every part comes off whole: as a named part in the last cut that touches it.
        const steps = cutInstructions(sheet, { cutting, system: 'imperial', letters: LETTERS, format });
        const named = [...steps.map((s) => s.comesOff), ...steps.map((s) => s.leftOver)].join('|');
        for (const p of sheet.parts) expect(named).toContain(p.name);
      }
    }
  });
});
