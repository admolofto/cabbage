import type { ReactNode } from 'react';

function Icon({ size = 22, children }: { size?: number; children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/** A head of cabbage: an outer leaf, folded round, with its veins. */
export function LogoMark() {
  return (
    <svg className="logo-mark" width="26" height="26" viewBox="0 0 32 32" aria-hidden="true">
      <circle className="logo-leaf" cx="16" cy="16" r="13" />
      <path
        className="logo-vein"
        d="M16 3c-5 4-7 9-7 13s2 9 7 13M16 3c5 4 7 9 7 13s-2 9-7 13M16 9v20"
      />
    </svg>
  );
}

// Tools

/** An arrow pointer. */
export function SelectIcon() {
  return (
    <Icon>
      <path d="M6 3.5l12.5 8-5.6 1.3 3.2 6-2.3 1.2-3.2-6L6.6 18z" />
    </Icon>
  );
}

/** A board lying flat, seen from above and to one side, with its grain. */
export function BoardIcon() {
  return (
    <Icon>
      <path d="M2.5 11.5L14 6l7.5 3.6L10 15.2z" />
      <path d="M2.5 11.5v3l7.5 3.7v-3M21.5 9.6v3L10 18.2" />
      <path d="M7.5 11.9l5.6-2.7M11 12.7l4-1.9" strokeWidth="1.1" />
    </Icon>
  );
}

/** A cabinet seen from the front: a drawer over two doors, on a recessed base. */
export function CabinetIcon() {
  return (
    <Icon>
      <path d="M4 3.5h16V18H4zM4 8h16M12 8v10M6 18v2.5h12V18" />
      <path d="M10.8 5.8h2.4M9.8 11.5v1.8M14.2 11.5v1.8" strokeWidth="1.3" />
    </Icon>
  );
}

/** A block with an arrow drawing its top upward. */
export function PullIcon() {
  return (
    <Icon>
      <path d="M4 14.2l8-3.2 8 3.2-8 3.2z" />
      <path d="M4 14.2v3.6l8 3.2 8-3.2v-3.6M12 17.4V21" />
      <path d="M12 13.8V3M9 6l3-3 3 3" />
    </Icon>
  );
}

/** Arrows along two crossing lines. */
export function MoveIcon() {
  return (
    <Icon>
      <path d="M12 3v18M3 12h18" />
      <path d="M9.5 5.5L12 3l2.5 2.5M9.5 18.5L12 21l2.5-2.5M5.5 9.5L3 12l2.5 2.5M18.5 9.5L21 12l-2.5 2.5" />
    </Icon>
  );
}

/** An arrow sweeping a quarter of the way around a corner. */
export function RotateIcon() {
  return (
    <Icon>
      <path d="M4.5 4v15.5H20" />
      <path d="M4.5 8.5a11 11 0 0 1 11 11" strokeDasharray="0.1 3" />
      <path d="M9.5 4.6A15 15 0 0 1 19.4 14.5" />
      <path d="M20.9 11.4l-1.4 3.3-3.3-1.4" />
    </Icon>
  );
}

/** A tape measure with its blade pulled out. */
export function TapeIcon() {
  return (
    <Icon>
      <path d="M2.8 9.5a4 4 0 0 1 4-4h2.4a4.5 4.5 0 0 1 4.5 4.5v7H2.8z" />
      <circle cx="8.2" cy="11.2" r="2.1" />
      <path d="M13.7 17h7.5v-3.2M16.2 17v-1.6M18.7 17v-1.6" />
    </Icon>
  );
}

/** Two rings swinging around a point. */
export function OrbitIcon() {
  return (
    <Icon>
      <ellipse cx="12" cy="12" rx="9.3" ry="3.8" />
      <path d="M15.4 5.1C14.6 3.7 13.4 2.8 12 2.8c-2.2 0-3.9 4.1-3.9 9.2s1.7 9.2 3.9 9.2 3.9-4.1 3.9-9.2" />
      <path d="M13.6 10.6l2.3 1.6 2-2" />
    </Icon>
  );
}

/** An open hand, to slide the view around with. */
export function PanIcon() {
  return (
    <Icon>
      <path d="M8 12.2V5.6a1.5 1.5 0 0 1 3 0v5.2M11 10.6V4.3a1.5 1.5 0 0 1 3 0v6.5M14 11V5.8a1.5 1.5 0 0 1 3 0v6.4M17 9.4a1.5 1.5 0 0 1 3 0v4.8c0 3.9-2.6 6.6-6.4 6.6-3 0-4.6-1.2-6-3.4L4.3 13.2a1.5 1.5 0 0 1 2.5-1.7L8 13.2" />
    </Icon>
  );
}

// Commands

export function UndoIcon() {
  return (
    <Icon size={20}>
      <path d="M8 6L4 10l4 4" />
      <path d="M4 10h10a5 5 0 0 1 0 10h-3" />
    </Icon>
  );
}

export function RedoIcon() {
  return (
    <Icon size={20}>
      <path d="M16 6l4 4-4 4" />
      <path d="M20 10H10a5 5 0 0 0 0 10h3" />
    </Icon>
  );
}

/** Corner brackets closing in on a box. */
export function FitIcon() {
  return (
    <Icon size={20}>
      <path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4" />
      <rect x="8.5" y="8.5" width="7" height="7" rx="0.8" />
    </Icon>
  );
}

/** A cabinet door, on or swung open. */
export function FrontsIcon({ open }: { open: boolean }) {
  return (
    <Icon size={20}>
      <path d="M5 3.5h14v17H5z" />
      {open ? <path d="M5 3.5l8 2.6v17L5 20.5M10.4 13.2v1.9M13 9h6M13 14.5h6" /> : <path d="M16 11v2.4" />}
    </Icon>
  );
}

export function HelpIcon() {
  return (
    <Icon size={20}>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.6 9.3a2.5 2.5 0 1 1 3.6 2.3c-.8.4-1.2 1-1.2 1.9" />
      <circle cx="12" cy="16.6" r="0.6" fill="currentColor" stroke="none" />
    </Icon>
  );
}

export function CloseIcon() {
  return (
    <Icon size={18}>
      <path d="M6 6l12 12M18 6L6 18" />
    </Icon>
  );
}

export function TrashIcon() {
  return (
    <Icon size={18}>
      <path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.9 12.5h9.2L17.5 7M10.2 10.5v5.5M13.8 10.5v5.5" />
    </Icon>
  );
}

export function PlusIcon() {
  return (
    <Icon size={16}>
      <path d="M12 5v14M5 12h14" />
    </Icon>
  );
}

/** A sheet of paper with a folded corner. */
export function FileIcon() {
  return (
    <Icon>
      <path d="M6 3.5h8L18.5 8v12.5H6zM14 3.5V8h4.5" />
    </Icon>
  );
}

export function ChevronIcon() {
  return (
    <svg className="chevron" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path
        d="M3 4.5L6 7.5l3-3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
