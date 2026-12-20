export const DAY = 1440;

export const clock = (m: number) => {
  const minute = ((m % DAY) + DAY) % DAY;
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
};
export const wait = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`);
export const day = (date: string) =>
  new Date(`${date}T00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
export const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
export const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

/** The middle of the change-time range splits the colours. The chance itself uses the whole range. */
export const middle = (change: number[]) => Math.round((change[0] + change[change.length - 1]) / 2);

export interface Night {
  at: number;
  date?: string;
}
export interface Bin {
  from: number;
  late: boolean;
  name: string;
  mark: string;
  nights: Night[];
}

/** Groups arrivals into columns. The change from blue to orange falls exactly between two of them. */
export function binned(nights: Night[], cutoff: number) {
  const sorted = [...nights].sort((a, b) => a.at - b.at), newest = sorted[sorted.length - 1].at;
  // Wider columns for long waits, and a few freak early nights share the first column.
  const early = sorted[Math.floor(sorted.length / 50)].at;
  const size = [10, 20, 30, 60].find(s => (cutoff - early) / s <= 16) ?? 120;
  const first = Math.max(-18, Math.floor((early - cutoff - 1) / size));
  const last = Math.max(4, Math.min(9, Math.floor((newest - cutoff - 1) / size)));
  const bins: Bin[] = [];
  for (let i = Math.min(first, -5); i <= last; i++)
    bins.push({ from: cutoff + i * size + 1, late: i >= 0, name: "", mark: "", nights: [] });
  for (const night of sorted)
    bins[Math.max(0, Math.min(bins.length - 1, Math.floor((night.at - bins[0].from) / size)))].nights.push(night);
  const open = newest >= bins[bins.length - 1].from + size;
  bins.forEach((b, i) => {
    const end = open && i === bins.length - 1;
    b.name = end ? `${clock(b.from)} or later`
      : !i && sorted[0].at < b.from ? `${clock(b.from + size - 1)} or earlier`
      : `${clock(b.from)} to ${clock(b.from + size - 1)}`;
    b.mark = clock(b.from - 1) + (end ? "+" : "");
  });
  return { bins, size, open };
}
