import { Fragment, useState } from 'react';
import {
  CABINET_KIND_NAMES,
  PART_GROUPS,
  PART_GROUP_NAMES,
  drawerWidth,
  mostShelves,
  partThickness,
  type Cabinet,
  type PartGroup,
} from '../core/cabinet';
import type { Editor } from '../core/editor';
import { THICKNESS_PRESETS, allMaterials, type Material } from '../core/materials';
import {
  FRONT_PRESETS,
  MOST_OPENINGS,
  doorCount,
  drawerDepth,
  frontHeights,
  frontRows,
  matchingPreset,
  presetOpenings,
  slideLength,
  type FrontPreset,
  type Opening,
} from '../core/openings';
import { formatLength, toMm, type UnitSettings } from '../core/units';
import { CommitField, LengthField, PanelSection, commitLength, shared } from './fields';
import { CloseIcon, PlusIcon } from './icons';
import { PanelHead } from './Inspector';
import { tip } from './Tooltips';

type LengthKey = 'width' | 'height' | 'depth' | 'toeKick';

const LENGTHS: readonly { key: LengthKey; label: string }[] = [
  { key: 'width', label: 'Width' },
  { key: 'height', label: 'Height' },
  { key: 'depth', label: 'Depth' },
  { key: 'toeKick', label: 'Toe kick' },
];

interface CabinetPanelProps {
  editor: Editor;
  cabinets: readonly Cabinet[];
  materials: readonly Material[];
  units: UnitSettings;
}

/**
 * The sizes of the selected cabinets. Changing one rebuilds the cabinet's
 * boards. With several cabinets selected, each change goes to all of them.
 */
export function CabinetPanel({ editor, cabinets, materials, units }: CabinetPanelProps) {
  const ids = cabinets.map((cabinet) => cabinet.id);
  const key = ids.join(' ');
  const one = cabinets.length === 1 ? cabinets[0]! : null;
  const materialId = shared(cabinets, (cabinet) => cabinet.materialId);
  const shelves = shared(cabinets, (cabinet) => cabinet.shelves);
  const room = cabinets.every((cabinet) => cabinet.shelves < mostShelves(cabinet));

  return (
    <aside className="inspector cabinet-panel" aria-label="Cabinet details">
      <PanelHead
        editor={editor}
        kind={one ? `${CABINET_KIND_NAMES[one.kind]} cabinet` : `${cabinets.length} cabinets`}
        name={{
          key,
          value: shared(cabinets, (cabinet) => cabinet.name),
          onCommit: (value) => void editor.renameCabinets(ids, value),
        }}
      />

      <PanelSection title="Size">
        <div className="field-grid">
          {LENGTHS.map(({ key: field, label }) => (
            <LengthField
              key={`${key} ${field}`}
              label={label}
              value={shared(cabinets, (cabinet) => cabinet[field])}
              units={units}
              onChange={(length) => editor.resizeCabinets(ids, { [field]: length })}
              refusal="Can’t be built that size"
            />
          ))}
          <div className="field">
            <span>Shelves</span>
            <div className="stepper" role="group" aria-label="Shelves">
              <button
                type="button"
                aria-label="One shelf fewer"
                disabled={shelves === null || shelves === 0}
                onClick={() => shelves !== null && editor.resizeCabinets(ids, { shelves: shelves - 1 })}
              >
                −
              </button>
              <output aria-live="polite">{shelves ?? '–'}</output>
              <button
                type="button"
                aria-label="One shelf more"
                disabled={shelves === null || !room}
                onClick={() => shelves !== null && editor.resizeCabinets(ids, { shelves: shelves + 1 })}
              >
                +
              </button>
            </div>
          </div>
        </div>
      </PanelSection>

      <FrontsSection editor={editor} cabinets={cabinets} units={units} />

      {cabinets.some((cabinet) => cabinet.openings.some((row) => row.kind === 'drawer')) && (
        <DrawerSizes editor={editor} cabinets={cabinets} units={units} />
      )}

      <PanelSection title="Materials">
        <div className="part-rows">
          <span className="part-name">Case</span>
          <select
            aria-label="Case material"
            value={materialId ?? ''}
            onChange={(event) => editor.setCabinetMaterial(ids, event.target.value)}
          >
            {materialId === null && (
              <option value="" disabled>
                Several
              </option>
            )}
            {allMaterials(materials).map((material) => (
              <option key={material.id} value={material.id}>
                {material.name}
              </option>
            ))}
          </select>
          <ThicknessPicker editor={editor} cabinets={cabinets} group="case" units={units} />
          {PART_GROUPS.map((group) => {
            const own = shared(cabinets, (cabinet) => cabinet.partMaterials[group] ?? '');
            return (
              <Fragment key={group}>
                <span className="part-name">{PART_GROUP_NAMES[group]}</span>
                <select
                  aria-label={`${PART_GROUP_NAMES[group]} material`}
                  value={own ?? 'several'}
                  data-inherited={own === '' || undefined}
                  onChange={(event) => editor.setCabinetPartMaterial(ids, group, event.target.value || null)}
                >
                  {own === null && (
                    <option value="several" disabled>
                      Several
                    </option>
                  )}
                  <option value="">As case</option>
                  {allMaterials(materials).map((material) => (
                    <option key={material.id} value={material.id}>
                      {material.name}
                    </option>
                  ))}
                </select>
                <ThicknessPicker editor={editor} cabinets={cabinets} group={group} units={units} />
              </Fragment>
            );
          })}
        </div>
      </PanelSection>

      <div className="panel-foot">
        <button
          type="button"
          className="toggle-button"
          onClick={() => editor.unlockCabinets(ids)}
          {...tip('Unlock into boards', {
            note: 'Leaves plain boards you can change one by one. They no longer resize together.',
            side: 'top',
          })}
        >
          Unlock into boards
        </button>
      </div>
    </aside>
  );
}

interface ThicknessPickerProps {
  editor: Editor;
  cabinets: readonly Cabinet[];
  group: PartGroup | 'case';
  units: UnitSettings;
}

/** The thickness of one kind of part, from the usual sheet thicknesses and any other already in use. */
function ThicknessPicker({ editor, cabinets, group, units }: ThicknessPickerProps) {
  const ids = cabinets.map((cabinet) => cabinet.id);
  const value = shared(cabinets, (cabinet) => partThickness(cabinet, group));
  const choices = [...new Set([...THICKNESS_PRESETS[units.system], ...cabinets.map((cabinet) => partThickness(cabinet, group))])].sort(
    (a, b) => a - b,
  );
  const name = group === 'case' ? 'Case' : PART_GROUP_NAMES[group];
  return (
    <select
      aria-label={`${name} thickness`}
      value={value ?? ''}
      onChange={(event) => editor.setCabinetPartThickness(ids, group, Number(event.target.value))}
    >
      {value === null && (
        <option value="" disabled>
          Several
        </option>
      )}
      {choices.map((thickness) => (
        <option key={thickness} value={thickness}>
          {formatLength(thickness, units)}
        </option>
      ))}
    </select>
  );
}

/** What a row is, as one choice: doors with how many, a drawer, or open. */
type RowChoice = 'doors-auto' | 'doors-1' | 'doors-2' | 'drawer' | 'open';

const ROW_CHOICES: readonly { id: RowChoice; label: string }[] = [
  { id: 'doors-auto', label: 'Doors' },
  { id: 'doors-1', label: 'One door' },
  { id: 'doors-2', label: 'Pair of doors' },
  { id: 'drawer', label: 'Drawer' },
  { id: 'open', label: 'Open' },
];

function rowChoice(row: Opening): RowChoice {
  return row.kind === 'doors' ? `doors-${row.doors}` : row.kind;
}

function withChoice(row: Opening, choice: RowChoice): Opening {
  if (choice === 'drawer' || choice === 'open') return { ...row, kind: choice, doors: 'auto' };
  const doors = choice === 'doors-1' ? 1 : choice === 'doors-2' ? 2 : 'auto';
  return { ...row, kind: 'doors', doors };
}

const sameRows = (a: readonly Opening[], b: readonly Opening[]) => JSON.stringify(a) === JSON.stringify(b);

interface FrontsSectionProps {
  editor: Editor;
  cabinets: readonly Cabinet[];
  units: UnitSettings;
}

/**
 * The doors and drawers of the selected cabinets: a preset for any number of
 * them, and when a single cabinet is selected, its rows one by one beside a
 * small drawing of the front.
 */
function FrontsSection({ editor, cabinets, units }: FrontsSectionProps) {
  const ids = cabinets.map((cabinet) => cabinet.id);
  const first = cabinets[0]!;
  const one = cabinets.length === 1 ? first : null;
  const same = cabinets.every((cabinet) => sameRows(cabinet.openings, first.openings));
  const preset = same ? matchingPreset(first.openings, units.system) : null;
  const set = (openings: readonly Opening[]) => editor.setCabinetOpenings(ids, openings);

  return (
    <PanelSection
      title="Doors and drawers"
      action={
        <select
          className="quiet-select"
          aria-label="Front layout"
          value={preset ?? ''}
          onChange={(event) => set(presetOpenings(event.target.value as FrontPreset, units.system))}
        >
          <option value="" disabled>
            {same ? 'Custom' : 'Several'}
          </option>
          {FRONT_PRESETS.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      }
    >
      {one && <FrontRows cabinet={one} units={units} onChange={set} />}
    </PanelSection>
  );
}

/** The outside width and depth of the drawer boxes. An empty depth goes back to the longest slide that fits. */
function DrawerSizes({ editor, cabinets, units }: FrontsSectionProps) {
  const ids = cabinets.map((cabinet) => cabinet.id);
  const key = ids.join(' ');
  const depth = shared(cabinets, drawerDepth);
  const auto = cabinets.every((cabinet) => cabinet.drawerDepth === null);
  const slide = shared(cabinets, slideLength);
  const clearance = shared(cabinets, (cabinet) => cabinet.build.slideClearance);
  const refusal = 'Won’t fit in this cabinet';
  return (
    <PanelSection title="Drawer boxes">
      <div className="field-grid">
        <LengthField
          key={`${key} width`}
          label="Width"
          fullLabel="Drawer box width"
          value={shared(cabinets, drawerWidth)}
          units={units}
          onChange={(length) => editor.resizeCabinetDrawers(ids, { width: length })}
          refusal={refusal}
        />
        <label className="field">
          <span>Depth</span>
          <CommitField
            key={`${key} depth`}
            label="Drawer box depth"
            value={auto || depth === null ? '' : formatLength(depth, units)}
            placeholder={depth === null ? 'Several' : `${formatLength(depth, units)} auto`}
            onCommit={(text) => {
              if (isAuto(text)) {
                editor.resizeCabinetDrawers(ids, { depth: null });
                return;
              }
              return commitLength(text, units, auto ? null : depth, (length) => editor.resizeCabinetDrawers(ids, { depth: length }), refusal);
            }}
          />
        </label>
      </div>
      <p className="panel-note">
        {clearance !== null && `Leaves ${formatLength(clearance, units)} a side for slides. `}
        {auto && slide !== null ? `Fits ${formatLength(slide, units)} slides.` : 'Clear the depth to fit the longest slide.'}
      </p>
    </PanelSection>
  );
}

/** An emptied box, or the word itself, hands the size back to be worked out. */
function isAuto(text: string): boolean {
  const trimmed = text.trim().toLowerCase();
  return trimmed === '' || trimmed.startsWith('auto');
}

interface FrontRowsProps {
  cabinet: Cabinet;
  units: UnitSettings;
  onChange: (openings: readonly Opening[]) => boolean;
}

/** Each row of one cabinet's front, top to bottom, with its height. An empty height shares what is left. */
function FrontRows({ cabinet, units, onChange }: FrontRowsProps) {
  const rows = cabinet.openings;
  const heights = frontHeights(cabinet);
  const change = (index: number, row: Opening) => onChange(rows.map((other, at) => (at === index ? row : other)));
  /** The row being pointed at or typed in, picked out in the drawing. */
  const [active, setActive] = useState<number | null>(null);

  return (
    <div className="fronts">
      <FrontDrawing cabinet={cabinet} active={active} />
      <div className="fronts-edit">
        <ol className="front-rows" onPointerLeave={() => setActive(null)} onBlur={() => setActive(null)}>
          {rows.map((row, index) => {
            const computed = heights?.[index];
            const auto = computed === undefined ? 'Auto' : formatLength(computed, units);
            return (
              <li
                key={`${cabinet.id} ${index}`}
                className="front-row"
                onPointerEnter={() => setActive(index)}
                onFocus={() => setActive(index)}
              >
                <select
                  aria-label={`Row ${index + 1}`}
                  value={rowChoice(row)}
                  onChange={(event) => change(index, withChoice(row, event.target.value as RowChoice))}
                >
                  {ROW_CHOICES.map(({ id, label }) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
                <CommitField
                  key={`${cabinet.id} ${index} ${rows.length}`}
                  label={`Row ${index + 1} height`}
                  value={row.height === null ? '' : formatLength(row.height, units)}
                  placeholder={auto}
                  onCommit={(text) => {
                    if (isAuto(text)) {
                      change(index, { ...row, height: null });
                      return;
                    }
                    return commitLength(text, units, row.height, (height) => change(index, { ...row, height }), 'Won’t fit');
                  }}
                />
                <button
                  type="button"
                  className="icon-button row-remove"
                  aria-label={`Remove row ${index + 1}`}
                  disabled={rows.length === 1}
                  onClick={() => {
                    setActive(null);
                    onChange(rows.filter((_, at) => at !== index));
                  }}
                >
                  <CloseIcon />
                </button>
              </li>
            );
          })}
        </ol>
        <button
          type="button"
          className="quiet-button add-row"
          disabled={rows.length >= MOST_OPENINGS}
          onClick={() => onChange([{ kind: 'drawer', height: null, doors: 'auto' }, ...rows])}
        >
          <PlusIcon />
          Drawer on top
        </button>
      </div>
      <p className="panel-note">A height left empty shares what is left.</p>
    </div>
  );
}

const DRAWING_WIDTH = 76;
const DRAWING_HEIGHT = 128;

/** The front of the cabinet drawn to scale, the way it goes on a shop drawing, so the rows need no explaining. */
function FrontDrawing({ cabinet, active }: { cabinet: Cabinet; active: number | null }) {
  const scale = Math.min(DRAWING_WIDTH / toMm(cabinet.width), DRAWING_HEIGHT / toMm(cabinet.height));
  const width = toMm(cabinet.width) * scale;
  const height = toMm(cabinet.height) * scale;
  const toeKick = toMm(cabinet.toeKick) * scale;
  const gap = Math.max(1, (toMm(cabinet.build.reveal) * scale) / 2);
  return (
    <svg
      className="front-drawing"
      width={width + 2}
      height={height + 2}
      viewBox={`-1 -1 ${width + 2} ${height + 2}`}
      role="img"
      aria-label={`Front of ${cabinet.name}`}
    >
      <rect className="front-case" width={width} height={height - toeKick} />
      {toeKick > 0 && <rect className="front-toe-kick" x={2} y={height - toeKick} width={width - 4} height={toeKick} />}
      {frontRows(cabinet).map(({ opening, low, high }, index) => {
        const y = height - toMm(high) * scale + gap / 2;
        const rowHeight = (toMm(high) - toMm(low)) * scale - gap / 2;
        const doors = opening.kind === 'doors' ? doorCount(opening, cabinet) : 1;
        const each = (width - gap * (doors + 1)) / doors;
        const middle = y + rowHeight / 2;
        return (
          <g key={index} className="front-panel" data-kind={opening.kind} data-active={index === active || undefined}>
            {Array.from({ length: doors }, (_, door) => (
              <rect key={door} x={gap + door * (each + gap)} y={y} width={each} height={rowHeight} />
            ))}
            {opening.kind === 'drawer' && <path d={`M${width / 2 - 7} ${middle}h14`} />}
            {opening.kind === 'doors' && doors === 2 && (
              <path d={`M${width / 2 - 4} ${y + Math.min(8, rowHeight / 4)}v8M${width / 2 + 4} ${y + Math.min(8, rowHeight / 4)}v8`} />
            )}
            {opening.kind === 'doors' && doors === 1 && <path d={`M${width - 6} ${y + Math.min(8, rowHeight / 4)}v8`} />}
          </g>
        );
      })}
    </svg>
  );
}
