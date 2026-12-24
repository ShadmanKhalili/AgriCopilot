/** The topics the app knows, in plain Bangla. */
const TOPIC_BN: Record<string, string> = {
  'Digital Identity': 'কৃষক কার্ড',
  Finance: 'ঋণ ও টাকা',
  Helpline: 'ফোনে পরামর্শ',
  Inputs: 'সার ও বীজ',
  Irrigation: 'সেচ',
  Machinery: 'যন্ত্রপাতি',
  Market: 'বিক্রি ও বাজার',
  Relief: 'ত্রাণ ও মাফ',
};

/** Tags that mean one of the topics above. */
const SAME_TOPIC: Record<string, string> = {
  Seeds: 'Inputs',
  Selling: 'Market',
  'Paddy Support': 'Market',
  Tools: 'Machinery',
};

/**
 * The topics of a scheme that are worth a button. The search adds loose English
 * tags ("Support", "Resources", "Climate") that say nothing to a farmer: those
 * are left out, and tags that mean the same are one topic.
 */
export const topicsOf = (tags: readonly string[] | null | undefined): string[] => [
  ...new Set((tags ?? []).map((tag) => SAME_TOPIC[tag] ?? tag).filter((tag) => tag in TOPIC_BN)),
];

/** A topic's label: plain Bangla in Bangla, the tag itself otherwise. */
export const topicLabel = (tag: string, bn: boolean): string => (bn ? TOPIC_BN[tag] ?? tag : tag);
