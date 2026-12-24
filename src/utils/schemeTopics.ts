/**
 * One card for each scheme. The AI search adds the same scheme again under a
 * slightly different name ("… Programme", "… Scheme 2026"), so titles are
 * compared by the words that say what the scheme is about.
 */
const GENERIC = new Set(
  ('a an and at at for from in of on the to with national agricultural agriculture agri krishi scheme schemes program programme project ' +
    'subsidy subsidies support assistance service special bangladesh bank government concessional based price prices').split(' ')
);

const SAME_WORD: Record<string, string> = {
  mechanisation: 'machinery',
  mechanization: 'machinery',
  machine: 'machinery',
  loan: 'credit',
  loans: 'credit',
  fertiliser: 'fertilizer',
  crops: 'crop',
  seeds: 'seed',
  farmers: 'farmer',
};

/** The distinctive words of an English title, sorted; '' when nothing is left. */
export const schemeTopic = (titleEn: string | null | undefined): string =>
  [
    ...new Set(
      String(titleEn ?? '')
        .toLowerCase()
        .replace(/['’]/g, '')
        .split(/[^a-z0-9]+/)
        .filter((w) => w && !/^(19|20)\d\d$/.test(w) && !GENERIC.has(w))
        .map((w) => SAME_WORD[w] ?? w)
    ),
  ]
    .sort()
    .join(' ');

/** Keeps one scheme per topic: a checked one (`preferred` ids) if there is one, else the first. Order is kept. */
export const onePerTopic = <T extends { id: string; title?: { en?: string } }>(schemes: readonly T[], preferred: ReadonlySet<string>): T[] => {
  const best = new Map<string, T>();
  for (const scheme of schemes) {
    const topic = schemeTopic(scheme.title?.en) || scheme.id;
    const kept = best.get(topic);
    if (!kept || (preferred.has(scheme.id) && !preferred.has(kept.id))) best.set(topic, scheme);
  }
  const keep = new Set([...best.values()]);
  return schemes.filter((scheme) => keep.has(scheme));
};
