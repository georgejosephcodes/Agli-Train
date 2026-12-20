import type { Odds } from "./api";

export interface Day {
  date: string;
  at: number | null; // null: no record
  guessed: boolean;
}
export interface Month {
  name: string; // "January 2024"
  days: Day[];
}
export interface Winter {
  year: number; // the December it starts in
  months: Month[];
  nights: Day[]; // only those with an arrival
}

const month = (year: number, m: number) => new Date(year, m, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });

/** A calendar of every winter with records, newest first. Days without a record stay in it as gaps. */
export function winters({ past, earlier }: Pick<Odds, "past" | "earlier">): Winter[] {
  const known = new Map<string, Day>();
  for (const [date, at] of earlier?.nights ?? []) known.set(date, { date, at, guessed: true });
  for (const [date, at] of past) known.set(date, { date, at, guessed: false });
  const years = new Set([...known.keys()].map(d => +d.slice(0, 4) - (d.slice(5, 7) === "12" ? 0 : 1)));
  return [...years].sort((a, b) => b - a).map(year => {
    const months = [[year, 11], [year + 1, 0], [year + 1, 1]].map(([y, m]) => ({
      name: month(y, m),
      days: Array.from({ length: new Date(y, m + 1, 0).getDate() }, (_, i) => {
        const date = `${y}-${String(m + 1).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`;
        return known.get(date) ?? { date, at: null, guessed: false };
      }),
    }));
    return { year, months, nights: months.flatMap(x => x.days).filter(d => d.at !== null) };
  });
}

/** The few numbers worth reading first. Recorded nights only. */
export function summary(past: Odds["past"], cutoff: number) {
  const late = past.filter(n => n[1] > cutoff), sorted = past.map(n => n[1]).sort((a, b) => a - b);
  const months = ["12", "01", "02"].map(m => {
    const all = past.filter(n => n[0].slice(5, 7) === m);
    return { name: new Date(2000, +m - 1, 1).toLocaleDateString("en-GB", { month: "long" }), all: all.length, late: all.filter(n => n[1] > cutoff).length };
  });
  return {
    late: late.length, usual: sorted[Math.floor(sorted.length / 2)],
    worst: months.filter(m => m.all).reduce((a, b) => (b.late / b.all > a.late / a.all ? b : a)),
    latest: past.reduce((a, b) => (b[1] > a[1] ? b : a)), from: past[0][0], to: past[past.length - 1][0],
  };
}
