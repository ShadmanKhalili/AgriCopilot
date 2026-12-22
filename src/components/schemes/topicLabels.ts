const TOPIC_BN: Record<string, string> = {
  Assistance: 'সহায়তা',
  'Digital Identity': 'ডিজিটাল পরিচয়',
  Finance: 'ঋণ ও অর্থ',
  Helpline: 'হেল্পলাইন',
  Inputs: 'সার ও বীজ',
  Irrigation: 'সেচ',
  Machinery: 'যন্ত্রপাতি',
  Market: 'বাজার',
  'Paddy Support': 'ধান সহায়তা',
  Relief: 'ত্রাণ',
  Resources: 'সম্পদ',
  Seeds: 'বীজ',
  Selling: 'বিক্রি',
  Support: 'সহায়তা',
  Tools: 'যন্ত্র',
};

/** A scheme topic's label: plain Bangla in Bangla, the tag itself otherwise. */
export const topicLabel = (tag: string, bn: boolean): string => (bn ? TOPIC_BN[tag] ?? tag : tag);
