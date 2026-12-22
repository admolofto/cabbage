import { describe, expect, it } from 'vitest';
import { clearSide } from './label-side';

const view = { width: 800, height: 600 };
const size = { width: 60, height: 20 };

describe('clearSide', () => {
  it('sits below and to the right when nothing is in the way', () => {
    expect(clearSide({ x: 400, y: 300 }, size, [], view)).toBe('below-right');
  });

  it('moves above when a measurement is in the way below', () => {
    const measurement = { x: 390, y: 305, width: 40, height: 22 };
    expect(clearSide({ x: 400, y: 300 }, size, [measurement], view)).toBe('above-right');
  });

  it('moves to the left at the right edge of the view', () => {
    expect(clearSide({ x: 780, y: 300 }, size, [], view)).toBe('below-left');
  });

  it('stays below and to the right when every side is taken', () => {
    const everything = { x: 0, y: 0, width: 800, height: 600 };
    expect(clearSide({ x: 400, y: 300 }, size, [everything], view)).toBe('below-right');
  });
});
