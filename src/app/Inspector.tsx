import { FACE_NAMES, boardDimensions, edgeFaces, grainAxis, type Board, type FaceIndex } from '../core/board';
import type { Cabinet } from '../core/cabinet';
import type { Editor } from '../core/editor';
import { allMaterials, findMaterial, type Material } from '../core/materials';
import type { UnitSettings } from '../core/units';
import { AXES, type Axis } from '../core/vec';
import { CommitField, LengthField, PanelSection, shared } from './fields';
import { TrashIcon } from './icons';
import { tip } from './Tooltips';

const SIZE_FIELDS = [
  { key: 'length', label: 'Length' },
  { key: 'width', label: 'Width' },
  { key: 'thickness', label: 'Thickness' },
] as const;

const GRAIN_LABELS = ['Left to right', 'Front to back', 'Up and down'] as const;

/** Front first, because the front edge is the one most often banded. */
const BANDING_ORDER: readonly FaceIndex[] = [2, 3, 0, 1, 5, 4];

interface PanelHeadProps {
  editor: Editor;
  /** What kind of thing is selected, or how many. */
  kind: string;
  /** Left out when what is selected has no name to change here. */
  name?: { key: string; value: string | null; onCommit: (value: string) => void };
}

/** The top of a details panel: what is selected, its name to type over, and a way to delete it without a keyboard. */
export function PanelHead({ editor, kind, name }: PanelHeadProps) {
  return (
    <header className="panel-head">
      <div className="panel-title">
        <h2>{kind}</h2>
        {name && (
          <CommitField
            key={name.key}
            label="Name"
            value={name.value ?? ''}
            placeholder={name.value === null ? 'Several names' : undefined}
            onCommit={name.onCommit}
          />
        )}
      </div>
      <button
        type="button"
        className="icon-button danger"
        aria-label="Delete"
        onClick={() => editor.deleteSelection()}
        {...tip('Delete', { keys: 'Del' })}
      >
        <TrashIcon />
      </button>
    </header>
  );
}

interface InspectorProps {
  editor: Editor;
  boards: readonly Board[];
  materials: readonly Material[];
  units: UnitSettings;
}

/**
 * The details of the selected boards: name, material, size, grain, and
 * edge banding. With several boards selected, each change goes to all of them.
 */
export function Inspector({ editor, boards, materials, units }: InspectorProps) {
  const ids = boards.map((board) => board.id);
  const key = ids.join(' ');
  const one = boards.length === 1 ? boards[0]! : null;
  const materialId = shared(boards, (board) => board.materialId);
  const library = allMaterials(materials);

  // Grain only matters on boards whose material has one.
  const grained = boards.filter((board) => findMaterial(materials, board.materialId).grain);
  const grainAxes = AXES.filter((axis) => grained.some((board) => board.thicknessAxis !== axis));
  const faces = BANDING_ORDER.filter((face) => boards.some((board) => edgeFaces(board).includes(face)));

  return (
    <aside className="inspector" aria-label="Board details">
      <PanelHead
        editor={editor}
        kind={one ? 'Board' : `${boards.length} boards`}
        name={{
          key,
          value: shared(boards, (board) => board.name),
          onCommit: (value) => void editor.renameBoards(ids, value),
        }}
      />

      <PanelSection title="Size">
        <div className="field-grid">
          {SIZE_FIELDS.map(({ key: dimension, label }) => (
            <LengthField
              key={`${key} ${dimension}`}
              label={label}
              value={shared(boards, (board) => boardDimensions(board)[dimension])}
              units={units}
              onChange={(length) => editor.resizeBoards(ids, dimension, length)}
              refusal="Has to be more than zero"
            />
          ))}
        </div>
      </PanelSection>

      <PanelSection title="Material">
        <select
          aria-label="Material"
          value={materialId ?? ''}
          onChange={(event) => editor.setBoardMaterial(ids, event.target.value)}
        >
          {materialId === null && (
            <option value="" disabled>
              Several
            </option>
          )}
          {library.map((material) => (
            <option key={material.id} value={material.id}>
              {material.name}
            </option>
          ))}
        </select>
        <div className="field">
          <span>Grain runs</span>
          {grainAxes.length === 0 ? (
            <span className="panel-note">This material has no grain.</span>
          ) : (
            <div className="choices" role="group" aria-label="Grain direction">
              {grainAxes.map((axis: Axis) => {
                const applies = grained.filter((board) => board.thicknessAxis !== axis);
                return (
                  <button
                    key={axis}
                    type="button"
                    aria-pressed={applies.every((board) => grainAxis(board) === axis)}
                    onClick={() => editor.setBoardGrain(ids, axis)}
                  >
                    {GRAIN_LABELS[axis]}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </PanelSection>

      <PanelSection title="Edge banding">
        <div className="choices" role="group" aria-label="Banded edges">
          {faces.map((face) => {
            const applies = boards.filter((board) => edgeFaces(board).includes(face));
            const banded = applies.every((board) => board.banding?.includes(face));
            return (
              <button
                key={face}
                type="button"
                aria-pressed={banded}
                onClick={() => editor.setBoardBanding(ids, face, !banded)}
              >
                {FACE_NAMES[face]}
              </button>
            );
          })}
        </div>
      </PanelSection>
    </aside>
  );
}

interface MixedPanelProps {
  editor: Editor;
  boards: readonly Board[];
  cabinets: readonly Cabinet[];
}

/** Boards and cabinets selected together. They share no sizes, so there is only what can be done to them as a whole. */
export function MixedPanel({ editor, boards, cabinets }: MixedPanelProps) {
  const count = (amount: number, one: string) => (amount === 1 ? `1 ${one}` : `${amount} ${one}s`);
  return (
    <aside className="inspector" aria-label="Selection">
      <PanelHead editor={editor} kind={`${boards.length + cabinets.length} items`} />
      <p className="panel-note">
        {count(cabinets.length, 'cabinet')} and {count(boards.length, 'board')}. Select one kind at a time to change
        sizes and materials.
      </p>
      <button type="button" className="toggle-button" onClick={() => editor.groupSelection()} {...tip('Group', { keys: 'Ctrl G' })}>
        Put into a group
      </button>
    </aside>
  );
}
