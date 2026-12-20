import { describe, expect, it } from "vitest";
import { hindi } from "./i18n";
import { binned, clock } from "./time";
import { plan, YOURS } from "./yard";

const nights = [1340, 1350, 1355, 1390, 1391, 1400, 2230].map(at => ({ at }));

describe("clock", () => {
  it("wraps replay minutes before and after midnight", () => {
    expect(clock(-13)).toBe("23:47");
    expect(clock(1497)).toBe("00:57");
  });
});

describe("binned", () => {
  const { bins } = binned(nights, 1390);
  it("keeps every night", () => expect(bins.flatMap(b => b.nights)).toHaveLength(nights.length));
  it("splits exactly at the last minute that still works", () => {
    expect(bins.filter(b => !b.late).flatMap(b => b.nights).map(n => n.at)).toEqual([1340, 1350, 1355, 1390]);
    expect(bins.find(b => b.late)!.mark).toBe(clock(1390));
  });
  it("gathers very late nights in the last column", () => expect(bins.at(-1)!.name).toMatch(/or later$/));
});

describe("plan", () => {
  const state = { bins: binned(nights, 1390).bins, due: 1355, second: "20156", hub: "New Delhi", risk: 0, signal: "go" as const };
  it("parks blue left and orange right of the next train", () => {
    const { coaches, yours, gap } = plan(state, 3);
    expect(yours).toHaveLength(YOURS);
    for (const c of coaches) expect(Math.sign(c.x - gap)).toBe(c.kind === "late" ? 1 : -1);
  });
  it("puts every night on one siding on paper", () => expect(new Set(plan(state, 1).coaches.map(c => c.x)).size).toBe(1));
});

describe("hindi", () => {
  it("translates sentences with numbers inside a paragraph", () => {
    expect(hindi("Based on 27 past winter nights from Aligarh. Keep a later train in mind."))
      .toBe("Aligarh से आगे की 27 पिछली सर्द रातों के आधार पर। बाद की एक ट्रेन ध्यान में रखें।");
  });
  it("leaves unknown text alone", () => expect(hindi("12003")).toBe("12003"));
});
