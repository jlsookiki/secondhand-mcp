const LETTERS = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i));
const REGION_CODES = LETTERS.flatMap((first) => LETTERS.map((second) => first + second));

const FULL_NAMES = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
const SHORT_NAMES = new Intl.DisplayNames(['en'], { type: 'region', style: 'short', fallback: 'none' });

const COUNTRIES = new Map(
  REGION_CODES.flatMap((code) => {
    const full = FULL_NAMES.of(code)?.toLowerCase();
    if (!full) return [];
    const short = SHORT_NAMES.of(code)?.toLowerCase() ?? full;
    return [[full, full], [short, full]] as const;
  })
);

/** "uk" and "united kingdom" → "united kingdom"; undefined for anything that is not a country. */
export function countryNamed(name: string): string | undefined {
  return COUNTRIES.get(name.trim().toLowerCase());
}
