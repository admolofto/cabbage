import { inchFraction, mm, type Length, type UnitSystem } from './units';

/**
 * How a project's sheet goods are cut: the sheets each material comes in,
 * what the saw takes out, how much comes off the factory edges, and how the
 * parts are laid out. Anything not set follows the defaults for the units in
 * use, so a new project in millimeters gets metric sheets.
 */
export interface CuttingSettings {
  kerf?: Length;
  /** Taken off the two factory edges everything is measured from (edge A and end B) before any part is cut. */
  trim?: Length;
  /** A piece narrower than this cannot carry the track, so the track goes on the other piece. */
  narrow?: Length;
  /** The longest cut the short track makes. */
  shortTrack?: Length;
  /** The longest cut that can be made at all. */
  longTrack?: Length;
  layout?: LayoutMode;
  /** Sheet size by material id. */
  sheetSizes?: Readonly<Record<string, SheetSize>>;
}

/**
 * - fewest: whatever straight-cut layout uses the fewest sheets.
 * - rip: rip the sheet into full-length strips first, then cut parts from each strip.
 * - crosscut: crosscut the sheet into panels first, then cut parts from each panel.
 */
export type LayoutMode = 'fewest' | 'rip' | 'crosscut';

export const LAYOUT_MODES: readonly { id: LayoutMode; name: string }[] = [
  { id: 'fewest', name: 'Fewest sheets' },
  { id: 'rip', name: 'Full-length rips first' },
  { id: 'crosscut', name: 'Crosscuts first' },
];

/** A sheet, long side first. */
export interface SheetSize {
  length: Length;
  width: Length;
}

/** Everything a layout needs, with nothing left unset. */
export interface ResolvedCutting {
  kerf: Length;
  trim: Length;
  narrow: Length;
  shortTrack: Length;
  longTrack: Length;
  layout: LayoutMode;
  sheet: SheetSize;
}

const ft = (feet: number) => inchFraction(feet * 12);

export const SHEET_PRESETS: Record<UnitSystem, readonly SheetSize[]> = {
  imperial: [
    { length: ft(8), width: ft(4) },
    { length: ft(10), width: ft(4) },
    { length: ft(5), width: ft(5) },
    { length: ft(10), width: ft(5) },
    { length: ft(4), width: ft(2) },
  ],
  metric: [
    { length: mm(2440), width: mm(1220) },
    { length: mm(3050), width: mm(1220) },
    { length: mm(1525), width: mm(1525) },
    { length: mm(3050), width: mm(1525) },
    { length: mm(2500), width: mm(1250) },
    { length: mm(2800), width: mm(2070) },
  ],
};

export const CUTTING_DEFAULTS: Record<UnitSystem, Omit<ResolvedCutting, 'layout'>> = {
  imperial: {
    kerf: inchFraction(0, 1, 8),
    trim: inchFraction(0, 1, 4),
    narrow: inchFraction(8),
    shortTrack: inchFraction(50),
    longTrack: inchFraction(100),
    sheet: SHEET_PRESETS.imperial[0]!,
  },
  metric: {
    kerf: mm(3),
    trim: mm(6),
    narrow: mm(200),
    shortTrack: mm(1300),
    longTrack: mm(2600),
    sheet: SHEET_PRESETS.metric[0]!,
  },
};

export function resolveCutting(
  settings: CuttingSettings | undefined,
  materialId: string,
  system: UnitSystem,
): ResolvedCutting {
  const defaults = CUTTING_DEFAULTS[system];
  return {
    kerf: settings?.kerf ?? defaults.kerf,
    trim: settings?.trim ?? defaults.trim,
    narrow: settings?.narrow ?? defaults.narrow,
    shortTrack: settings?.shortTrack ?? defaults.shortTrack,
    longTrack: settings?.longTrack ?? defaults.longTrack,
    layout: settings?.layout ?? 'fewest',
    sheet: settings?.sheetSizes?.[materialId] ?? defaults.sheet,
  };
}

/** Puts the long side first. */
export function sheetSize(a: Length, b: Length): SheetSize {
  return a >= b ? { length: a, width: b } : { length: b, width: a };
}

const isLength = (value: unknown, allowZero: boolean): value is Length =>
  typeof value === 'number' && Number.isSafeInteger(value) && (allowZero ? value >= 0 : value > 0);

/** Reads saved cutting settings, keeping whatever is sound and dropping the rest. */
export function parseCutting(value: unknown): CuttingSettings | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  const settings: { -readonly [K in keyof CuttingSettings]: CuttingSettings[K] } = {};
  if (isLength(raw.kerf, true)) settings.kerf = raw.kerf;
  if (isLength(raw.trim, true)) settings.trim = raw.trim;
  if (isLength(raw.narrow, true)) settings.narrow = raw.narrow;
  if (isLength(raw.shortTrack, false)) settings.shortTrack = raw.shortTrack;
  if (isLength(raw.longTrack, false)) settings.longTrack = raw.longTrack;
  if (LAYOUT_MODES.some((mode) => mode.id === raw.layout)) settings.layout = raw.layout as LayoutMode;
  if (raw.sheetSizes && typeof raw.sheetSizes === 'object') {
    const sizes: Record<string, SheetSize> = {};
    for (const [id, size] of Object.entries(raw.sheetSizes as Record<string, unknown>)) {
      const entry = size as Record<string, unknown> | null;
      if (entry && isLength(entry.length, false) && isLength(entry.width, false)) {
        sizes[id] = sheetSize(entry.length, entry.width);
      }
    }
    if (Object.keys(sizes).length > 0) settings.sheetSizes = sizes;
  }
  return Object.keys(settings).length > 0 ? settings : undefined;
}
