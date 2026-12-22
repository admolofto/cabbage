import type { Editor, EditorState, ToolId } from '../core/editor';
import { parseLength, parseLengthList } from '../core/parse-length';
import { formatLength, type Length, type UnitSettings, type UnitSystem } from '../core/units';
import type { ToolManager } from '../tools/tool-manager';
import { tapeWindow } from './tape';

/** Tools whose measurement is a single length, which is what a tape can show. */
const TAPE_TOOLS: ReadonlySet<ToolId> = new Set(['board', 'pull', 'move', 'tape']);

interface TapeBladeProps {
  length: Length;
  system: UnitSystem;
  width: number;
  height: number;
  /** How far apart the finest lines are: sixteenths of an inch, or millimeters. */
  pixelsPerStep: number;
}

/** The stretch of a tape measure around a length, with the length marked in the middle the way a pencil would. */
export function TapeBlade({ length, system, width, height, pixelsPerStep }: TapeBladeProps) {
  const { lines, numbers, hook } = tapeWindow(length, system, width, pixelsPerStep);
  const start = hook ?? 0;
  const middle = width / 2;
  return (
    <svg className="tape-blade" viewBox={`0 0 ${width} ${height}`} width={width} height={height} aria-hidden="true">
      <rect className="tape-steel" x={start} width={Math.max(0, width - start)} height={height} />
      <path
        className="tape-lines"
        d={lines.map(({ x, reach }) => `M${x.toFixed(2)} 0V${(reach * height).toFixed(1)}`).join('')}
      />
      {numbers.map(({ x, text, major }) => (
        <text
          key={text}
          className="tape-number"
          data-major={major || undefined}
          x={x - 3}
          y={height - 4}
          textAnchor="end"
          fontSize={height * 0.46}
        >
          {text}
        </text>
      ))}
      {hook !== null && <path className="tape-hook" d={`M${start} -1V${height + 1}`} />}
      <path className="tape-mark" d={`M${middle - 5} 0L${middle} ${height * 0.52}L${middle + 5} 0`} />
      <path className="tape-mark" d={`M${middle} ${height * 0.52}V${height}`} />
    </svg>
  );
}

/** The length in the box: what is typed when that reads as one, otherwise what the tool measures. */
function lengthIn(text: string, system: UnitSystem): Length | null {
  const plain = text.replace(/^[~=]\s*/, '');
  const list = parseLengthList(plain, system);
  const length = list ? list[list.length - 1]! : parseLength(plain, system);
  return length === null ? null : Math.abs(length);
}

/** What typed text comes to, when it is a sum or in other units and so does not say so itself. */
function resultOf(typed: string, units: UnitSettings): string | null {
  const length = parseLength(typed.replace(/^=\s*/, ''), units.system);
  if (length === null) return null;
  const result = formatLength(length, units);
  const bare = (text: string) => text.replace(/^=/, '').replace(/["\s-]|mm|in/g, '');
  return bare(result) === bare(typed) ? null : result;
}

interface MeasureTapeProps {
  state: EditorState;
  editor: Editor;
  tools: ToolManager;
}

/**
 * What the active tool is measuring, at the bottom of the view, over a
 * stretch of tape that runs along with it. Typing anywhere on the page fills
 * the box, and it also works as an ordinary text box for a tablet's keyboard.
 * It is put away while there is nothing to measure or type.
 */
export function MeasureTape({ state, editor, tools }: MeasureTapeProps) {
  const { tool, units } = state;
  const { label, value, typed, error } = state.measurement;
  const accepts = tools.active()?.acceptsMeasurement() ?? false;
  if (!accepts && value === '' && typed === null) return null;

  const [name, axis] = /^(.*) ([XYZ])$/.exec(label)?.slice(1) ?? [label, null];
  // Half-typed text may not read as a length yet. The tape stays where the tool is until it does.
  const reading = (typed === null ? null : lengthIn(typed, units.system)) ?? lengthIn(value, units.system) ?? 0;
  const length = TAPE_TOOLS.has(tool) ? reading : null;
  const result = typed === null ? null : resultOf(typed, units);
  const shown = typed ?? value;

  return (
    <div className="measure-tape" data-typing={typed !== null || undefined} data-error={error || undefined}>
      <label className="measure-row">
        <span className="measure-label">
          {name}
          {axis && <b data-axis={axis}>{axis}</b>}
        </span>
        <input
          className="measure-input"
          type="text"
          aria-label={label}
          aria-invalid={error || undefined}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          value={shown}
          placeholder={accepts ? 'Type a size' : ''}
          readOnly={!accepts}
          onFocus={(event) => event.currentTarget.select()}
          onBlur={() => {
            if (editor.getState().measurement.typed === '') editor.setTyped(null);
          }}
          onChange={(event) => editor.setTyped(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              if (tools.applyTyped()) event.currentTarget.blur();
            } else if (event.key === 'Escape') {
              editor.setTyped(null);
              event.currentTarget.blur();
            }
          }}
        />
        {typed !== null && (
          <span className="measure-aside" role={error ? 'alert' : undefined}>
            {error ? 'Can’t use that' : result !== null ? `= ${result}` : <kbd>Enter</kbd>}
          </span>
        )}
      </label>
      {length !== null && <TapeBlade length={length} system={units.system} width={316} height={24} pixelsPerStep={4} />}
    </div>
  );
}
