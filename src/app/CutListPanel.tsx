import { useMemo, useState } from 'react';
import {
  buildCutList,
  buildCutListByGroup,
  cutListByGroupCsv,
  cutListCsv,
  describeBanding,
  formatArea,
  formatRun,
  partName,
  type CutGroup,
  type CutPart,
} from '../core/cut-list';
import { partLetter } from '../core/cut-instructions';
import { resolveCutting, type CuttingSettings } from '../core/cutting';
import type { CabbageDocument } from '../core/document';
import type { Editor } from '../core/editor';
import { formatLength, toMm, type UnitSettings } from '../core/units';
import { CloseIcon } from './icons';
import { CommitField } from './Inspector';
import { downloadText } from './project-file';
import { SheetLayouts } from './SheetLayouts';

function plural(count: number, one: string): string {
  return count === 1 ? `1 ${one}` : `${count} ${one}s`;
}

/** The line under a group's heading: how much there is to cut and to buy. */
function groupSummary(group: CutGroup, units: UnitSettings, cutting: CuttingSettings | undefined): string {
  const facts = [plural(group.pieces, 'part'), formatArea(group.area, units)];
  if (group.material.kind === 'sheet') {
    const { sheet } = resolveCutting(cutting, group.material.id, units.system);
    const atLeast = Math.ceil(group.area / (toMm(sheet.length) * toMm(sheet.width)) - 1e-9);
    const size = `${formatLength(sheet.width, units)} x ${formatLength(sheet.length, units)}`;
    facts.push(`at least ${plural(atLeast, 'sheet')} of ${size}`);
  }
  if (group.banding > 0) facts.push(`${formatRun(group.banding, units)} of edge banding`);
  return facts.join(' · ');
}

const BY_GROUP_KEY = 'cabbage.cutlist.byGroup';

function readByGroup(): boolean {
  try {
    return localStorage.getItem(BY_GROUP_KEY) === '1';
  } catch {
    return false;
  }
}

interface CutListPanelProps {
  editor: Editor;
  document: CabbageDocument;
  selection: ReadonlySet<string>;
  highlighted: ReadonlySet<string>;
  units: UnitSettings;
  /** True while the cut list fills the window and the 3D view is out of sight. */
  full: boolean;
  onToggleFull: () => void;
  onClose: () => void;
}

/**
 * The cut list, docked under the 3D view. It is worked out from the boards as
 * they stand, so it is always current. Clicking a line selects its boards in
 * the view, or the cabinets they belong to, and picks out exactly those boards
 * in the view, even inside a cabinet. Clicking it again lets go. Typing in the
 * Part column renames boards that stand alone, all at once. The Sheets view
 * lays the parts out on full sheets.
 */
export function CutListPanel({
  editor,
  document,
  selection,
  highlighted,
  units,
  full,
  onToggleFull,
  onClose,
}: CutListPanelProps) {
  const groups = useMemo(() => buildCutList(document), [document]);
  const [view, setView] = useState<'parts' | 'sheets'>('parts');
  const [byGroup, setByGroup] = useState(readByGroup);
  const sections = useMemo(() => (byGroup ? buildCutListByGroup(document) : null), [byGroup, document]);
  const chooseByGroup = (value: boolean) => {
    setByGroup(value);
    try {
      localStorage.setItem(BY_GROUP_KEY, value ? '1' : '0');
    } catch {
      // Not remembered is fine.
    }
  };
  // One letter per cut list line, across the whole project, so a part is called the same thing everywhere.
  const letters = useMemo(
    () => new Map(groups.flatMap((group) => group.parts).map((part, index) => [part.key, partLetter(index)])),
    [groups],
  );
  const pieces = groups.reduce((total, group) => total + group.pieces, 0);
  const today = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });

  const isHighlighted = (part: CutPart) =>
    part.boardIds.length === highlighted.size && part.boardIds.every((id) => highlighted.has(id));

  const pickPart = (part: CutPart) => {
    editor.setTool('select');
    if (isHighlighted(part)) editor.setSelection([]);
    else editor.highlightParts(part.boardIds, part.ownerIds);
  };

  const renderGroup = (group: CutGroup) => (
    <table key={group.key} className="cutlist-table">
      <caption>
        <strong>
          {group.material.name}, {formatLength(group.thickness, units)}
        </strong>
        <span>{groupSummary(group, units, document.cutting)}</span>
      </caption>
      {/* Fixed column widths, so the columns line up from one group to the next. */}
      <colgroup>
        <col className="col-letter" />
        <col className="col-quantity" />
        <col className="col-part" />
        <col className="col-size" />
        <col className="col-size" />
        <col className="col-grain" />
        <col className="col-banding" />
      </colgroup>
      <thead>
        <tr>
          <th>Label</th>
          <th className="number">Qty</th>
          <th>Part</th>
          <th className="number">Length</th>
          <th className="number">Width</th>
          <th>Grain</th>
          <th>Edge banding</th>
        </tr>
      </thead>
      <tbody>
        {group.parts.map((part) => (
          <tr
            key={part.key}
            data-selected={part.ownerIds.every((id) => selection.has(id)) || undefined}
            data-highlighted={isHighlighted(part) || undefined}
            title={isHighlighted(part) ? 'Click again to let go' : 'Click to show in the model'}
            onClick={() => pickPart(part)}
          >
            <td className="part-letter">{letters.get(part.key)}</td>
            <td className="number">{part.quantity}</td>
            <td className="part-name">
              <div className="part-cell">
                {part.renamable ? (
                  <>
                    <CommitField
                      label={`Name of ${partName(part)}`}
                      value={partName(part)}
                      onCommit={(value) => editor.renameBoards(part.boardIds, value)}
                    />
                    <span className="print-name">{partName(part)}</span>
                  </>
                ) : (
                  // A cabinet names its own boards, so these are not typed over.
                  <span className="part-fixed">{partName(part)}</span>
                )}
                {part.oversize && <span className="warning-chip">Bigger than a full sheet</span>}
              </div>
            </td>
            <td className="number">{formatLength(part.length, units)}</td>
            <td className="number">{formatLength(part.width, units)}</td>
            <td>{group.material.grain ? 'Along length' : 'None'}</td>
            <td>{describeBanding(part)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <section className="cutlist" aria-label="Cut list">
      <header className="cutlist-header">
        <h2>Cut list</h2>
        <div className="segmented cutlist-views" role="group" aria-label="Show">
          <button type="button" aria-pressed={view === 'parts'} onClick={() => setView('parts')}>
            Parts
          </button>
          <button type="button" aria-pressed={view === 'sheets'} onClick={() => setView('sheets')}>
            Sheets
          </button>
        </div>
        {view === 'parts' && (
          <div className="segmented cutlist-views" role="group" aria-label="Organize">
            <button
              type="button"
              aria-pressed={!byGroup}
              title="Every part in the project together, by material"
              onClick={() => chooseByGroup(false)}
            >
              All together
            </button>
            <button
              type="button"
              aria-pressed={byGroup}
              title="A list for each group and cabinet in the object tree"
              onClick={() => chooseByGroup(true)}
            >
              By group
            </button>
          </div>
        )}
        <span className="cutlist-project">
          {document.name} · {today}
        </span>
        <span className="cutlist-summary">
          {pieces === 0
            ? 'No parts yet'
            : sections && view === 'parts'
              ? `${plural(pieces, 'part')} in ${plural(sections.length, 'list')}`
              : `${plural(pieces, 'part')} in ${plural(groups.length, 'group')}`}
        </span>
        <div className="cutlist-actions">
          <button
            type="button"
            className="quiet-button"
            disabled={pieces === 0}
            onClick={() =>
              downloadText(
                `${document.name} cut list.csv`,
                sections ? cutListByGroupCsv(sections, units) : cutListCsv(groups, units),
                'text/csv',
              )
            }
          >
            Export CSV
          </button>
          <button type="button" className="quiet-button" disabled={pieces === 0} onClick={() => window.print()}>
            Print
          </button>
          <button
            type="button"
            className="quiet-button"
            aria-pressed={full}
            title={full ? 'Shrink to half, with the model above' : 'Fill the window with the cut list'}
            onClick={onToggleFull}
          >
            {full ? 'Half screen' : 'Full screen'}
          </button>
          <button type="button" className="icon-button" aria-label="Close cut list" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>
      </header>

      <div className="cutlist-body">
        {pieces === 0 && <p className="cutlist-empty">Draw a board and it shows up here.</p>}
        {pieces > 0 && view === 'sheets' && (
          <SheetLayouts
            editor={editor}
            document={document}
            groups={groups}
            highlighted={highlighted}
            letters={letters}
            units={units}
          />
        )}
        {view === 'parts' && !sections && groups.map(renderGroup)}
        {view === 'parts' &&
          sections?.map((section) => (
            <section key={section.id ?? 'loose'} className="cutlist-section">
              <h3>
                {section.path.join(' / ')}
                <span>{plural(section.pieces, 'part')}</span>
              </h3>
              {section.groups.map(renderGroup)}
            </section>
          ))}
      </div>
    </section>
  );
}
