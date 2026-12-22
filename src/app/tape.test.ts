import { describe, expect, it } from 'vitest';
import { inchFraction, mm } from '../core/units';
import { tapeWindow } from './tape';

describe('the stretch of tape around a length', () => {
  it('puts the length in the middle of the window', () => {
    const { lines } = tapeWindow(inchFraction(23, 5, 8), 'imperial', 320, 4);
    expect(lines.some(({ x }) => x === 160)).toBe(true);
  });

  it('prints the longest line and the number at a whole inch', () => {
    const { lines, numbers } = tapeWindow(inchFraction(24), 'imperial', 320, 4);
    expect(lines.find(({ x }) => x === 160)?.reach).toBe(1);
    expect(numbers.find(({ x }) => x === 160)).toEqual({ x: 160, text: '24', major: true });
    expect(numbers.find(({ text }) => text === '23')).toEqual({ x: 96, text: '23', major: false });
  });

  it('shows where the blade starts for a short length, and prints nothing before it', () => {
    const { lines, numbers, hook } = tapeWindow(inchFraction(0, 3, 4), 'imperial', 320, 4);
    expect(hook).toBe(160 - 12 * 4);
    expect(Math.min(...lines.map(({ x }) => x))).toBe(hook);
    expect(numbers[0]?.text).toBe('1');
    expect(tapeWindow(inchFraction(12), 'imperial', 320, 4).hook).toBeNull();
  });

  it('reads in millimeters, numbered every ten', () => {
    const { numbers } = tapeWindow(mm(600), 'metric', 320, 4);
    expect(numbers.find(({ x }) => x === 160)).toEqual({ x: 160, text: '600', major: true });
    expect(numbers.find(({ text }) => text === '590')?.x).toBe(120);
  });

  it('lands between two lines for a length that is not on one', () => {
    const { lines } = tapeWindow(mm(600.5), 'metric', 320, 4);
    expect(lines.some(({ x }) => x === 158)).toBe(true);
    expect(lines.some(({ x }) => x === 162)).toBe(true);
  });
});
