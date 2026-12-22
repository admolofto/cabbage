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
import { parseLengthList } from '../core/parse-length';
import { cutPlan, type CutInstruction, type CutPlan } from '../core/cut-instructions';
import { CutCloseUp } from './CutCloseUp';
import { layOutGroup, type LaidOutSheet } from '../core/sheet-layout';
import { formatLength, toMm, type UnitSettings } from '../core/units';
import { CommitField, commitLength } from './fields';
import { ChevronIcon } from './icons';
import { tip } from './Tooltips';

/** How wide the longest sheet is drawn, in pixels. Shorter sheets are drawn to the same scale. */
const SHEET_PIXELS = 580;
/** Room around a drawn sheet for the names of the edges and for cut numbers that sit on them. */
const SHEET_MARGIN = { top: 12, right: 12, bottom: 26, left: 26 };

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

  const setLength = (key: CuttingLength) => (text: string) =>
    commitLength(text, units, shared[key], (value) => {
      if (value < 0) return false;
      editor.setCutting({ [key]: value });
      return true;
    }, 'Can’t be less than zero');

  return (
    <div className="sheet-layouts">
      <details className="sheet-settings">
        <summary>
          <strong>Saw and layout</strong>
          <span>
            {LAYOUT_MODES.find((mode) => mode.id === shared.layout)?.name}, {formatLength(shared.kerf, units)} kerf,{' '}
            {formatLength(shared.trim, units)} edge trim, tracks reach {formatLength(shared.shortTrack, units)} and{' '}
            {formatLength(shared.longTrack, units)}
          </span>
          <ChevronIcon />
        </summary>
        <div className="sheet-settings-fields">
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
          {CUTTING_LENGTHS.map(({ key, label, note }) => (
            <label key={key} className="field" {...tip(label, { note })}>
              <span>{label}</span>
              <CommitField label={label} value={formatLength(shared[key], units)} onCommit={setLength(key)} />
            </label>
          ))}
        </div>
        <p className="sheet-note">{LAYOUT_HELP[shared.layout]}</p>
      </details>
      {sheetGroups.length > 0 && (
        <ul className="sheet-legend" aria-label="How to read the sheets">
          <li>
            <i data-kind="edge" />
            Edge A and end B: trim these first, then measure from them
          </li>
          <li>
            <i data-kind="rip" />
            Rip, along the sheet
          </li>
          <li>
            <i data-kind="cross" />
            Crosscut
          </li>
          <li>
            <i data-kind="scrap" />
            Scrap
          </li>
          <li>Make the cuts in number order. Click one for a close-up.</li>
        </ul>
      )}
      {sheetGroups.map((group, index) => {
        const { settings, layout } = layouts[index]!;
        const used =
          layout.sheets.length === 0 ? 0 : layout.sheets.reduce((sum, s) => sum + s.used, 0) / layout.sheets.length;
        return (
          <section key={group.key} className="sheet-group">
            <h3>
              <i className="swatch" style={{ background: group.material.color }} />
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
                <SheetPage
                  key={sheetIndex}
                  sheet={sheet}
                  title={`Sheet ${sheetIndex + 1} of ${layout.sheets.length}`}
                  settings={settings}
                  scale={scale}
                  color={group.material.color}
                  grain={group.material.grain}
                  highlighted={highlighted}
                  letters={letters}
                  units={units}
                  onPick={pick}
                />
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

type CuttingLength = 'kerf' | 'trim' | 'narrow' | 'shortTrack' | 'longTrack';

const CUTTING_LENGTHS: readonly { key: CuttingLength; label: string; note: string }[] = [
  { key: 'kerf', label: 'Saw kerf', note: 'The width of wood the blade turns to dust.' },
  { key: 'trim', label: 'Edge trim', note: 'How much to take off a factory edge to get a clean, straight one.' },
  {
    key: 'narrow',
    label: 'Narrow piece under',
    note: 'A piece narrower than this cannot carry the track, so the track goes on the other piece.',
  },
  { key: 'shortTrack', label: 'Short track', note: 'The longest cut your short track makes.' },
  { key: 'longTrack', label: 'Long track', note: 'The longest cut your long track makes.' },
];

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

interface SheetPageProps {
  sheet: LaidOutSheet;
  title: string;
  settings: ResolvedCutting;
  scale: number;
  color: string;
  grain: boolean;
  highlighted: ReadonlySet<string>;
  letters: ReadonlyMap<string, string>;
  units: UnitSettings;
  onPick: (boardId: string) => void;
}

/** One sheet: its map on the left and its cuts in order on the right. Clicking a cut opens its close-up. */
function SheetPage(props: SheetPageProps) {
  const { sheet, title, settings, letters, units } = props;
  const format = (length: number) => formatLength(length, units);
  const plan = useMemo(
    () => cutPlan(sheet, { cutting: settings, system: units.system, letters, format: (l) => formatLength(l, units) }),
    [sheet, settings, units, letters],
  );
  const [open, setOpen] = useState<number | null>(null);
  const step = open === null ? undefined : plan.steps.find((entry) => entry.order === open);
  return (
    <div className="sheet-page">
      <figure className="sheet">
        <figcaption>
          {title}
          <span>{Math.round(sheet.used * 100)}% used</span>
        </figcaption>
        <SheetDrawing {...props} plan={plan} selectedCut={open} onCut={setOpen} />
      </figure>
      <CutSteps steps={plan.steps} format={format} selectedCut={open} onCut={setOpen} />
      {step && (
        <CutCloseUp
          step={step}
          total={plan.steps.length}
          sheetTitle={title}
          settings={settings}
          system={units.system}
          format={format}
          onStep={(order) => setOpen(Math.min(plan.steps.length, Math.max(1, order)))}
          onClose={() => setOpen(null)}
          map={<SheetDrawing {...props} plan={plan} selectedCut={step.order} small />}
        />
      )}
    </div>
  );
}

interface SheetDrawingProps extends SheetPageProps {
  plan: CutPlan;
  selectedCut: number | null;
  onCut?: (order: number) => void;
  /** Drawn small inside a close-up: no labels, nothing to click, the piece being cut picked out. */
  small?: boolean;
}

function SheetDrawing({
  sheet,
  settings,
  scale: fullScale,
  color,
  grain,
  highlighted,
  letters,
  units,
  onPick,
  plan,
  selectedCut,
  onCut,
  small = false,
}: SheetDrawingProps) {
  const scale = small ? 220 / toMm(settings.sheet.length) : fullScale;
  const margin = small ? { top: 3, right: 3, bottom: 3, left: 3 } : SHEET_MARGIN;
  const px = (length: number) => toMm(length) * scale;
  const width = px(settings.sheet.length);
  const height = px(settings.sheet.width);
  // The sheet is drawn with y going up, the way it lies on the bench seen from above: edge A along the bottom.
  const flipY = (y: number, h: number) => height - px(y) - px(h);
  const format = (length: number) => formatLength(length, units);
  const selected = selectedCut === null ? undefined : plan.steps.find((step) => step.order === selectedCut);

  // Edge A and end B: the trim cuts if there are any, otherwise the factory edges.
  const trimRip = plan.steps.find((step) => step.group === 'Square up' && step.direction === 'rip');
  const trimCross = plan.steps.find((step) => step.group === 'Square up' && step.direction === 'cross');
  const edgeA = trimRip ? trimRip.geometry.mark : 0;
  const endB = trimCross ? trimCross.geometry.mark : 0;

  return (
    <svg
      className="sheet-drawing"
      data-small={small || undefined}
      viewBox={`${-margin.left} ${-margin.top} ${width + margin.left + margin.right} ${height + margin.top + margin.bottom}`}
      width={width + margin.left + margin.right}
      height={height + margin.top + margin.bottom}
      role="img"
      aria-label={`${sheet.parts.length} parts, ${sheet.cuts.length} cuts`}
    >
      <defs>
        {grain && (
          <pattern id="sheet-grain" width="40" height="7" patternUnits="userSpaceOnUse">
            <path d="M0 3.5 H26" className="sheet-grain-line" />
          </pattern>
        )}
        <pattern id="sheet-scrap" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path d="M0 0 V6" className="sheet-scrap-line" />
        </pattern>
      </defs>
      <rect className="sheet-offcut" x={0} y={0} width={width} height={height} />
      {plan.leftovers.map((left, index) => {
        const x = px(left.x);
        const y = flipY(left.y, left.h);
        const w = px(left.w);
        const h = px(left.h);
        return (
          <g key={index} className="sheet-leftover" data-keep={left.keep || undefined}>
            <rect x={x} y={y} width={w} height={h} fill={left.keep ? undefined : 'url(#sheet-scrap)'} />
            {left.keep && !small && w > 52 && h > 40 && (
              // Below the middle, where the number of the cut that frees it sits.
              <text x={x + w / 2 + 4} y={y + h / 2 + 22} textAnchor="middle" className="sheet-leftover-label">
                {w > left.name.length * 5 + 16 ? left.name : 'Offcut'}
              </text>
            )}
          </g>
        );
      })}
      {sheet.parts.map((part) => {
        const x = px(part.x);
        const y = flipY(part.y, part.h);
        const w = px(part.w);
        const h = px(part.h);
        const on = !small && highlighted.has(part.boardId);
        const size = `${format(part.turned ? part.h : part.w)} x ${format(part.turned ? part.w : part.h)}`;
        const letter = letters.get(part.partKey) ?? '';
        const roomy = !small && w > 56 && h > 26;
        return (
          <g
            key={part.boardId}
            className="sheet-part"
            data-highlighted={on || undefined}
            onClick={small ? undefined : () => onPick(part.boardId)}
          >
            <title>{`${letter} ${part.name}, ${size}`}</title>
            <rect x={x} y={y} width={w} height={h} style={on ? undefined : { fill: color }} />
            {grain && !small && (
              <rect x={x} y={y} width={w} height={h} fill="url(#sheet-grain)" className="sheet-grain" />
            )}
            {roomy && (
              <text x={x + w / 2} y={y + h / 2 - 2} textAnchor="middle" className="sheet-part-name">
                {letter} {part.name}
              </text>
            )}
            {roomy && (
              <text x={x + w / 2} y={y + h / 2 + 10} textAnchor="middle" className="sheet-part-size">
                {size}
              </text>
            )}
            {!small && !roomy && w > 10 && h > 10 && (
              <text x={x + w / 2} y={y + h / 2 + 4} textAnchor="middle" className="sheet-part-name">
                {letter}
              </text>
            )}
          </g>
        );
      })}
      {selected && (
        <rect
          className="sheet-piece-picked"
          x={px(selected.geometry.piece.x)}
          y={flipY(selected.geometry.piece.y, selected.geometry.piece.h)}
          width={px(selected.geometry.piece.w)}
          height={px(selected.geometry.piece.h)}
        />
      )}
      {/* The two edges everything is measured from, in heavy green. */}
      <line className="sheet-edge" x1={0} y1={height - px(edgeA)} x2={width} y2={height - px(edgeA)} />
      <line className="sheet-edge" x1={px(endB)} y1={height - px(edgeA)} x2={px(endB)} y2={0} />
      {!small && (
        <>
          {/* Named away from the middle, where the numbers of the trim cuts sit. */}
          <text className="sheet-edge-label" x={8} y={height + 16}>
            Edge A
          </text>
          <text className="sheet-edge-label" transform={`translate(-10 ${height - 8}) rotate(-90)`}>
            End B
          </text>
        </>
      )}
      {plan.steps.map((step) => {
        const cut = sheet.cuts.find((entry) => entry.order === step.order)!;
        const x1 = px(cut.x1);
        const x2 = px(cut.x2);
        const y1 = height - px(cut.y1);
        const y2 = height - px(cut.y2);
        const long = Math.hypot(x2 - x1, y2 - y1);
        const isSelected = step.order === selectedCut;
        if (small && !isSelected) return null;
        const lx = (x1 + x2) / 2;
        const ly = (y1 + y2) / 2;
        return (
          <g
            key={step.order}
            className="sheet-cut"
            data-direction={step.direction}
            data-trim={cut.trim || undefined}
            data-selected={isSelected || undefined}
            onClick={onCut ? () => onCut(step.order) : undefined}
          >
            <title>{`Cut ${step.order}: ${format(step.reading)} from ${step.from.toLowerCase()}`}</title>
            {/* A wide line nobody sees, so the cut is easy to click. */}
            {onCut && <line className="sheet-cut-hit" x1={x1} y1={y1} x2={x2} y2={y2} />}
            <line x1={x1} y1={y1} x2={x2} y2={y2} />
            {!small && long > 18 && (
              <g transform={`translate(${lx} ${ly})`}>
                <circle r={7} />
                <text y={3} textAnchor="middle">
                  {step.order}
                </text>
                {long > 60 && (
                  <text
                    className="sheet-cut-reading"
                    x={step.direction === 'rip' ? 10 : 0}
                    y={step.direction === 'rip' ? 3.5 : -10}
                    textAnchor={step.direction === 'rip' ? 'start' : 'middle'}
                  >
                    {format(step.reading)}
                  </text>
                )}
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
  selectedCut: number | null;
  onCut: (order: number) => void;
}

/** The cuts for one sheet, in the order to make them, grouped by the piece being cut. */
function CutSteps({ steps, format, selectedCut, onCut }: CutStepsProps) {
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
            <tr
              key={step.order}
              data-direction={step.direction}
              data-trim={step.group === 'Square up' || undefined}
              data-selected={step.order === selectedCut || undefined}
              title="Click for a close-up of this cut"
              onClick={() => onCut(step.order)}
            >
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
