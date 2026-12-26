const catalog = [
  { id: 'wokashi', label: 'をかし', image: '/reactions/wokashi.png' },
  { id: 'aware', label: 'あはれ', image: '/reactions/aware.png' },
  { id: 'medetashi', label: 'めでたし', image: '/reactions/medetashi.png' },
  { id: 'utsukushi', label: 'うつくし', image: '/reactions/utsukushi.png' },
  { id: 'emotion0', label: '驚き', image: '/reactions/emotion0.png' },
  { id: 'emotion1', label: '喜び', image: '/reactions/emotion1.png' },
] as const;
export type Reaction = typeof catalog[number];
export type ReactionId = Reaction['id'];
export type ReactionCounts = Readonly<Record<string, number>>;
export const REACTIONS = Object.freeze(catalog);

export function directReactions(counts: ReactionCounts | null | undefined) {
  const ranked = topReactions(counts);
  return [...ranked, ...REACTIONS.filter(item => !ranked.includes(item))].slice(0, 3);
}

export function topReactions(counts: ReactionCounts | null | undefined, catalog: readonly Reaction[] = REACTIONS, limit = 3): Reaction[] {
  if (!counts) return [];
  return catalog.filter(item => Number.isSafeInteger(counts?.[item.id]) && counts[item.id] > 0)
    .sort((a,b)=>counts[b.id]-counts[a.id] || (a.id < b.id ? -1 : 1)).slice(0, limit);
}
