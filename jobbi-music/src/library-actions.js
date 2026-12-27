export const DELETE_CONFIRMATION='PERMANENT_DELETE_FROM_SHARED_LIBRARY';

export async function reviewDeletions(api,items){
  const unique=[...new Map(items.map(song=>[song.id,song])).values()];
  if(!unique.length||unique.length>20||unique.some(song=>typeof song.id!=='string'||!song.id))
    throw Error('Select 1–20 recordings per operation.');
  const reviews=[];
  for(const song of unique){
    const impact=await api('/api/songs/'+encodeURIComponent(song.id)+'/removal-impact?mode=delete');
    if(impact?.confirmation!==DELETE_CONFIRMATION||impact.song?.id!==song.id||
      typeof impact.ticket!=='string'||!impact.ticket.trim())
      throw Error('The server did not authorize permanent deletion. No files were changed.');
    reviews.push(impact);
  }
  return reviews;
}

export async function executeDeletions(post,reviews){
  const receipts=[];
  // Never retry or substitute the legacy quarantine endpoint.
  for(const review of reviews){
    try{
      if(review.confirmation!==DELETE_CONFIRMATION||!review.ticket||!review.song?.id)
        throw Error('Invalid permanent deletion review.');
      const receipt=await post('/api/songs/'+encodeURIComponent(review.song.id)+'/delete',{
        ticket:review.ticket,confirm:DELETE_CONFIRMATION
      });
      if(receipt?.deleted!==true||receipt.id!==review.song.id)
        throw Error('The NAS did not confirm deletion. Inspect the server before retrying.');
      receipts.push(receipt);
    }catch(error){return {receipts,error}}
  }
  return {receipts,error:null};
}

export function pruneQueue(queue,index,deleted){
  const removedCurrent=Boolean(queue[index]&&deleted.has(queue[index].id));
  const remaining=queue.filter(song=>!deleted.has(song.id));
  const before=queue.slice(0,Math.max(index,0)).filter(song=>!deleted.has(song.id)).length;
  return {queue:remaining,index:index<0||!remaining.length?-1:Math.min(before,remaining.length-1),removedCurrent};
}

export function shuffleSongs(songs){
  const result=[...songs];
  for(let i=result.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));
    [result[i],result[j]]=[result[j],result[i]];
  }
  return result;
}
