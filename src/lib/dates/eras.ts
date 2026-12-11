/**
 * Japanese era names (元号) from 慶長 to 令和, and a few period names.
 *
 * `start` is the Western year that contains 元年 (the conventional
 * year-to-year table used in historical research). An era ends in the
 * year the next one starts, so 天保 is 1830–1844 (15 years).
 *
 * Month and day before 明治6年 (1873) are in the old lunisolar calendar and
 * are NOT converted: they sort by year only (see parse.ts).
 */
export type Era = { name: string; start: number; aliases?: string[] };

export const ERAS: Era[] = [
  { name: '慶長', start: 1596 },
  { name: '元和', start: 1615 },
  { name: '寛永', start: 1624 },
  { name: '正保', start: 1644 },
  { name: '慶安', start: 1648 },
  { name: '承応', start: 1652, aliases: ['承應'] },
  { name: '明暦', start: 1655, aliases: ['明曆'] },
  { name: '万治', start: 1658, aliases: ['萬治'] },
  { name: '寛文', start: 1661 },
  { name: '延宝', start: 1673, aliases: ['延寶'] },
  { name: '天和', start: 1681 },
  { name: '貞享', start: 1684, aliases: ['貞亨'] },
  { name: '元禄', start: 1688, aliases: ['元祿'] },
  { name: '宝永', start: 1704, aliases: ['寶永'] },
  { name: '正徳', start: 1711 },
  { name: '享保', start: 1716 },
  { name: '元文', start: 1736 },
  { name: '寛保', start: 1741 },
  { name: '延享', start: 1744 },
  { name: '寛延', start: 1748 },
  { name: '宝暦', start: 1751, aliases: ['寶暦', '宝曆', '寶曆'] },
  { name: '明和', start: 1764 },
  { name: '安永', start: 1772 },
  { name: '天明', start: 1781 },
  { name: '寛政', start: 1789 },
  { name: '享和', start: 1801 },
  { name: '文化', start: 1804 },
  { name: '文政', start: 1818 },
  { name: '天保', start: 1830 },
  { name: '弘化', start: 1844 },
  { name: '嘉永', start: 1848 },
  { name: '安政', start: 1854 },
  { name: '万延', start: 1860, aliases: ['萬延'] },
  { name: '文久', start: 1861 },
  { name: '元治', start: 1864 },
  { name: '慶応', start: 1865, aliases: ['慶應'] },
  { name: '明治', start: 1868 },
  { name: '大正', start: 1912 },
  { name: '昭和', start: 1926 },
  { name: '平成', start: 1989 },
  { name: '令和', start: 2019 },
];

/** Western year when the Gregorian calendar was adopted in Japan (明治6年). */
export const GREGORIAN_FROM_YEAR = 1873;

/** Longer periods written as 「〜時代」. */
export const PERIODS: Array<{ name: string; start: number; end: number | null }> = [
  { name: '江戸時代', start: 1603, end: 1868 },
  { name: '明治時代', start: 1868, end: 1912 },
  { name: '大正時代', start: 1912, end: 1926 },
  { name: '昭和時代', start: 1926, end: 1989 },
  { name: '平成時代', start: 1989, end: 2019 },
];

const byName = new Map<string, number>();
ERAS.forEach((e, i) => {
  byName.set(e.name, i);
  e.aliases?.forEach((a) => byName.set(a, i));
});

/** All era spellings, longest first (for regular expressions). */
export const ERA_NAMES = [...byName.keys()].sort((a, b) => b.length - a.length);

export function findEra(name: string): { era: Era; end: number | null } | null {
  const i = byName.get(name);
  if (i === undefined) return null;
  const next = ERAS[i + 1];
  return { era: ERAS[i], end: next ? next.start : null };
}

/** Number of years of an era (天保 → 15), or null for the current era. */
export function eraLength(name: string): number | null {
  const found = findEra(name);
  if (!found || found.end === null) return null;
  return found.end - found.era.start + 1;
}
