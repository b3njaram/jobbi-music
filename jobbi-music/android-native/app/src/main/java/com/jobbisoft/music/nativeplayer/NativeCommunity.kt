package com.jobbisoft.music.nativeplayer

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.graphics.Color
import kotlinx.coroutines.CancellationException
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil.ImageLoader
import coil.compose.AsyncImage
import coil.request.ImageRequest
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

private fun JSONArray?.objects():List<JSONObject> =
    this?.let{ array->(0 until array.length()).mapNotNull(array::optJSONObject) } ?: emptyList()
private fun JSONObject.str(key:String):String = optString(key,"").takeUnless{it=="null"} ?: ""
private fun JSONObject.titleName():String = str("display_name").ifBlank{str("username")}

@Composable
private fun SocialAvatar(user:JSONObject,modifier:Modifier=Modifier,revision:Int=0) {
    val context=LocalContext.current
    val name=user.str("username")
    val loader=remember { ImageLoader.Builder(context).okHttpClient(JobbiApi.client).build() }
    Surface(modifier=modifier.size(45.dp),shape=CircleShape,
        color=MaterialTheme.colorScheme.secondaryContainer) {
        Box(contentAlignment=Alignment.Center) {
            Icon(Icons.Rounded.Person,null,Modifier.size(23.dp))
            if(user.optBoolean("has_avatar")&&name.isNotBlank()){
                AsyncImage(model=ImageRequest.Builder(context)
                    .data(JobbiApi.authenticatedUrl("/api/social/profiles/"+Uri.encode(name)+"/avatar")+"?v="+revision)
                    .crossfade(true).build(),imageLoader=loader,contentDescription="Profile picture",
                    contentScale=ContentScale.Crop,modifier=Modifier.fillMaxSize())
            }
        }
    }
}

@Composable
private fun SocialCard(title:String,subtitle:String?=null,content:@Composable ColumnScope.()->Unit){
    Card(modifier=Modifier.fillMaxWidth(),shape=RoundedCornerShape(22.dp),colors=CardDefaults.cardColors(containerColor=MaterialTheme.colorScheme.surfaceContainer)){
        Column(Modifier.padding(16.dp),verticalArrangement=Arrangement.spacedBy(9.dp)){
            Text(title,style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.Bold)
            if(subtitle!=null)Text(subtitle,style=MaterialTheme.typography.bodySmall,
                color=MaterialTheme.colorScheme.onSurfaceVariant)
            content()
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CommunityScreen(vm:MusicViewModel,player:NativePlayer,onDiscoverMusic:()->Unit,
                    createSignal:Int=0){
    val scope=rememberCoroutineScope()
    var home by remember{mutableStateOf<JSONObject?>(null)}
    var people by remember{mutableStateOf<List<JSONObject>>(emptyList())}
    var query by remember{mutableStateOf("")}
    var tab by remember{mutableStateOf("Discover")}
    var profileTarget by remember{mutableStateOf<String?>(null)}
    var openPlaylist by remember{mutableStateOf<JSONObject?>(null)}
    var playlistTitle by remember{mutableStateOf("")}
    var createPlaylist by remember{mutableStateOf(false)}
    var inviteName by remember{mutableStateOf("")}
    var issue by remember{mutableStateOf("")}
    var busy by remember{mutableStateOf(false)}
    var groupBlend by remember{mutableStateOf(false)}
    var directoryRevision by remember{mutableIntStateOf(0)}
    LaunchedEffect(vm.account,query,directoryRevision){
        if(vm.parityScreenshotFixture)return@LaunchedEffect
        kotlinx.coroutines.delay(250)
        try{
            val all=mutableListOf<JSONObject>(); var offset=0; val seen=mutableSetOf<Int>()
            while(seen.add(offset)){
                val page=JobbiApi.getObject("/api/social/people?q="+Uri.encode(query.trim())+"&offset="+offset)
                all.addAll(page.optJSONArray("users").objects()); people=all.distinctBy{it.str("username")}
                offset=page.optInt("nextOffset",-1); if(offset<0)break
            }
            issue=""
        }catch(e:CancellationException){throw e}catch(e:Exception){issue=e.message ?: "Could not load directory"}
    }

    fun refresh(){
        scope.launch{
            busy=true
            try {home=JobbiApi.getObject("/api/social/home"); issue=""}
            catch(e:Exception){issue=e.message?:"Community service unavailable"}
            finally{busy=false}
        }
    }
    fun mutate(action:suspend()->Unit){
        scope.launch{
            busy=true
            try{action();refresh();issue=""}
            catch(e:Exception){issue=e.message?:"Action unsuccessful"}
            finally{busy=false}
        }
    }
    LaunchedEffect(vm.account){refresh()}
    LaunchedEffect(createSignal){if(createSignal>0)createPlaylist=true}
    if(profileTarget!=null){
        Column(Modifier.fillMaxSize()){
            TextButton(onClick={profileTarget=null}){Icon(Icons.Rounded.ArrowBack,null);Text("Community")}
            ProfileScreen(vm,targetUser=profileTarget!!,onUpdated={refresh()},onBlend={id->profileTarget=null;openPlaylist=JSONObject().put("id",id).put("kind","blend")})
        }
        return
    }
    if(openPlaylist!=null){
        val pl=openPlaylist!!
        val id=pl.str("id")
        var details by remember(id){mutableStateOf<JSONObject?>(null)}
        var search by remember(id){mutableStateOf("")}
        LaunchedEffect(id){
            try{details=JobbiApi.getObject("/api/social/playlists/"+Uri.encode(id))}
            catch(e:Exception){issue=e.message ?: "Could not open playlist"}
        }
        val songs=details?.optJSONArray("tracks").objects().mapNotNull{track->
            track.str("track_id").takeIf(String::isNotBlank)?.let{trackId->
                Song(trackId,track.str("title"),track.str("artist"),track.str("album"),
                    track.str("coverArt").ifBlank{null},track.optLong("duration"))
            }
        }
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())
            .padding(horizontal=18.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
            TextButton(onClick={openPlaylist=null}){Icon(Icons.Rounded.ArrowBack,null);Text("Community")}
            val actual=details?.optJSONObject("playlist") ?: pl
            PlaylistMosaic(songs,128.dp)
            Text(actual.str("title").ifBlank{"Playlist"},style=MaterialTheme.typography.headlineMedium,fontWeight=FontWeight.Bold)
            Text(if(actual.str("kind")=="blend")"Weekly favorites blend · ${songs.size} of 40 songs" else "Shared playlist · "+actual.str("visibility"),
                color=MaterialTheme.colorScheme.onSurfaceVariant)
            if(songs.isNotEmpty()){
                Button(onClick={player.play(songs)}){Icon(Icons.Rounded.PlayArrow,null);Text("Play all")}
                OutlinedTextField(search,{search=it},label={Text("Search this playlist")},singleLine=true,modifier=Modifier.fillMaxWidth())
                val listed=songs.mapIndexed{i,song->i to song}.filter{it.second.matchesCollection(search)}
                if(listed.isEmpty())Text("No songs match this search.")
                listed.forEachIndexed{visibleIndex,pair->
                    val (index,song)=pair
                    ListItem(headlineContent={Text(song.title,maxLines=1)},
                        supportingContent={Text(song.artist)},
                        leadingContent={Cover(song.cover,45.dp)},
                        trailingContent={if(actual.str("kind")=="blend"){val who=details?.optJSONArray("tracks").objects().getOrNull(index)?.str("added_by").orEmpty();if(who.isNotBlank())SocialAvatar(JSONObject().put("username",who).put("has_avatar",true),Modifier.size(30.dp))}},
                        colors=ListItemDefaults.colors(containerColor=
                            if(player.active?.id==song.id)MaterialTheme.colorScheme.secondaryContainer else Color.Transparent),
                        modifier=Modifier.clickable{player.play(listed.map{it.second},visibleIndex)})
                }
            }else Text("No songs added yet.")
            val owner=details?.optJSONObject("playlist")?.str("owner")
            if(owner==vm.account.lowercase()&&actual.str("kind")!="blend"){
                SocialCard("Invite a collaborator","They must accept before your private playlist becomes visible."){
                    OutlinedTextField(inviteName,{inviteName=it},label={Text("Username")},
                        singleLine=true,modifier=Modifier.fillMaxWidth())
                    Button(onClick={mutate{
                        JobbiApi.post("/api/social/playlists/"+Uri.encode(id)+"/invitations",
                            JSONObject().put("username",inviteName.trim()).put("canEdit",true))
                        inviteName=""
                    }},enabled=inviteName.isNotBlank()){Text("Send invitation")}
                }
            }
        }
        return
    }
    Column(Modifier.fillMaxSize()){
        if(busy)LinearProgressIndicator(Modifier.fillMaxWidth())
        if(issue.isNotBlank())Text(issue,Modifier.padding(14.dp),
            color=MaterialTheme.colorScheme.error)
        SingleChoiceSegmentedButtonRow(
            modifier=Modifier.fillMaxWidth().padding(horizontal=14.dp,vertical=9.dp)){
            listOf("Discover","Friends","My Profile").forEachIndexed{index,name->
                SegmentedButton(selected=tab==name,onClick={tab=name},
                    shape=SegmentedButtonDefaults.itemShape(index=index,count=3),
                    label={Text(name)})
            }
        }
        PullToRefreshBox(isRefreshing=busy,onRefresh={directoryRevision++;refresh()},
            modifier=Modifier.weight(1f)){
        LazyColumn(contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(14.dp)){
            if(tab=="Discover"){
                item {
                    SocialCard("Your community","Share playlists and discover listeners—not your private library."){
                        Button(onClick=onDiscoverMusic){
                            Icon(Icons.Rounded.TravelExplore,null)
                            Spacer(Modifier.width(8.dp));Text("Find music on server")
                        }
                    }
                }
                item {
                    SocialCard("Discover listeners"){
                        if(vm.isAdmin)TextButton(onClick={mutate{JobbiApi.post("/api/social/directory/refresh",JSONObject());directoryRevision++}}){Text("Refresh Navidrome directory")}
                        Row(verticalAlignment=Alignment.CenterVertically){
                            OutlinedTextField(query,{query=it},label={Text("Username or display name")},
                                singleLine=true,modifier=Modifier.weight(1f))
                            Icon(Icons.Rounded.Search,"Filter people")
                        }
                        people.forEach{person->
                            Row(Modifier.fillMaxWidth().clickable{profileTarget=person.str("username")}
                                .padding(vertical=6.dp),verticalAlignment=Alignment.CenterVertically){
                                SocialAvatar(person)
                                Spacer(Modifier.width(12.dp))
                                Column(Modifier.weight(1f)){
                                    Text(person.titleName(),fontWeight=FontWeight.Medium)
                                    Text("@"+person.str("username"),style=MaterialTheme.typography.bodySmall)
                                }
                                Icon(Icons.Rounded.ChevronRight,null)
                            }
                        }
                    }
                }
                item {
                    SocialCard("Public collaborative playlists"){
                        val public=home?.optJSONArray("discover").objects()
                        if(public.isEmpty())Text("No public playlists yet.")
                        public.forEach{p->
                            ListItem(
                                headlineContent={Text(p.str("title"))},
                                supportingContent={Text("By @"+p.str("owner")+" · "+p.optInt("song_count")+" songs")},
                                leadingContent={SocialPlaylistThumbnail(p.str("id"))},colors=ListItemDefaults.colors(containerColor=Color.Transparent),
                                modifier=Modifier.clickable{openPlaylist=p}
                            )
                        }
                    }
                }
            }
            if(tab=="Friends"){
                val incoming=home?.optJSONArray("incoming").objects()
                val invitations=home?.optJSONArray("playlistInvitations").objects()
                item {
                    SocialCard("Friend requests"){
                        if(incoming.isEmpty())Text("No pending friend requests.")
                        incoming.forEach{person->
                            Text(person.titleName(),fontWeight=FontWeight.Medium)
                            Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                                Button(onClick={mutate{
                                    JobbiApi.post("/api/social/friends/"+Uri.encode(person.str("username"))+"/respond",
                                        JSONObject().put("accept",true))
                                }}){Text("Accept")}
                                OutlinedButton(onClick={mutate{
                                    JobbiApi.post("/api/social/friends/"+Uri.encode(person.str("username"))+"/respond",
                                        JSONObject().put("accept",false))
                                }}){Text("Decline")}
                            }
                        }
                    }
                }
                item {
                    SocialCard("Playlist invitations"){
                        if(invitations.isEmpty())Text("No pending invitations.")
                        invitations.forEach{inv->
                            Text(inv.str("title")+" · from @"+inv.str("sender"))
                            Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                                Button(onClick={mutate{JobbiApi.post(
                                    "/api/social/invitations/"+Uri.encode(inv.str("id"))+"/respond",
                                    JSONObject().put("accept",true))}}){Text("Join")}
                                OutlinedButton(onClick={mutate{JobbiApi.post(
                                    "/api/social/invitations/"+Uri.encode(inv.str("id"))+"/respond",
                                    JSONObject().put("accept",false))}}){Text("Decline")}
                            }
                        }
                    }
                }
                item {
                    SocialCard("Your friends"){
                        val friends=home?.optJSONArray("friends").objects()
                        Button(onClick={groupBlend=true},enabled=friends.isNotEmpty()){Icon(Icons.Rounded.Groups,null);Text("Create group blend")}
                        if(friends.isEmpty())Text("Search for people in Discover to add friends.")
                        friends.forEach{person->
                            Row(Modifier.fillMaxWidth().clickable{profileTarget=person.str("username")}
                                .padding(5.dp),verticalAlignment=Alignment.CenterVertically){
                                SocialAvatar(person)
                                Spacer(Modifier.width(10.dp))
                                Text(person.titleName(),Modifier.weight(1f))
                                Icon(Icons.Rounded.ChevronRight,null)
                            }
                        }
                    }
                }
                item{
                    SocialCard("Shared with me"){
                        val shared=home?.optJSONArray("playlists").objects()
                        if(shared.isEmpty())Text("No shared playlists yet.")
                        shared.forEach{playlist->
                            ListItem(headlineContent={Text(playlist.str("title"))},
                                supportingContent={Text("@"+playlist.str("owner")+
                                    " · "+playlist.optInt("song_count")+" songs")},
                                leadingContent={SocialPlaylistThumbnail(playlist.str("id"))},colors=ListItemDefaults.colors(containerColor=Color.Transparent),
                                modifier=Modifier.clickable{openPlaylist=playlist})
                        }
                    }
                }
            }
            if(tab=="My Profile"){
                item{
                    SocialCard("My Jobbi profile"){
                        home?.optJSONObject("me")?.let{person->
                            Row(verticalAlignment=Alignment.CenterVertically){
                                SocialAvatar(person,Modifier.size(60.dp))
                                Spacer(Modifier.width(12.dp))
                                Column(Modifier.weight(1f)){
                                    Text(person.titleName(),style=MaterialTheme.typography.titleLarge,
                                        fontWeight=FontWeight.Bold)
                                    Text("@"+person.str("username"))
                                }
                            }
                        }
                        TextButton(onClick={profileTarget=vm.account}){
                            Icon(Icons.Rounded.Edit,null)
                            Text("Edit my profile")
                        }
                    }
                }
                item{
                    SocialCard("My playlists"){
                        val owned=home?.optJSONArray("playlists").objects().filter{
                            it.str("owner").equals(vm.account,ignoreCase=true)
                        }.orEmpty()
                        if(owned.isEmpty())Text("No shared playlists created yet.")
                        owned.forEach{playlist->
                            ListItem(headlineContent={Text(playlist.str("title"))},
                                supportingContent={Text(playlist.str("visibility")+" · "+
                                    playlist.optInt("song_count")+" songs")},
                                leadingContent={SocialPlaylistThumbnail(playlist.str("id"))},colors=ListItemDefaults.colors(containerColor=Color.Transparent),
                                modifier=Modifier.clickable{openPlaylist=playlist})
                        }
                    }
                }
            }
        }
    }
    }
    if(groupBlend) BlendDialog(home?.optJSONArray("friends").objects(),onDismiss={groupBlend=false},onCreated={id->groupBlend=false;openPlaylist=JSONObject().put("id",id).put("kind","blend");refresh()})
    if(createPlaylist)AlertDialog(
        onDismissRequest={createPlaylist=false},
        title={Text("New shared playlist")},
        text={Column(verticalArrangement=Arrangement.spacedBy(10.dp)){
            OutlinedTextField(playlistTitle,{playlistTitle=it.take(100)},
                singleLine=true,modifier=Modifier.fillMaxWidth(),
                label={Text("Playlist name")})
            Text("New shared playlists are private until you change their visibility.",
                style=MaterialTheme.typography.bodySmall)
        }},
        confirmButton={TextButton(
            enabled=playlistTitle.trim().isNotBlank()&&!busy,
            onClick={
                createPlaylist=false
                mutate{
                    JobbiApi.post("/api/social/playlists",JSONObject()
                        .put("title",playlistTitle.trim()).put("visibility","private"))
                    playlistTitle=""
                }
            }){Text("Create privately")}},
        dismissButton={TextButton(onClick={createPlaylist=false}){Text("Cancel")}}
    )
}

@Composable
fun ProfileScreen(vm:MusicViewModel,targetUser:String=vm.account,onUpdated:()->Unit={},onBlend:(String)->Unit={}){
    val context=LocalContext.current
    val scope=rememberCoroutineScope()
    val mine=targetUser.equals(vm.account,ignoreCase=true)
    var data by remember(targetUser){mutableStateOf<JSONObject?>(null)}
    var name by remember(targetUser){mutableStateOf("")}
    var bio by remember(targetUser){mutableStateOf("")}
    var discoverable by remember(targetUser){mutableStateOf(true)}
    var error by remember{mutableStateOf("")}
    var busy by remember{mutableStateOf(false)}
    var avatarVersion by remember{mutableIntStateOf(0)}
    var confirmUnfriend by remember{mutableStateOf(false)}
    var pairBlend by remember{mutableStateOf(false)}
    fun reload(){
        scope.launch{
            try {
                data=JobbiApi.getObject("/api/social/profiles/"+Uri.encode(targetUser))
                val p=data?.optJSONObject("profile")
                if(mine&&p!=null){
                    name=p.str("display_name");bio=p.str("bio")
                    discoverable=p.optBoolean("discoverable",true)
                }
                error=""
            }catch(e:Exception){error=e.message?:"Profile unavailable"}
        }
    }
    LaunchedEffect(targetUser){reload()}
    val picker=rememberLauncherForActivityResult(ActivityResultContracts.GetContent()){uri->
        if(uri!=null)scope.launch{
            busy=true
            error=""
            try{
                val image=JobbiImageUpload.prepare(context,uri)
                JobbiApi.uploadAvatar(image.bytes,image.mime)
                avatarVersion++
                vm.avatarUpdated()
                reload()
                onUpdated()
            }catch(e:Exception){
                error="Profile picture wasn't uploaded: "+(e.message?:"Please try again.")
            }finally{busy=false}
        }
    }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(18.dp),
        verticalArrangement=Arrangement.spacedBy(15.dp)){
        Text(if(mine)"My profile" else "@$targetUser",
            style=MaterialTheme.typography.headlineMedium,fontWeight=FontWeight.Bold)
        data?.optJSONObject("profile")?.let{user->
            Row(verticalAlignment=Alignment.CenterVertically){
                key(avatarVersion){SocialAvatar(user,Modifier.size(80.dp),revision=avatarVersion)}
                Spacer(Modifier.width(12.dp))
                Column {
                    Text(user.titleName(),style=MaterialTheme.typography.titleLarge)
                    Text("@"+user.str("username"),
                        style=MaterialTheme.typography.bodySmall)
                    Text(user.str("bio"),style=MaterialTheme.typography.bodyMedium)
                }
            }
        }
        if(!mine&&data!=null){
            if(data?.optBoolean("isFriend")==true){
                OutlinedButton(onClick={confirmUnfriend=true}){Icon(Icons.Rounded.PersonRemove,null);Text("Remove friend")}
                Button(onClick={pairBlend=true}){Icon(Icons.Rounded.QueueMusic,null);Text("Create blend")}
            }else Button(onClick={scope.launch{
                try {
                    JobbiApi.post("/api/social/friends/request",JSONObject().put("username",targetUser))
                    reload();onUpdated();error="Friend request sent."
                }catch(e:Exception){error=e.message?:"Unable to send request"}
            }}){Icon(Icons.Rounded.PersonAdd,null);Text("Send friend request")}
        }
        if(mine){
            ElevatedCard {
                Column(Modifier.padding(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
                    Text("Profile settings",style=MaterialTheme.typography.titleMedium,
                        fontWeight=FontWeight.Bold)
                    OutlinedTextField(name,{name=it.take(80)},label={Text("Display name")},
                        singleLine=true,modifier=Modifier.fillMaxWidth())
                    OutlinedTextField(bio,{bio=it.take(300)},label={Text("About you")},
                        modifier=Modifier.fillMaxWidth(),minLines=3,maxLines=5)
                    Row(verticalAlignment=Alignment.CenterVertically){
                        Switch(discoverable,{discoverable=it})
                        Spacer(Modifier.width(10.dp))
                        Text("Let other listeners find me")
                    }
                    val optedIn=data?.optJSONObject("profile")?.optBoolean("blend_opt_in")==true
                    OutlinedButton(onClick={scope.launch{try{if(optedIn)JobbiApi.delete("/api/social/blend/picks") else JobbiApi.post("/api/social/blend/picks",JSONObject());reload();onUpdated()}catch(e:Exception){error=e.message ?: "Could not update blend sharing"}}}){Text(if(optedIn)"Stop sharing favorites for blends" else "Share favorites for blends")}
                    Text("Only accepted friends who opt in can participate. Turning sharing off removes your blends.",style=MaterialTheme.typography.bodySmall)
                    FilledTonalButton(onClick={picker.launch("image/*")},enabled=!busy){
                        Icon(Icons.Rounded.PhotoCamera,null)
                        Text(if(busy)"Uploading…" else "Change profile picture")
                    }
                    Text("Camera photos, HEIC, PNG and WebP are resized to fit the server's 1 MB limit.",
                        style=MaterialTheme.typography.bodySmall,
                        color=MaterialTheme.colorScheme.onSurfaceVariant)
                    Button(onClick={scope.launch{
                        busy=true
                        try{
                            JobbiApi.patch("/api/social/me",JSONObject()
                                .put("displayName",name.trim())
                                .put("bio",bio)
                                .put("discoverable",discoverable))
                            reload();onUpdated()
                        }catch(e:Exception){error=e.message?:"Could not save profile"}
                        finally{busy=false}
                    }},enabled=!busy&&name.trim().isNotEmpty()){
                        Icon(Icons.Rounded.Save,null);Text("Save profile")
                    }
                }
            }
        }
        if(error.isNotBlank())Text(error,color=MaterialTheme.colorScheme.primary)
    }
    if(confirmUnfriend)AlertDialog(onDismissRequest={confirmUnfriend=false},title={Text("Remove friend?")},text={Text("This also removes blends you share with this friend.")},confirmButton={TextButton(onClick={confirmUnfriend=false;scope.launch{try{JobbiApi.delete("/api/social/friends/"+Uri.encode(targetUser));reload();onUpdated()}catch(e:Exception){error=e.message ?: "Could not remove friend"}}}){Text("Remove")}},dismissButton={TextButton(onClick={confirmUnfriend=false}){Text("Cancel")}})
    if(pairBlend)BlendDialog(listOfNotNull(data?.optJSONObject("profile")),preselect=targetUser,onDismiss={pairBlend=false},onCreated={id->pairBlend=false;onBlend(id);onUpdated()})
}

@Composable
private fun SocialPlaylistThumbnail(id:String){
    var tracks by remember(id){mutableStateOf<List<Song>>(emptyList())}
    LaunchedEffect(id){if(id.isNotBlank())try{tracks=JobbiApi.getObject("/api/social/playlists/"+Uri.encode(id)).optJSONArray("tracks").objects().take(4).map{t->Song(t.str("track_id"),t.str("title"),t.str("artist"),t.str("album"),t.str("coverArt").ifBlank{null},t.optLong("duration"))}}catch(e:CancellationException){throw e}catch(_:Exception){}}
    PlaylistMosaic(tracks,48.dp)
}
@Composable
private fun BlendDialog(friends:List<JSONObject>,preselect:String?=null,onDismiss:()->Unit,onCreated:(String)->Unit){
    val scope=rememberCoroutineScope()
    var selected by remember{mutableStateOf(listOfNotNull(preselect).toSet())}
    var issue by remember{mutableStateOf("")}
    var busy by remember{mutableStateOf(false)}
    AlertDialog(onDismissRequest={if(!busy)onDismiss()},title={Text("Create weekly blend")},
        text={Column(Modifier.heightIn(max=400.dp).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(6.dp)){
            Text("40 favorite songs, divided as evenly as possible and refreshed each week. All participants must opt in.",style=MaterialTheme.typography.bodySmall)
            TextButton(onClick={scope.launch{try{JobbiApi.post("/api/social/blend/picks",JSONObject());issue="Your favorites are shared for blends."}catch(e:Exception){issue=e.message ?: "Could not opt in"}}}){Text("Share my favorites for blends")}
            friends.forEach{friend->val id=friend.str("username");val opted=friend.optBoolean("blend_opt_in")
                Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
                    Checkbox(checked=id in selected,onCheckedChange={checked->selected=if(checked)selected+id else selected-id},enabled=opted&&(id in selected||selected.size<9))
                    SocialAvatar(friend,Modifier.size(36.dp));Column(Modifier.weight(1f).padding(start=8.dp)){Text(friend.titleName());if(!opted)Text("Must opt in first",style=MaterialTheme.typography.bodySmall)}
                }
            }
            if(issue.isNotBlank())Text(issue,color=MaterialTheme.colorScheme.error)
        }},confirmButton={TextButton(enabled=!busy&&selected.isNotEmpty()&&friends.filter{it.str("username") in selected}.all{it.optBoolean("blend_opt_in")},onClick={busy=true;scope.launch{try{val data=JobbiApi.post("/api/social/blends",JSONObject().put("usernames",JSONArray(selected.sorted())));val id=data.str("id");require(id.isNotBlank()){"No blend returned"};onCreated(id)}catch(e:Exception){issue=e.message ?: "Could not create blend"}finally{busy=false}}}){Text(if(busy)"Creating…" else "Create blend")}},dismissButton={TextButton(onClick=onDismiss,enabled=!busy){Text("Cancel")}})
}
