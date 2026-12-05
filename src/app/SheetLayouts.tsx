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
import { cutInstructions, type CutInstruction } from '../core/cut-instructions';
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
  /** Part letters by cut list line key, shared with the Parts view. */
  letters: ReadonlyMap<string, string>;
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
export function SheetLayouts({ editor, document, groups, highlighted, letters, units }: SheetLayoutsProps) {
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

  const format = (length: number) => formatLength(length, units);
  const setLength = (key: 'kerf' | 'trim' | 'narrow' | 'shortTrack' | 'longTrack') => (text: string) => {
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
        <label
          className="field"
          title="A piece narrower than this cannot carry the track, so the track goes on the other piece"
        >
          <span>Narrow piece under</span>
          <CommitField
            label="Narrow piece limit"
            value={formatLength(shared.narrow, units)}
            onCommit={setLength('narrow')}
          />
        </label>
        <label className="field" title="The longest cut your short track makes">
          <span>Short track</span>
          <CommitField
            label="Short track reach"
            value={formatLength(shared.shortTrack, units)}
            onCommit={setLength('shortTrack')}
          />
        </label>
        <label className="field" title="The longest cut your long track makes">
          <span>Long track</span>
          <CommitField
            label="Long track reach"
            value={formatLength(shared.longTrack, units)}
            onCommit={setLength('longTrack')}
          />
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
        {LAYOUT_HELP[shared.layout]} Make the cuts in order. Every reading is a tape measurement from an edge you have
        already cut, and the track goes on the side you measured unless it says otherwise. Edge A runs along the bottom
        of each sheet and end B up its left side. Grain runs the long way.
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
                <div key={sheetIndex} className="sheet-page">
                  <figure className="sheet">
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
                      letters={letters}
                      units={units}
                      onPick={pick}
                    />
                  </figure>
                  <CutSteps
                    steps={cutInstructions(sheet, { cutting: settings, system: units.system, letters, format })}
                    format={format}
                  />
                </div>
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
  letters: ReadonlyMap<string, string>;
  units: UnitSettings;
  onPick: (boardId: string) => void;
}

function SheetDrawing({
  sheet,
  settings,
  scale,
  color,
  grain,
  highlighted,
  letters,
  units,
  onPick,
}: SheetDrawingProps) {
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
            <title>{`${letters.get(part.partKey) ?? ''} ${part.name}, ${size}`}</title>
            <rect x={x} y={y} width={w} height={h} style={on ? undefined : { fill: color }} />
            {grain && <rect x={x} y={y} width={w} height={h} fill="url(#sheet-grain)" className="sheet-grain" />}
            {roomy && (
              <text x={x + w / 2} y={y + h / 2 - 2} textAnchor="middle" className="sheet-part-name">
                {letters.get(part.partKey)} {part.name}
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
          <g key={cut.order} className="sheet-cut" data-direction={cut.direction} data-trim={cut.trim || undefined}>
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

interface CutStepsProps {
  steps: readonly CutInstruction[];
  format: (length: number) => string;
}

/** The cuts for one sheet, in the order to make them, grouped by the piece being cut. */
function CutSteps({ steps, format }: CutStepsProps) {
  const total = steps.length;
  const groups: { heading: string; steps: CutInstruction[] }[] = [];
  for (const step of steps) {
    const last = groups[groups.length - 1];
    if (last && last.heading === step.group) last.steps.push(step);
    else groups.push({ heading: step.group, steps: [step] });
  }
  return (
    <table className="cut-steps" aria-label="Cuts in order">
      <colgroup>
        <col className="cut-col-number" />
        <col className="cut-col-reading" />
        <col className="cut-col-length" />
        <col className="cut-col-result" />
      </colgroup>
      <thead>
        <tr>
          <th className="number">Cut</th>
          <th>Tape reading</th>
          <th>Cut length</th>
          <th>Comes off / left over</th>
        </tr>
      </thead>
      {groups.map((group, index) => (
        <tbody key={index}>
          <tr className="cut-group">
            <th colSpan={4}>{group.heading}</th>
          </tr>
          {group.steps.map((step) => (
            <tr key={step.order} data-direction={step.direction} data-trim={step.group === 'Square up' || undefined}>
              <td className="number">
                <span className="cut-number">{step.order}</span>
                <span className="cut-of">of {total}</span>
              </td>
              <td>
                <strong className="cut-reading">{format(step.reading)}</strong>
                {step.plusKerf && <span className="cut-note"> ({format(step.size)} + kerf)</span>}
                <div className="cut-detail">
                  from{' '}
                  {step.from
                    .toLowerCase()
                    .replace(/^edge a$/, 'edge A')
                    .replace(/^end b$/, 'end B')}
                </div>
                <div className="cut-detail">
                  track on {step.trackOn.toLowerCase()}
                  {step.supportTrack && <span className="cut-warning"> · support the track</span>}
                </div>
                {step.sameAsBefore && <div className="cut-same">Same setting as cut {step.order - 1}</div>}
              </td>
              <td>
                {format(step.length)}
                {step.trackName && (
                  <div className={step.trackName.startsWith('too') ? 'cut-warning' : 'cut-detail'}>
                    {step.trackName}
                  </div>
                )}
              </td>
              <td>
                <div className={step.letter ? 'cut-part' : undefined}>{step.comesOff}</div>
                <div className="cut-detail">Left: {step.leftOver}</div>
              </td>
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  );
}
