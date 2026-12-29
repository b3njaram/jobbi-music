package com.jobbisoft.music.nativeplayer

import android.app.PendingIntent
import android.content.Intent
import android.content.ComponentName
import android.content.Context
import android.net.Uri
import androidx.core.content.ContextCompat
import android.os.SystemClock
import android.os.Handler
import android.os.Looper
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.flow.collect
import org.json.JSONObject
import java.util.TimeZone
import androidx.media3.common.AudioAttributes
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.session.MediaController
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.ListenableFuture
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue

/**
 * True native Android Media3 foreground player, not a WebView or a browser
 * media session. The OS owns the notification and exposes next/previous
 * through the lock screen, Bluetooth, headphones and Android Auto controls.
 */
class MusicPlaybackService : MediaLibraryService() {
    private var session: MediaLibraryService.MediaLibrarySession? = null
    private val systemArtwork = SystemAlbumArtwork()
    private val artworkScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var artworkJob: Job? = null
    private var favoriteJob: Job? = null
    private fun publishFavorite(id:String?){
        favoriteJob?.cancel()
        session?.setMediaButtonPreferences(SystemMediaControls.transportButtons())
        if(id.isNullOrBlank()||JobbiApi.csrf.isBlank())return
        val account=JobbiApi.username
        favoriteJob=artworkScope.launch{
            val favorite=runCatching{JobbiApi.favorites().any{it.id==id}}.getOrNull()?:return@launch
            if(JobbiApi.username==account&&activeSongId==id)session?.setMediaButtonPreferences(SystemMediaControls.transportButtons(favorite))
        }
    }
    private lateinit var carLibrary: AndroidAutoLibrary
    private var playback: ExoPlayer? = null
    private var equalizer:NativeEqualizer?=null
    private data class Recovery(val index:Int,val id:String,val target:Long,val resume:Boolean)
    private var recovery:Recovery?=null
    private var recoveringEnd=false
    private fun playbackPrefs()=getSharedPreferences("jobbi-playback-recovery",Context.MODE_PRIVATE)
    private fun playbackIssue(message:String?){
        playbackPrefs().edit().apply{if(message==null)remove("issue") else putString("issue",message)}.apply()
    }

    // Media3 normally advances automatically on EOF. Intercept an abnormally
    // short item, restore the same queue slot from a fresh original stream,
    // and only resume after a verified seek. Never go back to zero silently.
    private fun recoverEarlyEnd(player:ExoPlayer,item:MediaItem,index:Int,position:Long,expected:Long){
        if(recoveringEnd||recovery!=null||!earlyTrackEnd(position,expected))return
        if(index !in 0 until player.mediaItemCount)return
        recoveringEnd=true
        val nextIndex=player.currentMediaItemIndex
        val resume=player.playWhenReady
        progressHandler.post {
            if(playback!==player||player.currentMediaItemIndex!=nextIndex||
                index !in 0 until player.mediaItemCount||player.getMediaItemAt(index).mediaId!=item.mediaId){
                recoveringEnd=false;return@post
            }
            player.pause()
            val uri=item.localConfiguration?.uri
            val retry=uri!=null&&uri.scheme=="https"&&uri.getQueryParameter("jobbiRecovery")==null
            if(!retry){
                if(player.currentMediaItemIndex!=index)
                    player.seekTo(index,(position-TranscodeSeekOffset.millis(item)).coerceAtLeast(0L))
                playbackIssue("This recording ended early. Check the original file on the NAS or try another copy.")
                recoveringEnd=false
                return@post
            }
            val raw=Uri.parse(JobbiApi.streamUrl(item.mediaId,"original")).buildUpon()
                .appendQueryParameter("jobbiRecovery",SystemClock.elapsedRealtime().toString()).build()
            val replacement=item.buildUpon().setUri(raw).build()
            recovery=Recovery(index,item.mediaId,position,resume)
            playbackIssue(null)
            player.replaceMediaItem(index,replacement)
            player.seekTo(index,position)
            player.prepare()
            recoveringEnd=false
            val pending=recovery
            progressHandler.postDelayed({
                if(recovery===pending && pending!=null){
                    recovery=null;player.pause()
                    playbackIssue("Could not resume this recording at its saved position.")
                }
            },20000L)
        }
    }
    private fun confirmRecovery(player:ExoPlayer){
        val pending=recovery?:return
        if(player.playbackState!=Player.STATE_READY||recoveringEnd)return
        if(player.currentMediaItemIndex!=pending.index||player.currentMediaItem?.mediaId!=pending.id){
            recovery=null;return
        }
        recovery=null
        if(player.duration>pending.target+250L&&kotlin.math.abs(player.currentPosition-pending.target)<=2500L){
            if(pending.resume)player.play()
        }else{
            player.pause()
            playbackIssue("Original audio could not resume at the saved position. Playback stopped instead of restarting.")
        }
    }
    // Account-aware listening history must live with the playback service,
    // not only the activity. Background playback still gets counted.
    private val scrobbleScope=CoroutineScope(SupervisorJob()+Dispatchers.IO)
    private var activeSongId:String?=null
    private var activeDurationMs:Long=0L
    private var listenedMs:Long=0L
    private var lastClockMs=0L
    private var wasPlaying=false
    private var counted=false
    private var failed=false
    private val progressHandler=Handler(Looper.getMainLooper())
    private val listenTick=object:Runnable{
        override fun run(){
            sampleClock()
            recordIfQualified()
            val deadline=getSharedPreferences("jobbi-playback-timer",Context.MODE_PRIVATE)
                .getLong("pause-at",0L)
            if(deadline>0 && System.currentTimeMillis()>=deadline){
                playback?.pause()
                getSharedPreferences("jobbi-playback-timer",Context.MODE_PRIVATE)
                    .edit().remove("pause-at").apply()
            }
            progressHandler.postDelayed(this,5000L)
        }
    }

    private fun sampleClock(){
        val now=SystemClock.elapsedRealtime()
        if(wasPlaying&&lastClockMs>0L)
            listenedMs+=(now-lastClockMs).coerceIn(0L,10L*60L*1000L)
        lastClockMs=now
    }
    private fun recordIfQualified(){
        val songId=activeSongId?.takeIf{it.isNotBlank()}?:return
        if(counted||failed)return
        if(!isQualifiedListen(activeDurationMs,listenedMs))return
        counted=true
        val offset=-TimeZone.getDefault().getOffset(System.currentTimeMillis())/60000
        scrobbleScope.launch {
            runCatching {
                JobbiApi.post("/api/scrobble",JSONObject().put("id",songId)
                    .put("source","android").put("timezoneOffsetMinutes",offset))
            }
            // Offline play is local and no session can submit this event. It
            // never blocks playback, and errors aren't mistaken for song errors.
        }
    }
    private fun listenTo(player:ExoPlayer) {
        player.addListener(object:Player.Listener {
            override fun onIsPlayingChanged(isPlaying:Boolean){
                sampleClock()
                recordIfQualified()
                wasPlaying=isPlaying
            }
            override fun onEvents(player:Player,events:Player.Events){
                if(player.duration>0&&player.duration!=androidx.media3.common.C.TIME_UNSET)
                    activeDurationMs=maxOf(activeDurationMs,player.duration+TranscodeSeekOffset.millis(player.currentMediaItem))
                confirmRecovery(this@MusicPlaybackService.playback ?: return)
            }
            override fun onAudioSessionIdChanged(audioSessionId:Int){equalizer?.attach(audioSessionId)}
            override fun onPositionDiscontinuity(oldPosition:Player.PositionInfo,newPosition:Player.PositionInfo,reason:Int){
                if(reason==Player.DISCONTINUITY_REASON_AUTO_TRANSITION){
                    val old=oldPosition.mediaItem?:return
                    val expected=maxOf(old.mediaMetadata.durationMs?:0L,
                        if(old.mediaId==activeSongId)activeDurationMs else 0L)
                    recoverEarlyEnd(player,old,oldPosition.mediaItemIndex,
                        oldPosition.positionMs.coerceAtLeast(0L)+TranscodeSeekOffset.millis(old),expected)
                }else if(reason==Player.DISCONTINUITY_REASON_SEEK && !recoveringEnd && recovery!=null &&
                    newPosition.mediaItemIndex!=recovery?.index){
                    recovery=null
                }
            }
            override fun onMediaItemTransition(mediaItem:MediaItem?,reason:Int){
                sampleClock()
                // Manual skip and queue changes also count if the old song has
                // already reached the qualified-play threshold.
                recordIfQualified()
                activeSongId=mediaItem?.mediaId?.takeIf{it.isNotBlank()}
                publishCurrentArtwork(mediaItem)
                publishFavorite(activeSongId)
                // A Subsonic stream may not expose duration via HTTP. Use
                // the catalog's actual track length until ExoPlayer reports it.
                activeDurationMs=mediaItem?.mediaMetadata?.durationMs ?: 0L
                listenedMs=0L
                lastClockMs=SystemClock.elapsedRealtime()
                wasPlaying=player.isPlaying
                counted=false
                failed=false
            }
            override fun onPlaybackStateChanged(playbackState:Int){
                sampleClock()
                if(playbackState==Player.STATE_ENDED){
                    recordIfQualified()
                    val item=player.currentMediaItem ?: return
                    recoverEarlyEnd(player,item,player.currentMediaItemIndex,
                        player.currentPosition.coerceAtLeast(0L)+TranscodeSeekOffset.millis(item),
                        maxOf(activeDurationMs,item.mediaMetadata.durationMs?:0L))
                }
                if(playbackState==Player.STATE_READY)confirmRecovery(player)
            }
            override fun onPlayerError(error:androidx.media3.common.PlaybackException){
                sampleClock()
                failed=true
                if(recovery!=null){recovery=null;playbackIssue("The original audio stream could not be resumed.");return}
                val item=player.currentMediaItem?:return
                recoverEarlyEnd(player,item,player.currentMediaItemIndex,
                    player.currentPosition.coerceAtLeast(0L)+TranscodeSeekOffset.millis(item),
                    maxOf(activeDurationMs,item.mediaMetadata.durationMs?:0L))
            }
        })
    }

    /**
     * Lock-screen, Android media controls and Samsung Now Bar cannot access
     * artwork behind our app's HttpOnly NAS cookie. Embed compressed artwork
     * in the current Media3 metadata without changing the playing stream.
     */
    private fun publishCurrentArtwork(item:MediaItem?) {
        artworkJob?.cancel()
        val uri=item?.mediaMetadata?.artworkUri ?: return
        if(item.mediaMetadata.artworkData != null)return
        val remote=CarArtworkProvider.originalUri(uri) ?: uri
        val songId=item.mediaId
        artworkJob=artworkScope.launch {
            val art=systemArtwork.get(remote) ?: return@launch
            val player=playback ?: return@launch
            val index=player.currentMediaItemIndex
            if(index<0 || player.currentMediaItem?.mediaId!=songId)return@launch
            val playing=player.currentMediaItem ?: return@launch
            if(playing.mediaMetadata.artworkData!=null)return@launch
            val metadata=playing.mediaMetadata.buildUpon()
                .setArtworkData(art,MediaMetadata.PICTURE_TYPE_FRONT_COVER)
                .build()
            // Keep the URI and timeline unchanged so playback isn't restarted.
            player.replaceMediaItem(index,
                playing.buildUpon().setMediaMetadata(metadata).build())
        }
    }

    /**
     * Android Auto can launch MediaLibraryService without ever opening the
     * phone activity. Restore the last verified, Keystore-encrypted identity
     * here so the car Home is not stuck on "open the phone to sign in" after
     * each reboot. Never store new secrets or expose cross-account downloads.
     */
    private fun restoreCarLibraryAccount() {
        if(JobbiApi.username.isNotBlank())return
        scrobbleScope.launch {
            val remembered=runCatching {
                SecureLoginStorage.load(this@MusicPlaybackService)
            }.getOrNull() ?:return@launch
            if(JobbiApi.username.isNotBlank())return@launch
            runCatching {
                JobbiApi.changeServer(this@MusicPlaybackService,remembered.server)
            }.getOrElse{return@launch}

            val saved=runCatching {
                JobbiDownloads.downloadedSongs(this@MusicPlaybackService,
                    remembered.username,remembered.server)
            }.getOrDefault(emptyList())

            // Local music becomes available immediately when the NAS is
            // offline, without requiring the user to unlock the phone.
            if(saved.isNotEmpty()) {
                JobbiApi.useOfflineIdentity(remembered.username)
                artworkScope.launch {
                    session?.notifyChildrenChanged(AndroidAutoLibrary.ROOT,4,null)
                }
            }
            if(OfflineNetwork.isOnline(this@MusicPlaybackService)) {
                try {
                    JobbiApi.login(remembered.username,remembered.password)
                    artworkScope.launch {
                        session?.notifyChildrenChanged(AndroidAutoLibrary.ROOT,9,null)
                    }
                } catch (_:Exception) {
                    // Do not clear verified downloaded music on a DNS error,
                    // expired server or temporary outage. User can reconnect
                    // when online; remote APIs remain inaccessible without CSRF.
                }
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        if(JobbiApi.username.isBlank())JobbiApi.configure(this)
        carLibrary=AndroidAutoLibrary(this)
        val http = OkHttpDataSource.Factory(JobbiApi.client)
        val mediaSource = DefaultMediaSourceFactory(this)
            .setDataSourceFactory(DefaultDataSource.Factory(this, http))
        val player = ExoPlayer.Builder(this)
            .setMediaSourceFactory(mediaSource)
            .build()
        playback=player
        equalizer=NativeEqualizer(this,player).also{it.attach(player.audioSessionId)}
        player.setHandleAudioBecomingNoisy(true)
        player.setAudioAttributes(AudioAttributes.DEFAULT, true)
        player.repeatMode = Player.REPEAT_MODE_OFF
        listenTo(player)
        progressHandler.postDelayed(listenTick,5000L)
        val launch=PendingIntent.getActivity(this,0,
            Intent(this, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        session = MediaLibraryService.MediaLibrarySession.Builder(
            this, SystemTimelinePlayer(player),
            CarMediaSessionCallback(carLibrary,artworkScope))
            .setSessionActivity(launch)
            .setMediaButtonPreferences(SystemMediaControls.transportButtons())
            .build()
        artworkScope.launch { FavoriteChanges.updates.collect{(id,hearted)->if(id==activeSongId){favoriteJob?.cancel();session?.setMediaButtonPreferences(SystemMediaControls.transportButtons(hearted))}} }
        restoreCarLibraryAccount()
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaLibraryService.MediaLibrarySession? = session

    override fun onDestroy() {
        progressHandler.removeCallbacks(listenTick)
        artworkJob?.cancel()
        favoriteJob?.cancel()
        artworkScope.cancel()
        scrobbleScope.cancel()
        equalizer?.release();equalizer=null
        recovery=null
        session?.run { player.release(); release() }
        session = null
        playback = null
        super.onDestroy()
    }
}

class NativePlayer(private val context: Context) {
    var controller by mutableStateOf<MediaController?>(null)
        private set
    var playing by mutableStateOf(false)
        private set
    var active by mutableStateOf<Song?>(null)
        private set
    var position by mutableLongStateOf(0L)
        private set
    var duration by mutableLongStateOf(0L)
        private set
    var hasPrevious by mutableStateOf(false)
        private set
    var hasNext by mutableStateOf(false)
        private set
    var error by mutableStateOf("")
        private set
    var queue by mutableStateOf<List<Song>>(emptyList())
        private set
    var currentIndex by mutableIntStateOf(-1)
        private set
    var shuffleEnabled by mutableStateOf(false)
        private set
    var repeatMode by mutableIntStateOf(Player.REPEAT_MODE_OFF)
        private set
    var sleepUntil by mutableLongStateOf(0L)
        private set
    private val songIndex=mutableMapOf<String,Song>()
    private fun timerPrefs()=context.getSharedPreferences("jobbi-playback-timer",Context.MODE_PRIVATE)

    private var visualParityFixture = false
    fun installVisualParityFixture(song:Song) {
        check(BuildConfig.DEBUG) { "Visual parity preview unavailable in releases" }
        visualParityFixture=true
        queue=listOf(song)
        active=song
        currentIndex=0
        playing=false
        position=45_000L
        duration=song.duration*1_000L
        hasPrevious=false
        hasNext=false
    }
    private var pending: Pair<List<Song>,Int>? = null
    private var future: ListenableFuture<MediaController>? = null
    private var listener: Player.Listener? = null

    fun connect() {
        if (future != null) return
        val token = SessionToken(context, ComponentName(context, MusicPlaybackService::class.java))
        val handle = MediaController.Builder(context, token).buildAsync()
        future = handle
        handle.addListener({
            try {
                val mediaController = handle.get()
                controller = mediaController
                val sync = object : Player.Listener {
                    override fun onEvents(player: Player, events: Player.Events) { syncFromPlayer(player) }
                    override fun onPlayerError(error: androidx.media3.common.PlaybackException) {
                        this@NativePlayer.error = error.localizedMessage ?: "Audio playback failed"
                    }
                }
                listener = sync
                mediaController.addListener(sync)
                syncFromPlayer(mediaController)
                pending?.let { (items, index) -> pending = null; play(items, index) }
            } catch (e: Exception) {
                error = "Cannot connect to native audio service: ${e.message}"
            }
        }, ContextCompat.getMainExecutor(context))
    }

    private fun syncFromPlayer(player: Player) {
        if(visualParityFixture)return // Never replace deterministic screenshot state.
        playing = player.isPlaying
        val index = player.currentMediaItemIndex
        val actual=(0 until player.mediaItemCount).map{n->
            val item=player.getMediaItemAt(n)
            songIndex[item.mediaId] ?: Song(
                id=item.mediaId,
                title=item.mediaMetadata.title?.toString() ?: "Unknown track",
                artist=item.mediaMetadata.artist?.toString() ?: "Unknown artist",
                album=item.mediaMetadata.albumTitle?.toString() ?: "",
                cover=null,duration=0L
            ).also{songIndex[item.mediaId]=it}
        }
        if(queue!=actual)queue=actual
        currentIndex=index
        val song=queue.getOrNull(index)
        active = song
        // The explicit upcoming-order shuffle is separate from Media3's
        // random traversal, so Play Next always remains the next song.
        repeatMode=player.repeatMode
        val catalog=maxOf(song?.duration?.times(1000L)?:0L,
            player.currentMediaItem?.mediaMetadata?.durationMs?:0L)
        duration=maxOf(catalog,if(player.duration>0&&player.duration!=androidx.media3.common.C.TIME_UNSET)player.duration else 0L)
        context.getSharedPreferences("jobbi-playback-recovery",Context.MODE_PRIVATE)
            .getString("issue",null)?.let{error=it}
        position = player.currentPosition.coerceAtLeast(0)
        // Restarting the current song also counts as a previous action when
        // the stream is seekable, even at the first track of a playlist.
        hasPrevious = player.hasPreviousMediaItem() ||
            (player.isCurrentMediaItemSeekable &&
                player.isCommandAvailable(Player.COMMAND_SEEK_TO_PREVIOUS))
        hasNext = player.hasNextMediaItem()
    }

    fun tick() {
        if(visualParityFixture)return
        controller?.let { syncFromPlayer(it) }
        sleepUntil=timerPrefs().getLong("pause-at",0L)
    }

    private fun mediaItem(song:Song):MediaItem {
        songIndex[song.id]=song
        val metadata=MediaMetadata.Builder()
            .setTitle(song.title)
            .setArtist(song.artist)
            .setAlbumTitle(song.album)
            .setDurationMs(SystemMediaControls.durationMillis(song.duration))
            .setArtworkUri(CarArtworkProvider.localUri(
                context, JobbiApi.coverUrl(song.cover)?.let(Uri::parse)))
            .build()
        return MediaItem.Builder()
            .setMediaId(song.id)
            .setUri(JobbiDownloads.playableUri(context,JobbiApi.username,
                JobbiApi.serverUrl(),song.id) ?: Uri.parse(JobbiApi.streamUrl(song.id)))
            .setMediaMetadata(metadata)
            .build()
    }

    fun play(songs: List<Song>, start: Int = 0) {
        if (songs.isEmpty()) return
        val chosen = start.coerceIn(0, songs.lastIndex)
        val ordered = if(shuffleEnabled)
            songs.take(chosen+1)+songs.drop(chosen+1).shuffled()
            else songs
        queue = ordered
        val c = controller
        if (c == null) { pending = ordered to chosen; connect(); return }
        val items = ordered.map(::mediaItem)
        error = ""
        context.getSharedPreferences("jobbi-playback-recovery",Context.MODE_PRIVATE).edit().remove("issue").apply()
        c.setMediaItems(items,chosen,0)
        c.prepare()
        c.play()
        syncFromPlayer(c)
    }

    fun playNext(song:Song){
        if(song.id.isBlank())return
        val c=controller
        if(c==null){
            val waiting=pending
            if(waiting!=null){
                val at=(waiting.second+1).coerceIn(0,waiting.first.size)
                val modified=waiting.first.toMutableList().apply{add(at,song)}
                pending=modified to waiting.second
                queue=modified
            }else play(listOf(song))
            return
        }
        if(c.mediaItemCount==0){play(listOf(song));return}
        c.addMediaItem(UpcomingQueuePolicy.nextInsertIndex(c.currentMediaItemIndex,c.mediaItemCount),
            mediaItem(song))
        syncFromPlayer(c)
    }
    fun addToQueue(song:Song){
        if(song.id.isBlank())return
        val c=controller
        if(c==null){
            val waiting=pending
            if(waiting!=null){
                val modified=waiting.first+song
                pending=modified to waiting.second
                queue=modified
            }else play(listOf(song))
            return
        }
        if(c.mediaItemCount==0){play(listOf(song));return}
        c.addMediaItem(mediaItem(song))
        syncFromPlayer(c)
    }
    fun moveUpcoming(from:Int,to:Int){
        val c=controller?:return
        if(!UpcomingQueuePolicy.canMove(c.currentMediaItemIndex,c.mediaItemCount,from,to))return
        c.moveMediaItem(from,to)
        syncFromPlayer(c)
    }
    fun removeUpcoming(index:Int){
        val c=controller?:return
        if(!UpcomingQueuePolicy.canRemove(c.currentMediaItemIndex,c.mediaItemCount,index))return
        c.removeMediaItem(index)
        syncFromPlayer(c)
    }
    fun clearUpcoming(){
        val c=controller?:return
        val start=c.currentMediaItemIndex+1
        if(start>=0&&start<c.mediaItemCount)c.removeMediaItems(start,c.mediaItemCount)
        syncFromPlayer(c)
    }
    fun jumpTo(index:Int){
        val c=controller?:return
        if(index<0||index>=c.mediaItemCount)return
        c.seekTo(index,0L)
        c.play()
        syncFromPlayer(c)
    }
    fun toggleShuffle(){
        val c=controller?:return
        if(!shuffleEnabled){
            val start=c.currentMediaItemIndex+1
            if(start>=0&&start<c.mediaItemCount){
                val upcoming=(start until c.mediaItemCount).map(c::getMediaItemAt).shuffled()
                c.removeMediaItems(start,c.mediaItemCount)
                c.addMediaItems(start,upcoming)
            }
        }
        // Shuffle acts on the upcoming list, without hiding manually enqueued
        // Play Next tracks behind Media3's randomized traversal.
        shuffleEnabled=!shuffleEnabled
        c.shuffleModeEnabled=false
        syncFromPlayer(c)
    }
    fun cycleRepeat(){
        val c=controller?:return
        c.repeatMode=when(c.repeatMode){
            Player.REPEAT_MODE_OFF->Player.REPEAT_MODE_ALL
            Player.REPEAT_MODE_ALL->Player.REPEAT_MODE_ONE
            else->Player.REPEAT_MODE_OFF
        }
        syncFromPlayer(c)
    }
    fun setSleepTimer(minutes:Int){
        val deadline=if(minutes>0)System.currentTimeMillis()+minutes*60_000L else 0L
        if(deadline>0)timerPrefs().edit().putLong("pause-at",deadline).apply()
        else timerPrefs().edit().remove("pause-at").apply()
        sleepUntil=deadline
    }
    fun toggle() {
        controller?.let { if(it.isPlaying) it.pause() else {it.prepare();it.play()} }
    }
    fun next() {
        controller?.let { if(it.hasNextMediaItem())it.seekToNextMediaItem() }
    }
    fun previous() {
        controller?.let {
            if (it.isCommandAvailable(Player.COMMAND_SEEK_TO_PREVIOUS)) {
                it.seekToPrevious()
            } else if (it.hasPreviousMediaItem()) {
                it.seekToPreviousMediaItem()
            }
        }
    }
    fun seek(ms: Long) {
        val target = ms.coerceIn(0L,duration.coerceAtLeast(0L))
        if(visualParityFixture){
            // Instrumentation must verify the same timestamp selected by
            // touch without seeking a real user's music library.
            position=target
            return
        }
        val c=controller
        if(c==null){
            error="Music playback is still connecting. Try seeking again."
            return
        }
        val current=c.currentMediaItem
        val baseOffset=TranscodeSeekOffset.millis(current)
        val directSeekable=c.isCommandAvailable(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM)
        if(directSeekable && target>=baseOffset){
            // Normal Range/file seek (or a seek inside an already-offset
            // transcode). The session wrapper converts absolute to relative.
            error=""
            position=target
            c.seekTo(target)
            return
        }
        // Navidrome's first uncached transcoding stream may have no Range
        // support. OpenSubsonic transcodeOffset can restart its audio at an
        // arbitrary time without silently switching to expensive original
        // FLAC streams. Preserve the selected bitrate and the whole queue.
        val uri=current?.localConfiguration?.uri
        val quality=runCatching{uri?.getQueryParameter("quality")}.getOrNull()
            ?:JobbiApi.quality
        if(current==null||uri?.scheme!="https"||
            !c.isCommandAvailable(Player.COMMAND_CHANGE_MEDIA_ITEMS)||
            quality=="original"){
            error="This stream is not seekable yet. Try again after buffering or download the song for offline seeking."
            return
        }
        val index=c.currentMediaItemIndex
        if(index<0){
            error="The selected recording is not ready to seek."
            return
        }
        val wasPlaying=c.playWhenReady
        val resumed=TranscodeSeekOffset.withTimeOffset(current,quality,target)
        error=""
        position=target
        c.replaceMediaItem(index,resumed)
        // The new URI begins at the requested time. Seek to zero relative to
        // the *new* stream; the system timeline reports the absolute offset.
        c.seekTo(index,0L)
        c.prepare()
        if(wasPlaying)c.play()
    }
    fun shuffle(enabled: Boolean) { controller?.shuffleModeEnabled=enabled }
    fun repeat(mode: Int) { controller?.repeatMode=mode }
    fun stop() {
        setSleepTimer(0)
        pending = null
        controller?.stop()
        controller?.clearMediaItems()
        queue = emptyList()
        songIndex.clear()
        currentIndex = -1
        active = null
        playing = false
    }
    fun disconnect() {
        listener?.let { listener -> controller?.removeListener(listener) }
        controller?.release()
        future?.let(MediaController::releaseFuture)
        controller = null
        future = null
    }
}
