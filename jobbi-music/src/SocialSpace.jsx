import {matchesCollectionSong} from './collection-search.js';
import {useLanguage} from './i18n.jsx';
import React,{useCallback,useEffect,useState} from 'react';
import {Users,UserPlus,UserCheck,UserX,Search,Globe2,LockKeyhole,HeartHandshake,
  Plus,Music2,Play,Trash2,RefreshCw,Camera,Upload,Check,ArrowLeft,ShieldCheck,
  ListMusic,Settings2,X,Image as ImageIcon,Share2,Sparkles,Heart,UserRound,ChevronRight} from 'lucide-react';
import './social.css';
import {shuffleSongs} from './library-actions.js';
import {prepareImageUpload} from './image-upload.js';

const root='/api/social';
const apiPath=(suffix)=>root+suffix;
function SocialAvatar({person,size=42,version=0}){
  const {trUi}=useLanguage();
  const name=person?.username||'';
  const [failed,setFailed]=useState(false);
  useEffect(()=>setFailed(false),[name,version]);
  return <span className="social-avatar" style={{width:size,height:size,fontSize:Math.max(14,size/3)}} aria-label={name+' profile picture'}>
    {person?.has_avatar&&!failed?<img src={apiPath('/profiles/'+encodeURIComponent(name)+'/avatar?v='+version)} alt="" onError={()=>setFailed(true)}/>:
      (person?.display_name||name||'?').slice(0,1).toUpperCase()}
  </span>;
}
function PlaylistTile({entry,onOpen}){
  const {trUi}=useLanguage();
  return <button className="social-playlist-tile" onClick={()=>onOpen(entry.id)}>
    <span className="social-playlist-icon"><ListMusic size={26}/></span>
    <strong>{entry.title}</strong>
    <small>by @{entry.owner}</small>
    <span className="social-playlist-meta">{entry.visibility==='public'?<Globe2 size={13}/>:<LockKeyhole size={13}/>}
      {entry.kind==='blend'?'Blend · ':''}{entry.song_count||0} {trUi("tracks")}</span>
  </button>;
}
const initialPlaylist={title:'',description:'',visibility:'private'};
function CardTitle({icon:Icon,title,subtitle,action}){
  const {trUi}=useLanguage();
  return <div className="social-card-title"><span className="social-title-icon"><Icon size={19}/></span>
    <div><h2>{title}</h2>{subtitle&&<p>{subtitle}</p>}</div>{action&&<span className="social-card-action">{action}</span>}</div>;
}
export default function SocialSpace({nativeAndroid=false,api,user,currentTrack,deletedSongIds=new Set(),playTracks,onSave,onDeleteRecording,nativePlaylists=[],initialPlaylistId,onProfileUpdate=()=>{},onDiscoverMusic=()=>{}}){
  const {trUi}=useLanguage();
  const [overview,setOverview]=useState(null),[tab,setTab]=useState('discover');
  const [profileName,setProfileName]=useState(''),[profile,setProfile]=useState(null),[profileDraft,setProfileDraft]=useState(null);
  const [currentId,setCurrentId]=useState(null),[playlist,setPlaylist]=useState(null);
  const [trackSearch,setTrackSearch]=useState('');
  useEffect(()=>setTrackSearch(''),[currentId]);
  const [query,setQuery]=useState(''),[people,setPeople]=useState([]),[searching,setSearching]=useState(false);
  const [libraryQ,setLibraryQ]=useState(''),[librarySongs,setLibrarySongs]=useState([]);
  const [createForm,setCreateForm]=useState(initialPlaylist),[importId,setImportId]=useState('');
  const [createInviteName,setCreateInviteName]=useState(''),[createInviteEdit,setCreateInviteEdit]=useState(true),[createInvites,setCreateInvites]=useState([]);
  const [visibility,setVisibility]=useState('private'),[shareName,setShareName]=useState(''),[shareEdit,setShareEdit]=useState(true);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[avatarVersion,setAvatarVersion]=useState(0);
  const [blendFriends,setBlendFriends]=useState([]);
  const post=(url,body)=>api(apiPath(url),{method:'POST',body:JSON.stringify(body)});
  const patch=(url,body)=>api(apiPath(url),{method:'PATCH',body:JSON.stringify(body)});
  const remove=url=>api(apiPath(url),{method:'DELETE'});
  const handle=async work=>{
    setBusy(true);setError('');setNotice('');
    try{await work()}catch(e){setError(e.message||'Request failed')}finally{setBusy(false)}
  };
  const refresh=useCallback(async()=>{
    const result=await api(apiPath('/home'));
    setOverview(result);
    return result;
  },[api]);
  useEffect(()=>{refresh().catch(e=>setError(e.message))},[refresh]);
  const openProfile=async name=>{
    setTab('profile');setProfileName(name);setProfile(null);setCurrentId(null);
    try{
      const result=await api(apiPath('/profiles/'+encodeURIComponent(name)));
      setProfile(result);
      if(name.toLowerCase()===user.username.toLowerCase())setProfileDraft({displayName:result.profile.display_name,bio:result.profile.bio,discoverable:result.profile.discoverable});
    }catch(e){setError(e.message)}
  };
  const loadPlaylist=async id=>{
    setTab('playlist');setCurrentId(id);setPlaylist(null);setProfile(null);
    try{
      const result=await api(apiPath('/playlists/'+encodeURIComponent(id)));
      setPlaylist(result);setVisibility(result.playlist.visibility);
    }catch(e){setError(e.message)}
  };
  useEffect(()=>{if(initialPlaylistId)loadPlaylist(initialPlaylistId)},[initialPlaylistId]);
  const copyPlaylistLink=async()=>{
    if(!playlist)return;
    const url=new URL(window.location.href);
    url.searchParams.set('community',playlist.playlist.id);
    try{
      if(!navigator.clipboard?.writeText)throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(url.toString());
      setNotice('Playlist link copied. Private playlists still require an invitation.');
    }catch{window.prompt(trUi("Copy your playlist link:"),url.toString())}
  };
  const act=fn=>handle(async()=>{await fn();await refresh()});
  const searchPeople=()=>handle(async()=>{
    if(query.trim().length<2){setPeople([]);return}
    setSearching(true);
    try{const r=await api(apiPath('/people?q='+encodeURIComponent(query.trim())));setPeople(r.users||[])}
    finally{setSearching(false)}
  });
  const sendRequest=name=>act(async()=>{await post('/friends/request',{username:name});setNotice('Friend request sent')});
  const answer=(name,accept)=>act(async()=>{await post('/friends/'+encodeURIComponent(name)+'/respond',{accept});setNotice(accept?'Friend added':'Request declined')});
  const unfriend=name=>{if(!window.confirm(trUi("Remove this friend and revoke your shared playlist access?")))return;
    act(async()=>{await remove('/friends/'+encodeURIComponent(name));setNotice('Friend removed')})};
  const addCreationInvite=()=>{
    const name=createInviteName.trim().toLowerCase();
    if(!/^[\p{L}\p{M}\p{N}_.@-]{1,80}$/u.test(name)||name===user.username.toLowerCase()){
      setError('Enter a valid username other than your own.');return;
    }
    if(createInvites.some(x=>x.username===name)||createInvites.length>=12){
      setError('Choose up to 12 different collaborators.');return;
    }
    setCreateInvites(old=>[...old,{username:name,canEdit:createInviteEdit}]);
    setCreateInviteName('');setError('');
  };
  const createPlaylist=()=>act(async()=>{
    const extra=createInviteName.trim().toLowerCase();
    const invitees=[...createInvites];
    if(extra&&!invitees.some(x=>x.username===extra)){
      if(!/^[\p{L}\p{M}\p{N}_.@-]{1,80}$/u.test(extra)||extra===user.username.toLowerCase()||invitees.length>=12)
        throw Error('Enter a valid collaborator username');
      invitees.push({username:extra,canEdit:createInviteEdit});
    }
    const r=await post('/playlists',{...createForm,invitees});
    setCreateForm(initialPlaylist);setCreateInviteName('');setCreateInvites([]);
    await loadPlaylist(r.playlist.id);
    setNotice(invitees.length?`Playlist created · ${invitees.length} invitation(s) sent. Collaborators can accept in Friends.`:'Social playlist created');
  });
  const importPlaylist=()=>act(async()=>{
    if(!importId)return;
    const r=await post('/playlists/import',{navidromePlaylistId:importId,visibility:'private'});
    setImportId('');await loadPlaylist(r.id);
    setNotice('Imported a separate social copy. Your original Navidrome playlist was not changed.');
  });
  const savePlaylist=()=>act(async()=>{
    const p=playlist?.playlist;if(!p)return;
    await patch('/playlists/'+p.id,{visibility,title:p.title,description:p.description});
    await loadPlaylist(p.id);setNotice('Playlist settings saved');
  });
  const deletePlaylist=()=>{if(!playlist||!window.confirm(trUi("Delete this shared playlist? Your original songs are not deleted.")))return;
    act(async()=>{await remove('/playlists/'+playlist.playlist.id);setPlaylist(null);setCurrentId(null);setTab('playlists')})};
  const share=()=>act(async()=>{
    if(!shareName.trim()||!playlist)return;
    await post('/playlists/'+playlist.playlist.id+'/invitations',{username:shareName.trim(),canEdit:shareEdit});
    setShareName('');await loadPlaylist(playlist.playlist.id);
    setNotice('Invitation sent. They can accept it in Friends → Playlist invitations.');
  });
  const respondInvite=(id,accept)=>act(async()=>{
    const result=await post('/invitations/'+encodeURIComponent(id)+'/respond',{accept});
    setNotice(accept?'Invitation accepted — you can now collaborate.':'Invitation declined.');
    if(accept)await loadPlaylist(result.playlistId);
  });
  const cancelInvite=username=>act(async()=>{
    await remove('/playlists/'+playlist.playlist.id+'/invitations/'+encodeURIComponent(username));
    await loadPlaylist(playlist.playlist.id);
    setNotice('Invitation canceled');
  });
  const revoke=username=>act(async()=>{
    await remove('/playlists/'+playlist.playlist.id+'/members/'+encodeURIComponent(username));
    await loadPlaylist(playlist.playlist.id);setNotice('Access revoked');
  });
  const updateCollaborator=(username,canEdit)=>act(async()=>{
    await patch('/playlists/'+playlist.playlist.id+'/members/'+encodeURIComponent(username),{canEdit});
    await loadPlaylist(playlist.playlist.id);
    setNotice(canEdit?'Collaborator can now edit the playlist.':'Collaborator changed to listen-only access.');
  });
  const findTracks=()=>handle(async()=>{
    if(libraryQ.trim().length<2){setLibrarySongs([]);return}
    const data=await api('/api/search?q='+encodeURIComponent(libraryQ.trim()));
    setLibrarySongs((data.song||[]).slice(0,30));
  });
  const addTrack=song=>act(async()=>{
    await post('/playlists/'+playlist.playlist.id+'/tracks',{trackId:song.id});
    await loadPlaylist(playlist.playlist.id);setNotice('Added to playlist');
  });
  const deleteTrack=id=>act(async()=>{
    await remove('/playlists/'+playlist.playlist.id+'/tracks/'+id);
    await loadPlaylist(playlist.playlist.id);
  });
  const saveProfile=()=>act(async()=>{
    const r=await patch('/me',profileDraft);
    await openProfile(user.username);onProfileUpdate();setNotice('Profile updated');
  });
  const uploadAvatar=e=>{
    const f=e.target.files?.[0];if(!f)return;
    act(async()=>{
      const picture=await prepareImageUpload(f);
      await api(apiPath('/me/avatar'),{method:'POST',body:picture,headers:{'Content-Type':picture.type}});
      setAvatarVersion(Date.now());await refresh();await openProfile(user.username);onProfileUpdate();setNotice('Profile picture saved');
    });
  };
  const removeAvatar=()=>act(async()=>{await remove('/me/avatar');setAvatarVersion(Date.now());await refresh();await openProfile(user.username);onProfileUpdate()});
  const contribute=()=>act(async()=>{const r=await post('/blend/picks',{});setNotice('Shared '+r.contributed+' favorite tracks for your opt-in blends')});
  const optOut=()=>{if(!window.confirm(trUi("Stop sharing favorites for blends? Existing blends you participate in will be deleted.")))return;
    act(async()=>{await remove('/blend/picks');setNotice('Blend sharing disabled')})};
  const makeBlend=()=>act(async()=>{
    const r=await post('/blends',{usernames:blendFriends});
    setBlendFriends([]);
    await loadPlaylist(r.id);setNotice('Created private blend with '+r.count+' tracks');
  });
  const refreshBlend=()=>act(async()=>{
    const r=await post('/blends/'+playlist.playlist.id+'/refresh',{});
    await loadPlaylist(playlist.playlist.id);setNotice('Blend refreshed with '+r.count+' tracks');
  });
  const mine=overview?.me;
  const friends=overview?.friends||[];
  const own=(overview?.playlists||[]).filter(p=>p.owner===user.username.toLowerCase());
  const shared=(overview?.playlists||[]).filter(p=>p.owner!==user.username.toLowerCase());
  const tracks=(playlist?.tracks||[]).filter(t=>!deletedSongIds.has(t.track_id));
  const visibleTracks=tracks.filter(track=>matchesCollectionSong(track,trackSearch));
  const eligibleFriends=friends.filter(p=>p.blend_opt_in);
  const owner=playlist?.playlist?.owner===user.username.toLowerCase();
  const canEdit=Boolean(owner||playlist?.playlist?.can_edit);
  const avatar=(p,size=42)=><SocialAvatar person={p} size={size} version={avatarVersion}/>;
  return <section className="social-page">
    <div className="social-intro"><div><div className="eyebrow"><HeartHandshake size={15}/> {trUi("CONNECT THROUGH MUSIC")}</div>
      <h1>{trUi("Music is better")} <em>{trUi("together.")}</em></h1>
      <p>{trUi(nativeAndroid?"Find friends, build shared playlists and mix your favorites. Your private library stays yours.":"Find friends, build shared playlists and mix your favorites.")}</p></div>
      {nativeAndroid&&mine&&<button className="social-me" onClick={()=>openProfile(user.username)}>{avatar(mine,46)}<span><strong>{mine.display_name}</strong><small>{trUi("My profile")}</small></span><ChevronRight size={17}/></button>}
    </div>
    <div className="social-tabs" role="navigation" aria-label={trUi("Community pages")}>
      {[['discover','Discover',Globe2],['friends','Friends',Users],['playlists','Playlists',ListMusic],['blends','Blends',Sparkles],['profile','My profile',UserRound]].map(([id,label,Icon])=>
        <button key={id} className={tab===id||tab==='playlist'&&id==='playlists'?'active':''}
          onClick={()=>id==='profile'?openProfile(user.username):(setTab(id),setCurrentId(null))}><Icon size={16}/>{label}{id==='friends'&&(overview?.incoming?.length||0)+(overview?.playlistInvitations?.length||0)>0&&<span className="social-count">{(overview?.incoming?.length||0)+(overview?.playlistInvitations?.length||0)}</span>}</button>)}
    </div>
    {error&&<div className="social-alert" role="alert"><X size={17}/>{trUi(error)}<button onClick={()=>setError('')} aria-label={trUi("Dismiss")}><X size={15}/></button></div>}
    {notice&&<div className="social-good" role="status"><Check size={17}/>{trUi(notice)}</div>}
    {!overview&&<div className="social-loading"><RefreshCw size={20}/> {trUi("Loading community…")}</div>}

    {tab==='discover'&&overview&&<div className="social-columns">
      <div className="social-card social-music-discovery"><CardTitle icon={Search} title={trUi("Find new music")} subtitle={trUi("Search beyond your library using Soulseek")}/>
        <p>{trUi("Find music beyond your library. Signed-in listeners can directly import permitted audio with fair-use limits.")}</p>
        <button className="social-primary" onClick={onDiscoverMusic}><Search size={16}/> {trUi("Open music discovery")}</button>
      </div>
      <div className="social-section">
        <CardTitle icon={Globe2} title={trUi("Public playlists")} subtitle={trUi("Shared with everyone signed into Jobbi Music")}/>
        <div className="social-playlist-grid">{overview.discover?.length?overview.discover.map(p=><PlaylistTile key={p.id} entry={p} onOpen={loadPlaylist}/>):<div className="social-empty">{trUi("No public playlists yet. Be the first to share one.")}</div>}</div>
      </div>
      <div className="social-card">
        <CardTitle icon={Search} title={trUi("Find people")} subtitle={trUi("Search registered Jobbi Music profiles")}/>
        <form className="social-inline" onSubmit={e=>{e.preventDefault();searchPeople()}}>
          <input aria-label={trUi("Find users")} placeholder={trUi("Search usernames…")} value={query} onChange={e=>setQuery(e.target.value)} maxLength={60}/>
          <button className="social-primary" type="submit" disabled={busy||searching}><Search size={16}/> {trUi("Search")}</button>
        </form>
        {people.map(p=><div className="social-person" key={p.username}>
          {avatar(p)}<div><strong>{p.display_name}</strong><small>@{p.username}</small></div>
          <button className="social-outline" onClick={()=>openProfile(p.username)}>{trUi("View")}</button>
          <button className="social-icon" aria-label={'Add '+p.username+' as friend'} onClick={()=>sendRequest(p.username)} disabled={busy}><UserPlus size={19}/></button>
        </div>)}
        <div className="social-note"><LockKeyhole size={17}/> {trUi("Public means visible to signed-in users only. Your private playlists and listening history are never published automatically.")}</div>
      </div>
    </div>}
    {tab==='friends'&&overview&&<div className="social-columns">
      <div className="social-card">
        <CardTitle icon={Users} title={'My friends · '+friends.length} subtitle={trUi("Share playlists and create blends together")}/>
        {friends.length===0&&<div className="social-empty">{trUi("No friends yet. Find someone on the Discover tab.")}</div>}
        {friends.map(p=><div className="social-person" key={p.username}>{avatar(p)}
          <div><strong>{p.display_name}</strong><small>@{p.username} {p.blend_opt_in?'· Blend ready':''}</small></div>
          <button className="social-outline" onClick={()=>openProfile(p.username)}>{trUi("Profile")}</button>
          <button className="social-icon" title={trUi("Remove friend")} onClick={()=>unfriend(p.username)} disabled={busy}><UserX size={18}/></button>
        </div>)}
      </div>
      <div className="social-card">
        <CardTitle icon={UserPlus} title={trUi("Playlist invitations")} subtitle={trUi("Accept a collaboration invitation to start adding songs")}/>
        {overview.playlistInvitations?.length?overview.playlistInvitations.map(invite=><div className="social-invitation" key={invite.id}>
          <div><strong>{invite.title}</strong><small>{trUi("Invited by")} @{invite.sender} · {trUi(invite.can_edit?"Can add and remove tracks":"Listen-only access")}</small></div>
          <div className="social-invite-actions"><button className="social-outline" disabled={busy} onClick={()=>respondInvite(invite.id,false)}><X size={15}/> {trUi("Decline")}</button><button className="social-primary" disabled={busy} onClick={()=>respondInvite(invite.id,true)}><Check size={15}/> {trUi("Accept")}</button></div>
        </div>):<p className="social-empty">{trUi("No playlist invitations yet.")}</p>}
      </div>
      <div className="social-card">
        <CardTitle icon={UserPlus} title={trUi("Friend requests")} subtitle={trUi("Only accepted requests grant friendship")}/>
        {overview.incoming?.length>0?overview.incoming.map(p=><div className="social-person" key={p.username}>{avatar(p)}<div><strong>{p.display_name}</strong><small>@{p.username} {trUi("wants to connect")}</small></div>
          <button className="social-outline" onClick={()=>answer(p.username,false)} disabled={busy}>{trUi("Decline")}</button>
          <button className="social-primary" onClick={()=>answer(p.username,true)} disabled={busy}><Check size={15}/> {trUi("Accept")}</button>
        </div>):<p className="social-empty">{trUi("No new requests.")}</p>}
        {!!overview.outgoing?.length&&<><h3 className="social-subtitle">{trUi("Sent requests")}</h3>{overview.outgoing.map(p=><p className="social-secondary" key={p.username}>@{p.username} · Pending</p>)}</>}
      </div>
    </div>}
    {tab==='playlists'&&overview&&<div>
      {!!overview.playlistInvitations?.length&&<section className="social-card social-playlist-inbox"><CardTitle icon={UserPlus} title={trUi("You're invited to collaborate")} subtitle={trUi("Accept to start creating playlists together")}/>
        {overview.playlistInvitations.map(invite=><div className="social-invitation" key={invite.id}>
          <div><strong>{invite.title}</strong><small>{trUi("From")} @{invite.sender} · {trUi(invite.can_edit?"Can add/remove songs":"Listen only")}</small></div>
          <div className="social-invite-actions"><button className="social-outline" disabled={busy} onClick={()=>respondInvite(invite.id,false)}><X size={15}/> {trUi("Decline")}</button><button className="social-primary" disabled={busy} onClick={()=>respondInvite(invite.id,true)}><Check size={15}/> {trUi("Accept")}</button></div>
        </div>)}
      </section>}
      <div className="social-columns">
        <div className="social-card"><CardTitle icon={Plus} title={trUi("Create shared playlist")} subtitle={trUi("Invite people while creating — they choose whether to join")}/>
          <form className="social-form" onSubmit={e=>{e.preventDefault();createPlaylist()}}>
            <label>{trUi("Playlist name")}<input required maxLength={100} value={createForm.title} onChange={e=>setCreateForm(p=>({...p,title:e.target.value}))} placeholder={trUi("Our favorite songs")}/></label>
            <label>{trUi("Description")}<textarea rows={2} maxLength={300} value={createForm.description} onChange={e=>setCreateForm(p=>({...p,description:e.target.value}))} placeholder={trUi("A little something about this mix")}/></label>
            <label>{trUi("Visibility")}<select value={createForm.visibility} onChange={e=>setCreateForm(p=>({...p,visibility:e.target.value}))}><option value="private">{trUi("Private — only me and accepted collaborators")}</option><option value="public">{trUi("Public — all signed-in users")}</option></select></label>
            <div className="social-collaborator-compose">
              <label>{trUi("Invite a collaborator (optional)")}<input list="jobbi-friend-suggestions" aria-label={trUi("Invite collaborator username")} value={createInviteName} onChange={e=>setCreateInviteName(e.target.value)} placeholder={trUi("Their Jobbi Music username")} maxLength={80}/>
              </label>
              <datalist id="jobbi-friend-suggestions">{friends.map(f=><option key={f.username} value={f.username}>{f.display_name}</option>)}</datalist>
              <label className="social-checkbox"><input type="checkbox" checked={createInviteEdit} onChange={e=>setCreateInviteEdit(e.target.checked)}/> {trUi("Allow this person to add and remove tracks")}</label>
              <button className="social-outline" type="button" onClick={addCreationInvite} disabled={busy||!createInviteName.trim()}><UserPlus size={16}/> {trUi("Add to invitation list")}</button>
              {createInvites.length>0&&<div className="social-pending-invites" aria-label={trUi("People to invite")}>{createInvites.map(entry=><span className="social-invite-chip" key={entry.username}>@{entry.username} · {trUi(entry.canEdit?"Can edit":"Listen only")}<button type="button" aria-label={'Remove invitation for '+entry.username} onClick={()=>setCreateInvites(all=>all.filter(i=>i.username!==entry.username))}><X size={15}/></button></span>)}</div>}
              <p className="social-secondary">{trUi("You can invite multiple people. Invitations are private and require each person to accept before they join.")}</p>
            </div>
            <button className="social-primary" disabled={busy} type="submit"><Plus size={17}/> {trUi("Create playlist")}{createInvites.length?trUi(' & send invitations'):''}</button>
          </form>
        </div>
        <div className="social-card"><CardTitle icon={Upload} title={trUi("Share a Navidrome playlist")} subtitle={trUi("Copy one of your personal playlists into the social collection")}/>
          <form className="social-form" onSubmit={e=>{e.preventDefault();importPlaylist()}}>
            <label>{trUi("My personal playlist")}<select value={importId} onChange={e=>setImportId(e.target.value)}><option value="">{trUi("Choose a playlist")}</option>
              {nativePlaylists.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <p className="social-secondary">{trUi("Imported playlists start private. Changes to the shared copy won't modify your original Navidrome playlist.")}</p>
            <button className="social-outline" disabled={busy||!importId} type="submit"><Share2 size={16}/> {trUi("Import private copy")}</button>
          </form>
        </div>
      </div>
      <div className="social-section"><CardTitle icon={ListMusic} title={'Created by you · '+own.length}/>
        <div className="social-playlist-grid">{own.length?own.map(p=><PlaylistTile key={p.id} entry={p} onOpen={loadPlaylist}/>):<div className="social-empty">{trUi("Create a playlist to start sharing music.")}</div>}</div>
      </div>
      <div className="social-section"><CardTitle icon={HeartHandshake} title={'Shared with you · '+shared.length}/>
        <div className="social-playlist-grid">{shared.length?shared.map(p=><PlaylistTile key={p.id} entry={p} onOpen={loadPlaylist}/>):<div className="social-empty">{trUi("Playlists shared by friends will appear here.")}</div>}</div>
      </div>
    </div>}
    {tab==='blends'&&overview&&<div className="social-columns">
      <div className="social-card"><CardTitle icon={Sparkles} title={trUi("Your blend preferences")} subtitle={trUi("Blend only the favorites you explicitly choose to share")}/>
        <p className="social-secondary">{trUi("A blend alternates favorites from two accepted friends. You control whether your favorites are available for blending.")}</p>
        <div className="social-permission">{mine.blend_opt_in?<><Check size={19}/> {trUi("Favorite sharing is enabled")}</>:<><LockKeyhole size={19}/> {trUi("Favorite sharing is off")}</>}</div>
        <button className="social-primary" disabled={busy} onClick={contribute}><RefreshCw size={16}/> {trUi(mine.blend_opt_in?"Refresh my favorite picks":"Share my favorites for blends")}</button>
        {mine.blend_opt_in&&<button className="social-outline" disabled={busy} onClick={optOut}>{trUi("Opt out and remove my blends")}</button>}
      </div>
      <div className="social-card"><CardTitle icon={Heart} title={trUi("Create a Blend")} subtitle={trUi("Choose up to 9 friends who opted in")}/>
        <form className="social-form" onSubmit={e=>{e.preventDefault();makeBlend()}}>
          <fieldset className="blend-friend-picker"><legend>{trUi("Blend with")} · {blendFriends.length}/9</legend>
            {eligibleFriends.map(p=><label key={p.username} className="blend-friend-option">
              <input type="checkbox" checked={blendFriends.includes(p.username)} disabled={busy||(!blendFriends.includes(p.username)&&blendFriends.length>=9)} onChange={event=>setBlendFriends(old=>event.target.checked?[...old,p.username].slice(0,9):old.filter(name=>name!==p.username))}/>
              {avatar(p,32)}<span>{p.display_name} <small>@{p.username}</small></span>
            </label>)}
            {!eligibleFriends.length&&<p className="social-secondary">{trUi("No friends have opted in yet.")}</p>}
          </fieldset>
          <button className="social-primary" disabled={busy||!blendFriends.length||!mine.blend_opt_in||blendFriends.some(name=>!eligibleFriends.some(p=>p.username===name))} type="submit"><Sparkles size={17}/> {trUi("Make blend")}</button>
        </form>
        <p className="social-secondary">{trUi("Blends are private, aim for 40 unique songs, and refresh weekly. Everyone must opt in and be friends with each other.")}</p>
        <div className="social-playlist-grid">{overview.playlists?.filter(p=>p.kind==='blend').map(p=><PlaylistTile key={p.id} entry={p} onOpen={loadPlaylist}/>)}</div>
      </div>
    </div>}
    {tab==='profile'&&<div className="social-columns">
      <div className="social-card">
        <CardTitle icon={UserRound} title={profile?.profile?.display_name||trUi('User profile')} subtitle={'@'+(profileName||user.username)}/>
        {profile&&<><div className="social-profilehero">{avatar(profile.profile,92)}
          <div><strong>{profile.profile.display_name}</strong><small>@{profile.profile.username}</small><p>{profile.profile.bio||'Music says it all.'}</p></div></div>
          <div className="social-stat-grid"><div><b>{profile.stats.playlists_created}</b><span>{trUi("Visible playlists created")}</span></div><div><b>{profile.stats.songs_added}</b><span>{trUi("Songs added to visible playlists")}</span></div></div>
          {profile.profile.username!==user.username.toLowerCase()&&!profile.isFriend&&<button className="social-primary" onClick={()=>sendRequest(profile.profile.username)} disabled={busy}><UserPlus size={16}/> {trUi("Send friend request")}</button>}
          {profile.profile.username===user.username.toLowerCase()&&<><div className="social-divider"/>
            <label className="social-avatar-upload"><Camera size={16}/> {trUi("Change profile picture")}<input type="file" accept="image/*,.heic,.heif" onChange={uploadAvatar} disabled={busy}/></label>
            {profile.profile.has_avatar&&<button className="social-outline" onClick={removeAvatar} disabled={busy}>{trUi("Remove picture")}</button>}
            <div className="social-form"><label>{trUi("Display name")}<input maxLength={80} value={profileDraft?.displayName||''} onChange={e=>setProfileDraft(p=>({...p,displayName:e.target.value}))}/></label>
              <label>{trUi("About you")}<textarea rows={3} maxLength={300} value={profileDraft?.bio||''} onChange={e=>setProfileDraft(p=>({...p,bio:e.target.value}))}/></label>
              <label className="social-checkbox"><input type="checkbox" checked={profileDraft?.discoverable??true} onChange={e=>setProfileDraft(p=>({...p,discoverable:e.target.checked}))}/> {trUi("Allow other users to find my profile")}</label>
              <button className="social-primary" onClick={saveProfile} disabled={busy||!profileDraft?.displayName?.trim()}><Check size={16}/> {trUi("Save profile")}</button>
            </div>
          </>}
        </>}
      </div>
      <div className="social-section">
        <CardTitle icon={ListMusic} title={trUi("Playlists")} subtitle={trUi("Only playlists you're allowed to view appear here")}/>
        <div className="social-playlist-grid">{profile?.playlists?.length?profile.playlists.map(p=><PlaylistTile key={p.id} entry={p} onOpen={loadPlaylist}/>):<div className="social-empty">{trUi("No playlists to display.")}</div>}</div>
      </div>
    </div>}
    {tab==='playlist'&&<div className="social-playlist-details">
      <button className="social-back" onClick={()=>{setTab('playlists');setCurrentId(null)}}><ArrowLeft size={17}/> {trUi("All social playlists")}</button>
      {!playlist&&<div className="social-loading">{trUi("Loading playlist…")}</div>}
      {playlist&&<><div className="social-detailhero"><span className="social-playlist-icon"><ListMusic size={39}/></span>
        <div><div className="eyebrow">{trUi(playlist.playlist.kind==='blend'?'PRIVATE BLEND':playlist.playlist.visibility==='public'?'PUBLIC PLAYLIST':'PRIVATE PLAYLIST')}</div>
          <h2>{playlist.playlist.title}</h2><p>{playlist.playlist.description||trUi('Music to share.')}</p><small>{trUi("Created by")} @{playlist.playlist.owner} · {tracks.length}{playlist.playlist.kind==='blend'?' / 40':''} {trUi("tracks")}</small></div>
        <div className="social-play-actions"><button className="social-primary" disabled={!tracks.length} onClick={()=>playTracks(tracks.map(t=>({...t,id:t.track_id})),0)}><Play size={18} fill="currentColor"/> {trUi("Play all")}</button><button className="social-outline" disabled={!tracks.length} onClick={()=>playTracks(shuffleSongs(tracks.map(t=>({...t,id:t.track_id}))))}>{trUi("Shuffle")}</button></div></div>
        <div className="social-link-actions"><button className="social-outline" onClick={copyPlaylistLink}><Share2 size={16}/> {trUi("Copy playlist link")}</button>{playlist.playlist.kind==='blend'&&<button className="social-outline" onClick={refreshBlend} disabled={busy}><RefreshCw size={16}/> {trUi("Refresh blend from current shared favorites")}</button>}</div>
        <div className="social-columns">
          <div className="social-card social-song-panel"><CardTitle icon={Music2} title={trUi("Tracks")} subtitle={trUi("Contributors are credited on each addition")}/>
            <label className="collection-song-search"><Search size={18}/><input aria-label={trUi("Search this playlist")} placeholder={trUi("Search this playlist")} value={trackSearch} onChange={e=>setTrackSearch(e.target.value)}/></label>
            {visibleTracks.map((t,index)=><div className={'social-track'+(currentTrack?.id===t.track_id?' is-playing':'')} aria-current={currentTrack?.id===t.track_id?'true':undefined} key={t.id}>
              <button className="social-track-play" aria-label={'Play '+t.title} onClick={()=>playTracks(visibleTracks.map(s=>({...s,id:s.track_id})),index)}><Play size={16}/></button>
              <div><strong>{t.title}</strong><small className="social-track-contributor">{t.artist||'Unknown artist'} · {t.added_by&&<>{avatar([mine,...friends].find(p=>p?.username===t.added_by)||{username:t.added_by,has_avatar:true},22)} @{t.added_by}</>}</small></div>
              {onSave&&<button className="social-icon" title={trUi("Save on Android for offline playback")} aria-label={'Download '+t.title} onClick={()=>onSave({...t,id:t.track_id})}><Upload size={16}/></button>}{onDeleteRecording&&<button type="button" className="social-icon" title={trUi('Delete recording permanently from shared NAS')} aria-label={trUi('Delete recording')+': '+t.title} onClick={()=>onDeleteRecording({...t,id:t.track_id})}><Trash2 size={15}/></button>}{canEdit&&playlist.playlist.kind!=='blend'&&<button className="social-icon" disabled={busy} aria-label={'Remove '+t.title} onClick={()=>deleteTrack(t.id)}><Trash2 size={16}/></button>}
            </div>)}
            {visibleTracks.length===0&&<p className="social-empty">{trUi(trackSearch.trim()?"No songs match this search.":"No songs yet.")}</p>}
            {canEdit&&playlist.playlist.kind!=='blend'&&<div className="social-addsong"><form className="social-inline" onSubmit={e=>{e.preventDefault();findTracks()}}>
              <input aria-label={trUi("Find songs to add")} placeholder={trUi("Search your library to add…")} value={libraryQ} onChange={e=>setLibraryQ(e.target.value)} maxLength={100}/>
              <button type="submit" className="social-outline" disabled={busy}><Search size={17}/></button></form>
              {librarySongs.map(s=><div className="social-person" key={s.id}><div><strong>{s.title}</strong><small>{s.artist}</small></div><button className="social-outline" onClick={()=>addTrack(s)} disabled={busy}><Plus size={14}/> {trUi("Add")}</button></div>)}
            </div>}
          </div>
          <div className="social-card">
            <CardTitle icon={ShieldCheck} title={trUi("Sharing & collaborators")} subtitle={trUi("Only invited friends can edit")}/>
            <div className="social-privacy"><span>{playlist.playlist.visibility==='public'?<Globe2 size={19}/>:<LockKeyhole size={19}/>}
              {trUi(playlist.playlist.visibility==='public'?"Public to signed-in users":"Private to owner and invited users")}</span></div>
            {owner&&<><div className="social-form">
              <label>{trUi("Playlist name")}<input maxLength={100} value={playlist.playlist.title} onChange={e=>setPlaylist(p=>({...p,playlist:{...p.playlist,title:e.target.value}}))}/></label>
              <label>{trUi("Description")}<textarea rows={2} maxLength={300} value={playlist.playlist.description} onChange={e=>setPlaylist(p=>({...p,playlist:{...p.playlist,description:e.target.value}}))}/></label>
              {playlist.playlist.kind!=='blend'&&<label>{trUi("Privacy")}<select value={visibility} onChange={e=>setVisibility(e.target.value)}>
                <option value="private">{trUi("Private (invited users only)")}</option><option value="public">{trUi("Public (all signed-in users)")}</option></select></label>}
              <button className="social-primary" disabled={busy} onClick={savePlaylist}><Check size={15}/> {trUi("Save playlist")}</button>
            </div><div className="social-divider"/></>}
            {playlist.members?.map(m=><div className="social-person" key={m.username}>
              {avatar({username:m.username})}<div><strong>@{m.username}</strong><small>{trUi(m.can_edit?"Can edit":"Can listen")}</small></div>
              {owner&&playlist.playlist.kind!=='blend'&&<div className="social-member-actions">
                <button className="social-outline" disabled={busy} onClick={()=>updateCollaborator(m.username,!m.can_edit)}><Settings2 size={14}/> {trUi(m.can_edit?"Set listen only":"Allow editing")}</button>
                <button className="social-icon" title={trUi("Remove access")} disabled={busy} onClick={()=>revoke(m.username)}><X size={16}/></button>
              </div>}
            </div>)}
            {owner&&playlist.playlist.kind!=='blend'&&<form className="social-form" onSubmit={e=>{e.preventDefault();share()}}>
              <label>{trUi("Invite someone to this playlist")}<input list="jobbi-existing-friends" aria-label={trUi("Existing playlist invite username")} maxLength={80} placeholder={trUi("Jobbi Music username")} value={shareName} onChange={e=>setShareName(e.target.value)}/></label>
              <datalist id="jobbi-existing-friends">{friends.map(f=><option key={f.username} value={f.username}>{f.display_name}</option>)}</datalist>
              <label className="social-checkbox"><input type="checkbox" checked={shareEdit} onChange={e=>setShareEdit(e.target.checked)}/> {trUi("Can add and remove songs")}</label>
              <button className="social-outline" type="submit" disabled={busy||!shareName.trim()}><UserPlus size={16}/> {trUi("Send invitation")}</button>
              <p className="social-secondary">{trUi("They'll receive an invitation under Friends → Playlist invitations. Access starts only after they accept.")}</p>
            </form>}
            {owner&&!!playlist.pendingInvitations?.length&&<div className="social-pending-section">
              <h3 className="social-subtitle">{trUi("Pending invitations")}</h3>
              {playlist.pendingInvitations.map(i=><div className="social-invitation" key={i.id}>
                <div><strong>@{i.recipient}</strong><small>{trUi(i.can_edit?"Can edit":"Listen only")} · {trUi("Waiting for response")}</small></div>
                <button className="social-outline" disabled={busy} onClick={()=>cancelInvite(i.recipient)}><X size={15}/> {trUi("Cancel")}</button>
              </div>)}
            </div>}
            {owner&&<button className="social-danger" onClick={deletePlaylist} disabled={busy}><Trash2 size={16}/> {trUi("Delete playlist")}</button>}
          </div>
        </div>
      </>}
    </div>}
  </section>;
}
