import { useEffect, useRef, useState } from 'react';
import {
  IMPERIAL_PRECISIONS,
  METRIC_PRECISIONS,
  describeImperialPrecision,
  describeMetricPrecision,
  type UnitSettings,
} from '../core/units';
import { ChevronIcon } from './icons';
import { tip } from './Tooltips';

interface UnitsMenuProps {
  units: UnitSettings;
  onChange: (change: Partial<UnitSettings>) => void;
}

/** The units everything is shown in, and how finely. Picked once in a while, so it folds away into one button. */
export function UnitsMenu({ units, onChange }: UnitsMenuProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const imperial = units.system === 'imperial';
  const precision = imperial
    ? describeImperialPrecision(units.imperialPrecision)
    : describeMetricPrecision(units.metricPrecision);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    // Caught before the tools hear it, so Escape closes the menu and nothing else.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  return (
    <div className="units-menu" ref={ref}>
      <button
        type="button"
        className="bar-button"
        aria-expanded={open}
        aria-label={`Units: ${imperial ? 'inches' : 'millimeters'}, shown to ${precision}`}
        onClick={() => setOpen(!open)}
        {...(open ? {} : tip('Units', { note: 'Inches or millimeters, and how finely sizes are shown.' }))}
      >
        <span className="units-system">{imperial ? 'Inches' : 'Millimeters'}</span>
        <span className="units-precision">{precision}</span>
        <ChevronIcon />
      </button>
      {open && (
        <div className="popover" role="group" aria-label="Units">
          <div className="segmented" role="group" aria-label="Measure in">
            <button type="button" aria-pressed={imperial} onClick={() => onChange({ system: 'imperial' })}>
              Inches
            </button>
            <button type="button" aria-pressed={!imperial} onClick={() => onChange({ system: 'metric' })}>
              Millimeters
            </button>
          </div>
          <span className="popover-label">Show sizes to the nearest</span>
          <div className="choices" role="group" aria-label="Show sizes to the nearest">
            {imperial
              ? IMPERIAL_PRECISIONS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={value === units.imperialPrecision}
                    onClick={() => onChange({ imperialPrecision: value })}
                  >
                    {describeImperialPrecision(value)}
                  </button>
                ))
              : METRIC_PRECISIONS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={value === units.metricPrecision}
                    onClick={() => onChange({ metricPrecision: value })}
                  >
                    {describeMetricPrecision(value)}
                  </button>
                ))}
          </div>
        </div>
      )}
    </div>
  );
}
