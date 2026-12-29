const fold=value=>String(value||'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLocaleLowerCase();
export function matchesCollectionSong(song,query){
  const terms=fold(query).trim().split(/\s+/).filter(Boolean);
  const haystack=fold([song?.title||song?.name,song?.artist,song?.album].join(' '));
  return terms.every(term=>haystack.includes(term));
}
