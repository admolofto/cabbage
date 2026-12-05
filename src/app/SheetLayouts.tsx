import { useMemo, useState } from 'react';
import { ownerId } from '../core/cabinet';
import type { CutGroup } from '../core/cut-list';
import {
  LAYOUT_MODES,
  SHEET_PRESETS,
  resolveCutting,
  sheetSize,
  type LayoutMode,
  type ResolvedCutting,
  type SheetSize,
} from '../core/cutting';
import type { CabbageDocument } from '../core/document';
import type { Editor } from '../core/editor';
import { parseLength, parseLengthList } from '../core/parse-length';
import { layOutGroup, type LaidOutSheet } from '../core/sheet-layout';
import { formatLength, toMm, type UnitSettings } from '../core/units';
import { CommitField } from './Inspector';

/** How wide the longest sheet is drawn, in pixels. Shorter sheets are drawn to the same scale. */
const SHEET_PIXELS = 520;

interface SheetLayoutsProps {
  editor: Editor;
  document: CabbageDocument;
  groups: readonly CutGroup[];
  highlighted: ReadonlySet<string>;
  units: UnitSettings;
}

function plural(count: number, one: string): string {
  return count === 1 ? `1 ${one}` : `${count} ${one}s`;
}

function describeSize(size: SheetSize, units: UnitSettings): string {
  return `${formatLength(size.width, units)} x ${formatLength(size.length, units)}`;
}

/**
 * Every sheet to buy, with the parts laid out on it and the cuts numbered in
 * the order to make them. The saw kerf, edge trim, layout, and each
 * material's sheet size are set here and saved with the project. Clicking a
 * part picks it out in the 3D view.
 */
export function SheetLayouts({ editor, document, groups, highlighted, units }: SheetLayoutsProps) {
  const { cutting } = document;
  const sheetGroups = useMemo(() => groups.filter((group) => group.material.kind === 'sheet'), [groups]);
  const layouts = useMemo(
    () =>
      sheetGroups.map((group) => {
        const settings = resolveCutting(cutting, group.material.id, units.system);
        return { settings, layout: layOutGroup(group, settings) };
      }),
    [sheetGroups, cutting, units.system],
  );
  const lumber = groups.filter((group) => group.material.kind !== 'sheet');
  const shared = resolveCutting(cutting, '', units.system);
  const longest = Math.max(1, ...layouts.map(({ settings }) => toMm(settings.sheet.length)));
  const scale = SHEET_PIXELS / longest;

  const pick = (boardId: string) => {
    editor.setTool('select');
    if (highlighted.size === 1 && highlighted.has(boardId)) editor.setSelection([]);
    else editor.highlightParts([boardId], [ownerId(boardId)]);
  };

  const setLength = (key: 'kerf' | 'trim') => (text: string) => {
    const value = parseLength(text, units.system);
    if (value !== null && value >= 0) editor.setCutting({ [key]: value });
  };

  return (
    <div className="sheet-layouts">
      <div className="sheet-settings">
        <label className="field">
          <span>Saw kerf</span>
          <CommitField label="Saw kerf" value={formatLength(shared.kerf, units)} onCommit={setLength('kerf')} />
        </label>
        <label className="field">
          <span>Trim each factory edge</span>
          <CommitField label="Edge trim" value={formatLength(shared.trim, units)} onCommit={setLength('trim')} />
        </label>
        <label className="field">
          <span>Layout</span>
          <select
            value={shared.layout}
            onChange={(event) => editor.setCutting({ layout: event.target.value as LayoutMode })}
          >
            {LAYOUT_MODES.map((mode) => (
              <option key={mode.id} value={mode.id}>
                {mode.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="sheet-note">
        {LAYOUT_HELP[shared.layout]} Every cut runs straight through the piece it is made in, so make them in the
        numbered order. Grain runs the long way of each sheet.
      </p>
      {sheetGroups.map((group, index) => {
        const { settings, layout } = layouts[index]!;
        const used =
          layout.sheets.length === 0 ? 0 : layout.sheets.reduce((sum, s) => sum + s.used, 0) / layout.sheets.length;
        return (
          <section key={group.key} className="sheet-group">
            <h3>
              <strong>
                {group.material.name}, {formatLength(group.thickness, units)}
              </strong>
              <span>
                {plural(layout.sheets.length, 'sheet')} · {Math.round(used * 100)}% used
              </span>
              <SheetSizePicker
                materialName={group.material.name}
                size={settings.sheet}
                custom={cutting?.sheetSizes?.[group.material.id] !== undefined}
                units={units}
                onChange={(size) => editor.setCutting({}, { materialId: group.material.id, size })}
              />
            </h3>
            {layout.tooBig.length > 0 && (
              <p className="warning-chip sheet-too-big">
                Bigger than a sheet, not laid out: {layout.tooBig.map((part) => part.name).join(', ')}
              </p>
            )}
            <div className="sheet-list">
              {layout.sheets.map((sheet, sheetIndex) => (
                <figure key={sheetIndex} className="sheet">
                  <figcaption>
                    Sheet {sheetIndex + 1} of {layout.sheets.length}
                    <span>{Math.round(sheet.used * 100)}% used</span>
                  </figcaption>
                  <SheetDrawing
                    sheet={sheet}
                    settings={settings}
                    scale={scale}
                    color={group.material.color}
                    grain={group.material.grain}
                    highlighted={highlighted}
                    units={units}
                    onPick={pick}
                  />
                </figure>
              ))}
            </div>
          </section>
        );
      })}
      {sheetGroups.length === 0 && <p className="cutlist-empty">No sheet goods in the model yet.</p>}
      {lumber.length > 0 && (
        <p className="sheet-note">
          {lumber.map((group) => group.material.name).join(', ')} is bought by the board, so it is not laid out on
          sheets.
        </p>
      )}
    </div>
  );
}

const LAYOUT_HELP: Record<LayoutMode, string> = {
  fewest: 'Parts are packed to use as few sheets as possible.',
  rip: 'Each sheet is first ripped into full-length strips, then parts are cut off each strip.',
  crosscut: 'Each sheet is first crosscut into panels, then parts are cut from each panel.',
};

interface SheetSizePickerProps {
  materialName: string;
  size: SheetSize;
  /** True when this material has its own size rather than the default. */
  custom: boolean;
  units: UnitSettings;
  onChange: (size: SheetSize | null) => void;
}

/** The sheet a material comes in: a common size from the list, or any size typed in. */
function SheetSizePicker({ materialName, size, custom, units, onChange }: SheetSizePickerProps) {
  const presets = SHEET_PRESETS[units.system];
  const presetIndex = presets.findIndex((preset) => preset.length === size.length && preset.width === size.width);
  const [typing, setTyping] = useState(false);
  const showField = typing || presetIndex < 0;
  return (
    <span className="sheet-size">
      <select
        aria-label={`Sheet size for ${materialName}`}
        value={showField ? 'custom' : String(presetIndex)}
        onChange={(event) => {
          const value = event.target.value;
          setTyping(value === 'custom');
          if (value === 'custom') return;
          // The first preset is the default, so picking it clears the material's own size.
          onChange(value === '0' && custom ? null : presets[Number(value)]!);
        }}
      >
        {presets.map((preset, index) => (
          <option key={index} value={String(index)}>
            {describeSize(preset, units)}
          </option>
        ))}
        <option value="custom">Other size</option>
      </select>
      {showField && (
        <CommitField
          label={`Custom sheet size for ${materialName}`}
          value={describeSize(size, units)}
          onCommit={(text) => {
            const [a, b] = parseLengthList(text, units.system) ?? [];
            if (a && b && a > 0 && b > 0) {
              setTyping(false);
              onChange(sheetSize(a, b));
            }
          }}
        />
      )}
    </span>
  );
}

interface SheetDrawingProps {
  sheet: LaidOutSheet;
  settings: ResolvedCutting;
  scale: number;
  color: string;
  grain: boolean;
  highlighted: ReadonlySet<string>;
  units: UnitSettings;
  onPick: (boardId: string) => void;
}

function SheetDrawing({ sheet, settings, scale, color, grain, highlighted, units, onPick }: SheetDrawingProps) {
  const px = (length: number) => toMm(length) * scale;
  const width = px(settings.sheet.length);
  const height = px(settings.sheet.width);
  // The sheet is drawn with y going up, the way it lies on the bench seen from above.
  const flipY = (y: number, h: number) => height - px(y) - px(h);

  return (
    <svg
      className="sheet-drawing"
      viewBox={`-1 -1 ${width + 2} ${height + 2}`}
      width={width + 2}
      height={height + 2}
      role="img"
      aria-label={`${sheet.parts.length} parts`}
    >
      {grain && (
        <pattern id="sheet-grain" width="40" height="7" patternUnits="userSpaceOnUse">
          <path d="M0 3.5 H26" className="sheet-grain-line" />
        </pattern>
      )}
      <rect className="sheet-offcut" x={0} y={0} width={width} height={height} />
      {sheet.parts.map((part) => {
        const x = px(part.x);
        const y = flipY(part.y, part.h);
        const w = px(part.w);
        const h = px(part.h);
        const on = highlighted.has(part.boardId);
        const size = `${formatLength(part.turned ? part.h : part.w, units)} x ${formatLength(part.turned ? part.w : part.h, units)}`;
        const roomy = w > 56 && h > 26;
        return (
          <g
            key={part.boardId}
            className="sheet-part"
            data-highlighted={on || undefined}
            onClick={() => onPick(part.boardId)}
          >
            <title>{`${part.name}, ${size}`}</title>
            <rect x={x} y={y} width={w} height={h} style={on ? undefined : { fill: color }} />
            {grain && <rect x={x} y={y} width={w} height={h} fill="url(#sheet-grain)" className="sheet-grain" />}
            {roomy && (
              <text x={x + w / 2} y={y + h / 2 - 2} textAnchor="middle" className="sheet-part-name">
                {part.name}
              </text>
            )}
            {roomy && (
              <text x={x + w / 2} y={y + h / 2 + 10} textAnchor="middle" className="sheet-part-size">
                {size}
              </text>
            )}
          </g>
        );
      })}
      {sheet.cuts.map((cut) => {
        const x1 = px(cut.x1);
        const x2 = px(cut.x2);
        const y1 = height - px(cut.y1);
        const y2 = height - px(cut.y2);
        const long = Math.hypot(x2 - x1, y2 - y1);
        return (
          <g key={cut.order} className="sheet-cut">
            <line x1={x1} y1={y1} x2={x2} y2={y2} />
            {long > 18 && (
              <g transform={`translate(${(x1 + x2) / 2} ${(y1 + y2) / 2})`}>
                <circle r={6.5} />
                <text y={3} textAnchor="middle">
                  {cut.order}
                </text>
              </g>
            )}
          </g>
        );
      })}
    </svg>
  );
}
