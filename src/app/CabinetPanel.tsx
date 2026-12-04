import { Fragment } from 'react';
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
  frontHeights,
  matchingPreset,
  presetOpenings,
  drawerDepth,
  slideLength,
  type FrontPreset,
  type Opening,
} from '../core/openings';
import { parseLength } from '../core/parse-length';
import { formatLength, type UnitSettings } from '../core/units';
import { CommitField, shared } from './Inspector';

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
  const name = shared(cabinets, (cabinet) => cabinet.name);
  const materialId = shared(cabinets, (cabinet) => cabinet.materialId);
  const shelves = shared(cabinets, (cabinet) => cabinet.shelves);
  const room = cabinets.every((cabinet) => cabinet.shelves < mostShelves(cabinet));

  return (
    <aside className="inspector cabinet-panel" aria-label="Cabinet details">
      <h2>{one ? `${CABINET_KIND_NAMES[one.kind]} cabinet` : `${cabinets.length} cabinets`}</h2>

      <label className="field">
        <span>Name</span>
        <CommitField
          key={key}
          label="Name"
          value={name ?? ''}
          placeholder={name === null ? 'Several names' : undefined}
          onCommit={(value) => editor.renameCabinets(ids, value)}
        />
      </label>

      <div className="size-fields">
        {LENGTHS.map(({ key: field, label }) => {
          const value = shared(cabinets, (cabinet) => cabinet[field]);
          return (
            <label key={field} className="field field-row">
              <span>{label}</span>
              <CommitField
                key={key}
                label={label}
                value={value === null ? '' : formatLength(value, units)}
                placeholder={value === null ? 'Several' : undefined}
                onCommit={(text) => {
                  const length = parseLength(text, units.system);
                  // A size that cannot be read or built is turned down, and the box goes back to what is there.
                  if (length !== null) editor.resizeCabinets(ids, { [field]: length });
                }}
              />
            </label>
          );
        })}

        <div className="field field-row">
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
            <output aria-live="polite">{shelves ?? 'Several'}</output>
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

      <FrontsSection editor={editor} cabinets={cabinets} units={units} />

      <div className="field" role="group" aria-label="Materials">
        <span>Materials and thicknesses</span>
        <div className="part-rows">
          <span className="part-name">Case</span>
          <select
            aria-label="Material"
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
      </div>

      <div className="field">
        <button type="button" className="quiet-button unlock-button" onClick={() => editor.unlockCabinets(ids)}>
          Unlock into boards
        </button>
        <span className="inspector-note">
          Unlocking leaves plain boards you can change one by one. They no longer resize together.
        </span>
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
 * them, and the rows one by one when a single cabinet is selected.
 */
function FrontsSection({ editor, cabinets, units }: FrontsSectionProps) {
  const ids = cabinets.map((cabinet) => cabinet.id);
  const first = cabinets[0]!;
  const one = cabinets.length === 1 ? first : null;
  const same = cabinets.every((cabinet) => sameRows(cabinet.openings, first.openings));
  const preset = same ? matchingPreset(first.openings, units.system) : null;
  const set = (openings: readonly Opening[]) => editor.setCabinetOpenings(ids, openings);

  return (
    <div className="field fronts" role="group" aria-label="Doors and drawers">
      <span>Doors and drawers</span>
      <select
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
      {one && <FrontRows cabinet={one} units={units} onChange={set} />}
      {cabinets.some((cabinet) => cabinet.openings.some((row) => row.kind === 'drawer')) && (
        <DrawerSizes editor={editor} cabinets={cabinets} units={units} />
      )}
    </div>
  );
}

/** The outside width and depth of the drawer boxes. An empty depth goes back to the longest slide that fits. */
function DrawerSizes({ editor, cabinets, units }: FrontsSectionProps) {
  const ids = cabinets.map((cabinet) => cabinet.id);
  const key = ids.join(' ');
  const width = shared(cabinets, drawerWidth);
  const depth = shared(cabinets, drawerDepth);
  const auto = cabinets.every((cabinet) => cabinet.drawerDepth === null);
  const slide = shared(cabinets, slideLength);
  return (
    <div className="size-fields drawer-sizes" role="group" aria-label="Drawer boxes">
      <label className="field field-row">
        <span>Box width</span>
        <CommitField
          key={key}
          label="Drawer box width"
          value={width === null ? '' : formatLength(width, units)}
          placeholder={width === null ? 'Several' : undefined}
          onCommit={(text) => {
            const length = parseLength(text, units.system);
            if (length !== null) editor.resizeCabinetDrawers(ids, { width: length });
          }}
        />
      </label>
      <label className="field field-row">
        <span>Box depth</span>
        <CommitField
          key={key}
          label="Drawer box depth"
          value={auto || depth === null ? '' : formatLength(depth, units)}
          placeholder={depth === null ? 'Several' : `${formatLength(depth, units)} auto`}
          onCommit={(text) => {
            const trimmed = text.trim().toLowerCase();
            if (trimmed === '' || trimmed.startsWith('auto')) {
              editor.resizeCabinetDrawers(ids, { depth: null });
              return;
            }
            const length = parseLength(text, units.system);
            if (length !== null) editor.resizeCabinetDrawers(ids, { depth: length });
          }}
        />
      </label>
      <span className="inspector-note">
        The width leaves {formatLength(Math.round((cabinets[0]!.build.slideClearance)), units)} each side for slides
        and keeps that room as the cabinet changes width.{' '}
        {auto && slide !== null ? `The depth fits ${formatLength(slide, units)} slides. ` : ''}
        Leave the depth empty for the longest slide that fits.
      </span>
    </div>
  );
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

  return (
    <>
      <ol className="front-rows">
        {rows.map((row, index) => {
          const computed = heights?.[index];
          const auto = computed === undefined ? 'Auto' : formatLength(computed, units);
          return (
            <li key={`${cabinet.id} ${index}`} className="front-row">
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
                  const trimmed = text.trim().toLowerCase();
                  if (trimmed === '' || trimmed.startsWith('auto')) {
                    change(index, { ...row, height: null });
                    return;
                  }
                  const length = parseLength(text, units.system);
                  if (length !== null) change(index, { ...row, height: length });
                }}
              />
              <button
                type="button"
                className="icon-button row-remove"
                aria-label={`Remove row ${index + 1}`}
                title="Remove row"
                disabled={rows.length === 1}
                onClick={() => onChange(rows.filter((_, at) => at !== index))}
              >
                ×
              </button>
            </li>
          );
        })}
      </ol>
      <div className="front-actions">
        <button
          type="button"
          className="quiet-button"
          disabled={rows.length >= MOST_OPENINGS}
          onClick={() => onChange([{ kind: 'drawer', height: null, doors: 'auto' }, ...rows])}
        >
          Add a drawer on top
        </button>
      </div>
      <span className="inspector-note">
        Rows run top to bottom. Leave a height empty to share what is left.
      </span>
    </>
  );
}
