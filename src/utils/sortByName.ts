/** Sort places by the name the farmer will read: Bangla order in bn, English order in en. */
export function sortByName<T extends { name: string; bn_name: string }>(items: readonly T[], lang: 'bn' | 'en'): T[] {
  return [...items].sort((a, b) =>
    lang === 'bn' ? a.bn_name.localeCompare(b.bn_name, 'bn') : a.name.localeCompare(b.name)
  );
}
