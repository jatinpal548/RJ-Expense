/** Stable system category IDs. Names live in translations; icons are MaterialCommunityIcons names. */
export const SYSTEM_CATEGORIES = [
  { id: 'food', icon: 'silverware-fork-knife' },
  { id: 'accommodation', icon: 'bed-outline' },
  { id: 'travel', icon: 'bus' },
  { id: 'fuel', icon: 'gas-station-outline' },
  { id: 'materials', icon: 'package-variant-closed' },
  { id: 'tools', icon: 'hammer-wrench' },
  { id: 'utilities', icon: 'lightning-bolt-outline' },
  { id: 'labour', icon: 'account-hard-hat-outline' },
  { id: 'other', icon: 'dots-horizontal-circle-outline' },
] as const;

export type SystemCategoryId = (typeof SYSTEM_CATEGORIES)[number]['id'];
export type CategoryId = string;

export const SYSTEM_CATEGORY_IDS: readonly string[] = SYSTEM_CATEGORIES.map((c) => c.id);

export function categoryIcon(id: string): string {
  return SYSTEM_CATEGORIES.find((c) => c.id === id)?.icon ?? 'tag-outline';
}

/**
 * Spoken/typed synonyms used by the deterministic voice parser.
 * Keys are matched after normalization (lowercase, nukta removed, chandrabindu -> anusvara).
 * Multi-word synonyms are allowed.
 */
export const CATEGORY_SYNONYMS: Record<SystemCategoryId, string[]> = {
  food: [
    'खाना', 'खाने', 'खाने-पीने', 'भोजन', 'नाश्ता', 'नाश्ते', 'चाय', 'टिफिन', 'लंच', 'डिनर', 'रोटी', 'थाली',
    'khana', 'khane', 'khaana', 'khaane', 'bhojan', 'nashta', 'nashte', 'chai', 'tiffin', 'food', 'lunch', 'dinner',
    'breakfast', 'meal', 'meals', 'tea', 'snacks', 'thali',
  ],
  accommodation: [
    'होटल', 'रहना', 'रहने', 'कमरा', 'कमरे', 'लॉज', 'धर्मशाला', 'रूम', 'ठहरने',
    'hotel', 'rehna', 'rehne', 'rahna', 'rahne', 'kamra', 'kamre', 'room', 'lodge', 'stay', 'accommodation', 'dharamshala',
  ],
  travel: [
    'आना-जाना', 'आने-जाने', 'आने जाने', 'आना जाना', 'किराया', 'किराए', 'किराये', 'बस', 'ट्रेन', 'ऑटो', 'टैक्सी', 'रिक्शा', 'टिकट', 'यात्रा', 'सफर', 'गाड़ी', 'गाडी',
    'travel', 'aana-jaana', 'aane jaane', 'aana jaana', 'kiraya', 'kiraye', 'bus', 'train', 'auto', 'taxi', 'cab', 'rickshaw',
    'ticket', 'yatra', 'safar', 'fare', 'gaadi', 'gadi',
  ],
  fuel: ['पेट्रोल', 'डीजल', 'डीज़ल', 'ईंधन', 'सीएनजी', 'petrol', 'diesel', 'fuel', 'cng'],
  materials: [
    'सामान', 'माल', 'तार', 'केबल', 'वायर', 'पाइप', 'स्विच', 'बल्ब', 'मटेरियल', 'मैटेरियल',
    'saman', 'samaan', 'maal', 'material', 'materials', 'wire', 'taar', 'cable', 'pipe', 'switch', 'bulb', 'mcb', 'conduit',
  ],
  tools: ['औजार', 'औज़ार', 'टूल', 'टूल्स', 'ड्रिल', 'पेचकस', 'प्लास', 'auzar', 'aujar', 'tool', 'tools', 'drill', 'plier', 'pliers', 'screwdriver'],
  utilities: ['बिजली', 'पानी', 'bijli', 'paani', 'pani', 'electricity', 'water', 'utility', 'utilities'],
  labour: [
    'मजदूरी', 'मज़दूरी', 'मजदूर', 'मज़दूर', 'कारीगर', 'दिहाड़ी', 'हेल्पर', 'लेबर',
    'mazdoori', 'majdoori', 'mazduri', 'majduri', 'mazdoor', 'majdoor', 'labour', 'labor', 'helper', 'karigar', 'dihadi',
  ],
  other: ['अन्य', 'दूसरा', 'other', 'misc', 'anya'],
};
