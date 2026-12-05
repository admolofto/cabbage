import { describe, expect, it } from "vitest";
import { addCabinets, EMPTY_DOCUMENT } from "./document";
import { createCabinet } from "./cabinet";
import { buildCutList, type CutGroup, type CutPart } from "./cut-list";
import { BUILT_IN_MATERIALS, defaultStock } from "./materials";
import {
  DEFAULT_SHEET_SETTINGS,
  layOutGroup,
  type LaidOutSheet,
} from "./sheet-layout";
import { inchFraction as inch } from "./units";

const settings = DEFAULT_SHEET_SETTINGS.imperial;
const plywood = BUILT_IN_MATERIALS.find((m) => m.id === "plywood")!;
const mdf = BUILT_IN_MATERIALS.find((m) => m.id === "mdf")!;

function part(
  key: string,
  length: number,
  width: number,
  quantity: number,
): CutPart {
  const boardIds = Array.from({ length: quantity }, (_, i) => `${key}-${i}`);
  return {
    key,
    quantity,
    length: inch(length),
    width: inch(width),
    thickness: inch(0, 3, 4),
    bandedLengthEdges: 0,
    bandedWidthEdges: 0,
    names: [key],
    boardIds,
    boardNames: boardIds.map(() => key),
    ownerIds: boardIds,
    renamable: true,
    oversize: false,
  };
}

function group(parts: CutPart[], material = plywood): CutGroup {
  return {
    key: material.id,
    material,
    thickness: inch(0, 3, 4),
    parts,
    pieces: 0,
    area: 0,
    sheetsAtLeast: 0,
    banding: 0,
  };
}

/** Every part on the sheet, kerf apart from each other and inside the sheet, and no cut runs through a part. */
function expectSound(sheet: LaidOutSheet) {
  for (const p of sheet.parts) {
    expect(p.x).toBeGreaterThanOrEqual(0);
    expect(p.y).toBeGreaterThanOrEqual(0);
    expect(p.x + p.w).toBeLessThanOrEqual(settings.length);
    expect(p.y + p.h).toBeLessThanOrEqual(settings.width);
  }
  sheet.parts.forEach((a, i) =>
    sheet.parts.slice(i + 1).forEach((b) => {
      const apart =
        a.x + a.w + settings.kerf <= b.x ||
        b.x + b.w + settings.kerf <= a.x ||
        a.y + a.h + settings.kerf <= b.y ||
        b.y + b.h + settings.kerf <= a.y;
      expect(apart).toBe(true);
    }),
  );
  for (const cut of sheet.cuts) {
    for (const p of sheet.parts) {
      if (cut.direction === "cross") {
        const crosses =
          cut.x1 > p.x &&
          cut.x1 < p.x + p.w &&
          Math.max(cut.y1, p.y) < Math.min(cut.y2, p.y + p.h);
        expect(crosses).toBe(false);
      } else {
        const crosses =
          cut.y1 > p.y &&
          cut.y1 < p.y + p.h &&
          Math.max(cut.x1, p.x) < Math.min(cut.x2, p.x + p.w);
        expect(crosses).toBe(false);
      }
    }
  }
}

describe("sheet layout", () => {
  it("fits four cabinet sides on one sheet, grain running the long way", () => {
    const layout = layOutGroup(group([part("Side", 34.5, 23.25, 4)]), settings);
    expect(layout.sheets).toHaveLength(1);
    const [sheet] = layout.sheets;
    expect(sheet!.parts).toHaveLength(4);
    for (const p of sheet!.parts) {
      expect(p.turned).toBe(false);
      expect(p.w).toBe(inch(34.5));
    }
    expectSound(sheet!);
  });

  it("turns parts without grain when that saves a sheet, and never turns grained ones", () => {
    // 47 long by 30 wide: two fit across a sheet only when turned (30 + 30 is over 48, 47 + 47 is under 96).
    const strips = [part("Panel", 47, 30, 2), part("Panel", 47, 30, 2)];
    strips[1] = { ...strips[1]!, key: "Panel2", boardIds: ["x", "y"] };
    const grained = layOutGroup(group(strips), settings);
    const plain = layOutGroup(group(strips, mdf), settings);
    expect(grained.sheets.every((s) => s.parts.every((p) => !p.turned))).toBe(
      true,
    );
    expect(plain.sheets.length).toBeLessThanOrEqual(grained.sheets.length);
    for (const sheet of [...grained.sheets, ...plain.sheets])
      expectSound(sheet);
  });

  it("lists parts bigger than a sheet instead of placing them", () => {
    const layout = layOutGroup(
      group([part("Panel", 100, 20, 1), part("Shelf", 30, 10, 2)]),
      settings,
    );
    expect(layout.tooBig.map((p) => p.name)).toEqual(["Panel"]);
    expect(layout.sheets[0]!.parts).toHaveLength(2);
  });

  it("numbers the cuts from 1 on every sheet", () => {
    const layout = layOutGroup(group([part("Shelf", 30, 11, 9)]), settings);
    for (const sheet of layout.sheets) {
      expect(sheet.cuts.map((c) => c.order)).toEqual(
        sheet.cuts.map((_, i) => i + 1),
      );
      expectSound(sheet);
    }
  });

  it("lays out a real cabinet soundly", () => {
    const cabinet = createCabinet(
      "c1",
      "Base 1",
      "base",
      "imperial",
      defaultStock("imperial"),
    );
    const groups = buildCutList(
      addCabinets(EMPTY_DOCUMENT, [
        cabinet,
        { ...cabinet, id: "c2", name: "Base 2" },
      ]),
    );
    for (const g of groups.filter((entry) => entry.material.kind === "sheet")) {
      const layout = layOutGroup(g, settings);
      const placed = layout.sheets.reduce((sum, s) => sum + s.parts.length, 0);
      expect(placed + layout.tooBig.length).toBe(g.pieces);
      for (const sheet of layout.sheets) expectSound(sheet);
    }
  });
});
