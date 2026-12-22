import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { parseLength } from '../core/parse-length';
import { formatLength, type Length, type UnitSettings } from '../core/units';

/** How long the note about a value that was turned down stays up, in milliseconds. */
const REFUSED_FOR = 2600;

interface CommitFieldProps {
  label: string;
  value: string;
  placeholder?: string;
  /** Takes the new text. Returns why it was turned down, or nothing when it was taken. */
  onCommit: (value: string) => string | void;
}

/**
 * A text box that holds what is typed until Enter or until the box is left,
 * so a name is one undo step however many keys it took. Escape puts the old
 * text back. Text that is turned down is replaced by what is really there,
 * and a short note under the box says why.
 */
export function CommitField({ label, value, placeholder, onCommit }: CommitFieldProps) {
  const [draft, setDraft] = useState(value);
  // What the box last showed from outside. When that changes, say after an undo, the box follows.
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setDraft(value);
  }
  const [refused, setRefused] = useState<string | null>(null);
  const noteId = useId();
  useEffect(() => {
    if (refused === null) return;
    const timer = setTimeout(() => setRefused(null), REFUSED_FOR);
    return () => clearTimeout(timer);
  }, [refused]);

  // A box that goes away with text still in it, because the selection moved on, keeps that text.
  const latest = useRef({ draft, value, onCommit });
  useEffect(() => {
    latest.current = { draft, value, onCommit };
  });
  useEffect(
    () => () => {
      const last = latest.current;
      if (last.draft !== last.value) last.onCommit(last.draft);
    },
    [],
  );

  return (
    <span className="commit-field" data-refused={refused !== null || undefined}>
      <input
        type="text"
        aria-label={label}
        aria-describedby={refused === null ? undefined : noteId}
        autoComplete="off"
        spellCheck={false}
        value={draft}
        placeholder={placeholder}
        onChange={(event) => {
          setDraft(event.target.value);
          setRefused(null);
        }}
        onFocus={(event) => event.currentTarget.select()}
        onBlur={() => {
          if (draft !== value) setRefused(onCommit(draft) ?? null);
          // If the change was turned down, show what is really there.
          setDraft(value);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.currentTarget.blur();
          } else if (event.key === 'Escape') {
            setDraft(value);
            // Leave the box without committing, on the next turn so the old text is back first.
            const input = event.currentTarget;
            setTimeout(() => input.blur(), 0);
          }
        }}
      />
      {refused !== null && (
        <span className="refused-note" id={noteId} role="status">
          {refused}
        </span>
      )}
    </span>
  );
}

/** The value all the items share, or null when they differ. */
export function shared<Item, T>(items: readonly Item[], read: (item: Item) => T): T | null {
  const first = read(items[0]!);
  return items.every((item) => read(item) === first) ? first : null;
}

const UNREADABLE = 'Not a measurement';

/** Reads a typed length and hands it on. Returns why it was turned down, or nothing when it was taken. */
export function commitLength(
  text: string,
  units: UnitSettings,
  current: Length | null,
  apply: (length: Length) => boolean,
  refusal: string,
): string | void {
  const length = parseLength(text, units.system);
  if (length === null) return UNREADABLE;
  // The same size written another way, such as 36 for 36", is not a change and not a mistake.
  if (length === current) return;
  if (!apply(length)) return refusal;
}

interface LengthFieldProps {
  label: string;
  /** Read out in place of the label where the label alone does not say enough. */
  fullLabel?: string;
  /** Null when several things are selected and their sizes differ. */
  value: Length | null;
  units: UnitSettings;
  /** Applies a new size. Returns false when it cannot be built. */
  onChange: (length: Length) => boolean;
  refusal?: string;
}

/** A length under its label, narrow enough for three to sit side by side. */
export function LengthField({
  label,
  fullLabel = label,
  value,
  units,
  onChange,
  refusal = 'Too small or too big to build',
}: LengthFieldProps) {
  return (
    <label className="field">
      <span>{label}</span>
      <CommitField
        label={fullLabel}
        value={value === null ? '' : formatLength(value, units)}
        placeholder={value === null ? 'Several' : undefined}
        onCommit={(text) => commitLength(text, units, value, onChange, refusal)}
      />
    </label>
  );
}

interface PanelSectionProps {
  title: string;
  /** Sits at the right end of the heading. */
  action?: ReactNode;
  children: ReactNode;
}

/** One headed part of a details panel. */
export function PanelSection({ title, action, children }: PanelSectionProps) {
  return (
    <section className="panel-section" aria-label={title}>
      <header>
        <h3>{title}</h3>
        {action}
      </header>
      {children}
    </section>
  );
}
