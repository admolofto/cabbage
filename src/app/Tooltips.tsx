import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/** How long the pointer rests on a control before its tip shows. Moving on to the next control shows that one at once. */
const DELAY = 450;
const WARM_FOR = 350;
const GAP = 8;
const MARGIN = 6;

type Side = 'right' | 'bottom' | 'top';

interface Tip {
  text: string;
  keys: string[];
  note: string | null;
  side: Side;
  anchor: DOMRect;
}

interface TipOptions {
  /** Keys that do the same thing, such as `Ctrl Z`. A space goes between keys pressed together. */
  keys?: string;
  /** A second line, for what the name alone does not say. */
  note?: string;
  side?: Side;
}

/** Spread onto a control to give it a tip. The tip is for the eye: the control still needs a name of its own. */
export function tip(text: string, { keys, note, side }: TipOptions = {}) {
  return { 'data-tip': text, 'data-tip-keys': keys, 'data-tip-note': note, 'data-tip-side': side };
}

function read(element: HTMLElement): Tip {
  const { tip: text = '', tipKeys, tipNote, tipSide } = element.dataset;
  return {
    text,
    keys: tipKeys ? tipKeys.split(' ') : [],
    note: tipNote ?? null,
    side: (tipSide as Side | undefined) ?? 'bottom',
    anchor: element.getBoundingClientRect(),
  };
}

/**
 * Shows the tip of whatever control the mouse rests on, or the keyboard lands
 * on. One layer serves the whole page, so a tip is never cut off by the panel
 * its control sits in. A finger has nothing to rest, so touch shows none.
 */
export function TooltipLayer() {
  const [shown, setShown] = useState<Tip | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let current: HTMLElement | null = null;
    let hiddenAt = -Infinity;

    const hide = () => {
      clearTimeout(timer);
      if (current?.dataset.tipOpen !== undefined) hiddenAt = performance.now();
      if (current) delete current.dataset.tipOpen;
      current = null;
      setShown(null);
    };
    const show = (element: HTMLElement, delay: number) => {
      hide();
      current = element;
      timer = setTimeout(() => {
        if (!element.isConnected) return;
        element.dataset.tipOpen = '';
        setShown(read(element));
      }, delay);
    };
    const tipped = (target: EventTarget | null) =>
      target instanceof Element ? target.closest<HTMLElement>('[data-tip]') : null;

    const onOver = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      const element = tipped(event.target);
      if (element === current) return;
      if (!element) hide();
      else show(element, performance.now() - hiddenAt < WARM_FOR || current?.dataset.tipOpen !== undefined ? 0 : DELAY);
    };
    const onFocus = (event: FocusEvent) => {
      const element = tipped(event.target);
      if (element?.matches(':focus-visible')) show(element, DELAY);
    };

    document.addEventListener('pointerover', onOver);
    document.addEventListener('focusin', onFocus);
    document.addEventListener('focusout', hide);
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('keydown', hide, true);
    document.addEventListener('scroll', hide, true);
    document.documentElement.addEventListener('pointerleave', hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('pointerover', onOver);
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('focusout', hide);
      document.removeEventListener('pointerdown', hide, true);
      document.removeEventListener('keydown', hide, true);
      document.removeEventListener('scroll', hide, true);
      document.documentElement.removeEventListener('pointerleave', hide);
    };
  }, []);

  // Placed once its size is known, and kept inside the window.
  useLayoutEffect(() => {
    const node = ref.current;
    if (!shown || !node) return;
    const { anchor, side } = shown;
    const { offsetWidth: width, offsetHeight: height } = node;
    let left = side === 'right' ? anchor.right + GAP : anchor.left + anchor.width / 2 - width / 2;
    let top =
      side === 'right'
        ? anchor.top + anchor.height / 2 - height / 2
        : side === 'top'
          ? anchor.top - height - GAP
          : anchor.bottom + GAP;
    if (side === 'bottom' && top + height > window.innerHeight - MARGIN) top = anchor.top - height - GAP;
    left = Math.max(MARGIN, Math.min(left, window.innerWidth - width - MARGIN));
    top = Math.max(MARGIN, Math.min(top, window.innerHeight - height - MARGIN));
    node.style.left = `${left}px`;
    node.style.top = `${top}px`;
  }, [shown]);

  if (!shown) return null;
  return (
    <div ref={ref} className="tooltip" aria-hidden="true">
      <span className="tooltip-name">
        {shown.text}
        {shown.keys.map((key) => (
          <kbd key={key}>{key}</kbd>
        ))}
      </span>
      {shown.note && <span className="tooltip-note">{shown.note}</span>}
    </div>
  );
}
