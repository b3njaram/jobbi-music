package com.jobbisoft.music.nativeplayer

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException

internal val LocalJobbiDark=staticCompositionLocalOf{true}
internal val defaultMusicTabs=listOf("Home","Community","Library","Search")
internal val musicTabNames=linkedMapOf("Home" to "Home","Community" to "Community","Library" to "Library","Search" to "Search","Favorites" to "Favorites","Downloads" to "Downloads","PlaylistDirectory" to "Playlists","Artists" to "Artists","AlbumDirectory" to "Albums")
internal fun parseMusicTabs(raw:String?):List<String> =
    (raw?.split(",") ?: defaultMusicTabs).filter{it in musicTabNames}.distinct().take(5).ifEmpty{listOf("Library")}
internal fun musicColor(hex:String):Color=Color(0xFF000000L or (hex.toLongOrNull(16) ?: 0x6154EBL))

@Composable
internal fun AppearanceScreen(vm:MusicViewModel){
    val tabs=vm.visibleTabs
    val current by rememberUpdatedState(tabs)
    val rowPx=with(LocalDensity.current){58.dp.toPx()}
    fun move(id:String,delta:Int):Boolean{
        val from=current.indexOf(id)
        val to=from+delta
        if(from<0||to !in current.indices)return false
        vm.saveAppearance(tabs=current.toMutableList().apply{add(to,removeAt(from))})
        return true
    }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(18.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
        Text("Appearance",style=MaterialTheme.typography.titleMedium)
        Row(horizontalArrangement=Arrangement.spacedBy(6.dp)){
            listOf("system","light","dark").forEach{mode->FilterChip(selected=vm.themeMode==mode,onClick={vm.saveAppearance(mode=mode)},label={Text(mode.replaceFirstChar{it.uppercase()})})}
        }
        ColorSetting("Accent",vm.accentHex){vm.saveAppearance(accent=it)}
        ColorSetting("Glass background",vm.backgroundHex){vm.saveAppearance(background=it)}
        HorizontalDivider()
        Text("Bottom bar · drag to reorder",style=MaterialTheme.typography.titleMedium)
        tabs.forEach { id -> key(id) {
            Row(Modifier.fillMaxWidth().height(58.dp),verticalAlignment=Alignment.CenterVertically){
                Text(musicTabNames[id] ?: id,Modifier.weight(1f))
                var drag by remember {mutableFloatStateOf(0f)}
                Box(Modifier.size(48.dp).semantics{
                    contentDescription="Drag "+musicTabNames[id]+" to reorder"
                    customActions=listOf(CustomAccessibilityAction("Move earlier"){move(id,-1)},CustomAccessibilityAction("Move later"){move(id,1)})
                }.pointerInput(id,rowPx){
                    detectDragGesturesAfterLongPress(onDragStart={drag=0f},onDragEnd={drag=0f},onDragCancel={drag=0f}){change,amount->
                        change.consume(); drag+=amount.y
                        if(drag>=rowPx*.65f){if(move(id,1))drag-=rowPx else drag=0f}
                        else if(drag<=-rowPx*.65f){if(move(id,-1))drag+=rowPx else drag=0f}
                    }
                },contentAlignment=Alignment.Center){Icon(Icons.Rounded.DragHandle,null)}
                IconButton(onClick={vm.saveAppearance(tabs=tabs.filter{it!=id})},enabled=tabs.size>1){Icon(Icons.Rounded.RemoveCircleOutline,"Remove "+musicTabNames[id],tint=MaterialTheme.colorScheme.error)}
            }
        }}
        Text("Available tabs",style=MaterialTheme.typography.titleMedium)
        musicTabNames.filterKeys{it !in tabs}.forEach{(id,name)->
            TextButton(onClick={vm.saveAppearance(tabs=tabs+id)},enabled=tabs.size<5){Icon(Icons.Rounded.Add,null);Text(name)}
        }
        Text("Select one to five tabs. Long-press and drag the grip to change their order.",style=MaterialTheme.typography.bodySmall)
        OutlinedButton(onClick={vm.saveAppearance("system","6154EB","268F8A",defaultMusicTabs)}){Text("Reset appearance and tabs")}
    }
}

@Composable
private fun ColorSetting(label:String,current:String,onChange:(String)->Unit){
    var draft by remember(current){mutableStateOf(current)}
    Column(verticalArrangement=Arrangement.spacedBy(4.dp)){
        Text(label,style=MaterialTheme.typography.labelLarge)
        Row(horizontalArrangement=Arrangement.spacedBy(9.dp)){
            listOf("6154EB","8025A5","E64D69","268F8A","2384E9","DA8C2C","FFFFFF").forEach{hex->
                Box(Modifier.size(33.dp).clip(CircleShape).background(musicColor(hex)).clickable{onChange(hex)}.semantics{contentDescription="Color #"+hex},contentAlignment=Alignment.Center){
                    if(current==hex)Icon(Icons.Rounded.Check,"Selected",tint=if(hex=="FFFFFF")Color.Black else Color.White,modifier=Modifier.size(19.dp))
                }
            }
        }
        OutlinedTextField(value=draft,onValueChange={v->draft=v.filter{it in "0123456789abcdefABCDEF"}.take(6);if(draft.length==6)onChange(draft)},label={Text("Hex color")},prefix={Text("#")},singleLine=true,modifier=Modifier.fillMaxWidth())
    }
}

@Composable
internal fun ArtistArtwork(art:String?,size:Dp){
    Box(Modifier.size(size).clip(CircleShape).background(MaterialTheme.colorScheme.primary.copy(alpha=.18f)),contentAlignment=Alignment.Center){
        if(art.isNullOrBlank())Icon(Icons.Rounded.Mic,null,Modifier.size(size*.45f),tint=MaterialTheme.colorScheme.primary)
        else Cover(art,size,corner=0.dp)
    }
}

@Composable
internal fun ArtistResultRow(artist:MusicArtist,onClick:()->Unit){
    Row(Modifier.fillMaxWidth().clickable(onClick=onClick).padding(horizontal=18.dp,vertical=9.dp),verticalAlignment=Alignment.CenterVertically){
        ArtistArtwork(artist.cover,54.dp);Spacer(Modifier.width(14.dp));Text(artist.name,Modifier.weight(1f));Icon(Icons.Rounded.ChevronRight,null)
    }
}

@Composable
internal fun PlaylistMosaic(songs:List<Song>,size:Dp){
    val arts=songs.take(4)
    Box(Modifier.size(size).clip(RoundedCornerShape(12.dp))){
        if(arts.size<=1)Cover(arts.firstOrNull()?.cover,size)
        else Column {
            repeat(2){row->Row{
                repeat(2){col->Cover(arts.getOrNull(row*2+col)?.cover,size/2,corner=0.dp)}
            }}
        }
    }
}

@Composable
internal fun PlaylistThumbnail(vm:MusicViewModel,playlist:MusicPlaylist,size:Dp){
    var songs by remember(playlist.id,playlist.count){mutableStateOf<List<Song>>(emptyList())}
    LaunchedEffect(playlist.id,playlist.count,vm.account,vm.server){
        if(!vm.parityScreenshotFixture&&!vm.offlineMode)try{songs=JobbiApi.openPlaylist(playlist.id).songs.take(4)}
        catch(e:CancellationException){throw e}catch(_:Exception){}
    }
    PlaylistMosaic(songs,size)
}

@Composable
internal fun RemoveFromPlaylistDialog(vm:MusicViewModel,song:Song,onDismiss:()->Unit){
    var matches by remember(song.id){mutableStateOf<List<MusicPlaylist>>(emptyList())}
    var loading by remember(song.id){mutableStateOf(true)}
    var error by remember(song.id){mutableStateOf("")}
    var chosen by remember(song.id){mutableStateOf<MusicPlaylist?>(null)}
    LaunchedEffect(song.id){
        try{matches=vm.editablePlaylists(song)}catch(e:CancellationException){throw e}catch(e:Exception){error=e.message ?: "Could not load playlists"}finally{loading=false}
    }
    AlertDialog(onDismissRequest=onDismiss,title={Text(if(chosen==null)"Remove from playlist" else "Remove from "+chosen!!.name+"?")},
        text={Column(Modifier.heightIn(max=350.dp).verticalScroll(rememberScrollState())){
            if(chosen!=null)Text("Remove "+song.title+" from the selected playlist? The recording stays on the NAS.")
            else if(loading)CircularProgressIndicator()
            else if(error.isNotBlank())Text(error)
            else if(matches.isEmpty())Text("This song is not in an editable playlist.")
            else matches.forEach{p->TextButton(onClick={chosen=p}){Text(p.name)}}
        }},confirmButton={if(chosen!=null)TextButton(onClick={vm.removeSongFromPlaylist(song,chosen!!.id);onDismiss()}){Text("Remove")}},dismissButton={TextButton(onClick={if(chosen!=null)chosen=null else onDismiss()}){Text("Cancel")}})
}
