/**
 * One card for each scheme. The AI search adds the same scheme again under a
 * slightly different name ("… Programme", "… Scheme 2026"), so titles are
 * compared by the words that say what the scheme is about. Two schemes about
 * the same thing stay two when their names say different kinds of help (a
 * subsidy, a service) or different banks.
 */
const GENERIC = new Set(
  ('a an and at at for from in of on the to with national agricultural agriculture agri krishi scheme schemes program programme project ' +
    'subsidy subsidies support assistance service special bangladesh bank government concessional based price prices').split(' ')
);

const SAME_WORD: Record<string, string> = {
  center: 'centre',
  rice: 'paddy',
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

const KINDS: Array<[string, RegExp]> = [
  ['subsidy', /\b(?:subsidy|subsidies|subsidised|subsidized)\b/],
  ['service', /\bservices?\b/],
  ['support', /\b(?:support|assistance)\b/],
];
const BANK = /\b([a-z]+(?:\s+(?:unnayan|development))?)\s+bank\b/;

/** What the name says about the kind of help and the bank; empty when it says nothing. */
const claimsOf = (titleEn: string | null | undefined): { kinds: string[]; bank: string | null } => {
  const title = String(titleEn ?? '').toLowerCase();
  return { kinds: KINDS.filter(([, re]) => re.test(title)).map(([kind]) => kind), bank: BANK.exec(title)?.[1] ?? null };
};
type Claims = ReturnType<typeof claimsOf>;
const canBeSame = (a: Claims, b: Claims): boolean =>
  (a.kinds.length === 0 || b.kinds.length === 0 || a.kinds.some((k) => b.kinds.includes(k))) && (!a.bank || !b.bank || a.bank === b.bank);

/** Keeps one scheme per topic: a checked one (`preferred` ids) if there is one, else the first. Order is kept. */
export const onePerTopic = <T extends { id: string; title?: { en?: string } }>(schemes: readonly T[], preferred: ReadonlySet<string>): T[] => {
  const groups: Array<{ topic: string; kept: T; claims: Claims }> = [];
  for (const scheme of schemes) {
    const topic = schemeTopic(scheme.title?.en) || scheme.id;
    const claims = claimsOf(scheme.title?.en);
    const group = groups.find((g) => g.topic === topic && canBeSame(g.claims, claims));
    if (!group) {
      groups.push({ topic, kept: scheme, claims });
      continue;
    }
    group.claims = { kinds: [...new Set([...group.claims.kinds, ...claims.kinds])], bank: group.claims.bank ?? claims.bank };
    if (preferred.has(scheme.id) && !preferred.has(group.kept.id)) group.kept = scheme;
  }
  const keep = new Set(groups.map((g) => g.kept));
  return schemes.filter((scheme) => keep.has(scheme));
};
