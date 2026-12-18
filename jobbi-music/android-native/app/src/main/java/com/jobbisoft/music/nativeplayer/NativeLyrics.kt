package com.jobbisoft.music.nativeplayer

import android.net.Uri
import androidx.compose.foundation.clickable
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.Switch
import androidx.compose.ui.platform.LocalContext
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException

private data class NativeLyricLine(val text:String,val at:Long?)

/**
 * Native Android peer to the iPhone lyrics panel: inline, scrollable synced
 * or plain lyrics retrieved from the same authenticated NAS endpoint.
 * No WebView, independent browser state, or third-party lyric service.
 */
@Composable
fun NativeLyricsPanel(songId:String,positionMs:Long,onSeek:(Long)->Unit,
                      modifier:Modifier=Modifier,accountKey:String="") {
    var lines by remember(songId){mutableStateOf<List<NativeLyricLine>>(emptyList())}
    var loading by remember(songId){mutableStateOf(true)}
    var error by remember(songId){mutableStateOf<String?>(null)}
    var synced by remember(songId){mutableStateOf(false)}
    val prefs=LocalContext.current.getSharedPreferences("jobbi-lyric-preferences",0)
    val key=accountKey+"|"+songId
    var offset by remember(key){mutableStateOf(prefs.getLong(key+":offset",0L))}
    var staticMode by remember(key){mutableStateOf(prefs.getBoolean(key+":static",false))}
    fun adjust(delta:Long){offset=(offset+delta).coerceIn(-30000L,30000L);prefs.edit().putLong(key+":offset",offset).apply()}
    val state=rememberLazyListState()
    LaunchedEffect(songId){
        loading=true
        error=null
        try{
            val data=JobbiApi.getObject("/api/lyrics/"+Uri.encode(songId))
            synced=data.optBoolean("synced",false)
            val source=data.optJSONArray("lines")
            lines=if(source==null)emptyList() else (0 until source.length()).mapNotNull{index->
                val entry=source.optJSONObject(index)?:return@mapNotNull null
                val text=entry.optString("text","").trim()
                if(text.isBlank())return@mapNotNull null
                val at=if(entry.has("at")&&!entry.isNull("at"))entry.optLong("at") else null
                NativeLyricLine(text,at)
            }
        }catch(cancel:CancellationException){throw cancel}
        catch(ex:Exception){error=ex.message?:"Could not load lyrics"}
        finally{loading=false}
    }
    val active=if(synced&&!staticMode)lines.indexOfLast{it.at!=null&&it.at<=positionMs-offset}else -1
    LaunchedEffect(active){
        if(active>=0)state.animateScrollToItem((active-1).coerceAtLeast(0))
    }
    Column(modifier.fillMaxWidth().heightIn(min=240.dp,max=410.dp)
        .clip(RoundedCornerShape(26.dp))
        .background(Brush.verticalGradient(listOf(
            Color(0x5CFFFFFF),Color(0x26293249),Color(0x66080813))))
        .border(1.dp,Color.White.copy(alpha=.23f),RoundedCornerShape(26.dp))
        .semantics { contentDescription="Lyrics view" }){
        when{
            loading->Column(Modifier.fillMaxSize(),
                verticalArrangement=Arrangement.Center,
                horizontalAlignment=androidx.compose.ui.Alignment.CenterHorizontally){
                CircularProgressIndicator(color=Color.White)
                Spacer(Modifier.height(14.dp))
                Text("Loading lyrics…",color=Color.White)
            }
            error!=null->Text("Lyrics unavailable\n"+error,
                color=Color.White.copy(alpha=.8f),
                modifier=Modifier.padding(24.dp))
            lines.isEmpty()->Text("No lyrics available for this recording.",
                color=Color.White.copy(alpha=.8f),modifier=Modifier.padding(24.dp))
            else->Column(Modifier.fillMaxSize()){
                Row(Modifier.fillMaxWidth().padding(horizontal=8.dp),verticalAlignment=androidx.compose.ui.Alignment.CenterVertically){
                    TextButton(onClick={adjust(-500L)},enabled=synced&&!staticMode){Text("−0.5s",color=Color.White)}
                    TextButton(onClick={offset=0L;prefs.edit().putLong(key+":offset",0L).apply()}){Text(String.format(java.util.Locale.US,"%+.1fs",offset/1000.0),color=Color.White)}
                    TextButton(onClick={adjust(500L)},enabled=synced&&!staticMode){Text("+0.5s",color=Color.White)}
                    Spacer(Modifier.weight(1f))
                }
                Row(Modifier.fillMaxWidth().padding(horizontal=12.dp),verticalAlignment=androidx.compose.ui.Alignment.CenterVertically){
                    Text("Static lyrics",color=Color.White,modifier=Modifier.weight(1f));Switch(checked=staticMode,onCheckedChange={staticMode=it;prefs.edit().putBoolean(key+":static",it).apply()})
                }
                LazyColumn(state=state,modifier=Modifier.weight(1f),contentPadding=PaddingValues(
                horizontal=12.dp,vertical=42.dp),verticalArrangement=Arrangement.spacedBy(23.dp)){
                itemsIndexed(lines,key={index,_->index}){index,line->
                    val selected=!synced||staticMode||active==index
                    Text(line.text,modifier=Modifier.fillMaxWidth()
                        .clickable(enabled=synced&&!staticMode&&line.at!=null){
                            line.at?.let{onSeek((it+offset).coerceAtLeast(0L))}
                        },
                        fontSize=if(selected)25.sp else 22.sp,lineHeight=32.sp,
                        fontWeight=if(selected)FontWeight.Bold else FontWeight.SemiBold,
                        color=Color.White.copy(alpha=if(selected)1f else .42f))
                }
            }
            }
        }
    }
}
