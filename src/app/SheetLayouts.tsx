import { useMemo } from "react";
import { ownerId } from "../core/cabinet";
import type { CutGroup } from "../core/cut-list";
import type { Editor } from "../core/editor";
import {
  DEFAULT_SHEET_SETTINGS,
  layOutGroup,
  type LaidOutSheet,
  type SheetSettings,
} from "../core/sheet-layout";
import { formatLength, toMm, type UnitSettings } from "../core/units";

/** How wide a sheet is drawn, in pixels. */
const SHEET_PIXELS = 520;

interface SheetLayoutsProps {
  editor: Editor;
  groups: readonly CutGroup[];
  highlighted: ReadonlySet<string>;
  units: UnitSettings;
}

function plural(count: number, one: string): string {
  return count === 1 ? `1 ${one}` : `${count} ${one}s`;
}

/**
 * Every sheet to buy, with the parts laid out on it and the cuts numbered in
 * the order to make them. Clicking a part picks it out in the 3D view.
 */
export function SheetLayouts({
  editor,
  groups,
  highlighted,
  units,
}: SheetLayoutsProps) {
  const settings = DEFAULT_SHEET_SETTINGS[units.system];
  const sheetGroups = useMemo(
    () => groups.filter((group) => group.material.kind === "sheet"),
    [groups],
  );
  const layouts = useMemo(
    () => sheetGroups.map((group) => layOutGroup(group, settings)),
    [sheetGroups, settings],
  );
  const lumber = groups.filter((group) => group.material.kind !== "sheet");

  const pick = (boardId: string) => {
    editor.setTool("select");
    if (highlighted.size === 1 && highlighted.has(boardId))
      editor.setSelection([]);
    else editor.highlightParts([boardId], [ownerId(boardId)]);
  };

  const sheetName = `${formatLength(settings.width, units)} x ${formatLength(settings.length, units)}`;

  return (
    <div className="sheet-layouts">
      <p className="sheet-note">
        Sheets of {sheetName}, {formatLength(settings.kerf, units)} saw kerf.
        Every cut runs straight through, edge to edge; make them in the numbered
        order. Grain runs the long way of each sheet.
      </p>
      {sheetGroups.map((group, index) => {
        const layout = layouts[index]!;
        const used =
          layout.sheets.length === 0
            ? 0
            : layout.sheets.reduce((sum, s) => sum + s.used, 0) /
              layout.sheets.length;
        return (
          <section key={group.key} className="sheet-group">
            <h3>
              <strong>
                {group.material.name}, {formatLength(group.thickness, units)}
              </strong>
              <span>
                {plural(layout.sheets.length, "sheet")} ·{" "}
                {Math.round(used * 100)}% used
              </span>
            </h3>
            {layout.tooBig.length > 0 && (
              <p className="warning-chip sheet-too-big">
                Bigger than a sheet, not laid out:{" "}
                {layout.tooBig.map((part) => part.name).join(", ")}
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
      {sheetGroups.length === 0 && (
        <p className="cutlist-empty">No sheet goods in the model yet.</p>
      )}
      {lumber.length > 0 && (
        <p className="sheet-note">
          {lumber.map((group) => group.material.name).join(", ")} is bought by
          the board, so it is not laid out on sheets.
        </p>
      )}
    </div>
  );
}

interface SheetDrawingProps {
  sheet: LaidOutSheet;
  settings: SheetSettings;
  color: string;
  grain: boolean;
  highlighted: ReadonlySet<string>;
  units: UnitSettings;
  onPick: (boardId: string) => void;
}

function SheetDrawing({
  sheet,
  settings,
  color,
  grain,
  highlighted,
  units,
  onPick,
}: SheetDrawingProps) {
  const scale = SHEET_PIXELS / toMm(settings.length);
  const px = (length: number) => toMm(length) * scale;
  const width = SHEET_PIXELS;
  const height = px(settings.width);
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
        <pattern
          id="sheet-grain"
          width="40"
          height="7"
          patternUnits="userSpaceOnUse"
        >
          <path d="M0 3.5 H26" className="sheet-grain-line" />
        </pattern>
      )}
      <rect
        className="sheet-offcut"
        x={0}
        y={0}
        width={width}
        height={height}
      />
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
            <rect
              x={x}
              y={y}
              width={w}
              height={h}
              style={on ? undefined : { fill: color }}
            />
            {grain && (
              <rect
                x={x}
                y={y}
                width={w}
                height={h}
                fill="url(#sheet-grain)"
                className="sheet-grain"
              />
            )}
            {roomy && (
              <text
                x={x + w / 2}
                y={y + h / 2 - 2}
                textAnchor="middle"
                className="sheet-part-name"
              >
                {part.name}
              </text>
            )}
            {roomy && (
              <text
                x={x + w / 2}
                y={y + h / 2 + 10}
                textAnchor="middle"
                className="sheet-part-size"
              >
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
