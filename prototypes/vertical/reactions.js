const catalog = [
  { id: 'wokashi', label: 'をかし', image: '/reactions/wokashi.png' },
  { id: 'aware', label: 'あはれ', image: '/reactions/aware.png' },
  { id: 'medetashi', label: 'めでたし', image: '/reactions/medetashi.png' },
  { id: 'utsukushi', label: 'うつくし', image: '/reactions/utsukushi.png' },
];
export const REACTIONS = Object.freeze(catalog);

export function directReactions(counts) {
  const ranked = topReactions(counts);
  return [...ranked, ...REACTIONS.filter(item => !ranked.includes(item))].slice(0, 3);
}

export function topReactions(counts, catalog = REACTIONS, limit = 3) {
  return catalog.filter(item => Number.isSafeInteger(counts?.[item.id]) && counts[item.id] > 0)
    .sort((a,b)=>counts[b.id]-counts[a.id] || (a.id < b.id ? -1 : 1)).slice(0, limit);
}
