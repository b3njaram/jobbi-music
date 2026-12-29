package com.jobbisoft.music.nativeplayer

import android.content.Context
import android.content.SharedPreferences
import android.media.audiofx.Equalizer
import androidx.media3.exoplayer.ExoPlayer
import kotlin.math.ln
import kotlin.math.pow
import kotlin.math.roundToInt

internal object EqualizerPresets {
    val centers = listOf(60,230,910,3600,14000)
    val modes = linkedMapOf(
        "Flat" to listOf(0,0,0,0,0), "Bass Boost" to listOf(6,3,0,0,0),
        "Bass Reducer" to listOf(-6,-3,0,0,0), "Treble Boost" to listOf(0,0,0,3,6),
        "Vocal Boost" to listOf(-3,-1,4,4,1), "Pop" to listOf(-1,2,4,2,-1),
        "Rock" to listOf(4,2,-2,2,4), "Hip-Hop" to listOf(5,3,0,1,3),
        "Electronic" to listOf(5,2,0,2,5), "Jazz" to listOf(3,1,0,2,3),
        "Classical" to listOf(3,0,-1,1,3), "Acoustic" to listOf(3,1,1,3,2),
        "Late Night" to listOf(-3,-1,2,1,-3))
    // Audio effects expose device-specific center frequencies. Interpolate in
    // logarithmic frequency space instead of assuming every device has five bands.
    fun gainAt(frequency: Double, gains:List<Int>):Double {
        if(frequency<=centers.first())return gains.first().toDouble()
        if(frequency>=centers.last())return gains.last().toDouble()
        val i=centers.indices.first{frequency<=centers[it]}
        val fraction=ln(frequency/centers[i-1])/ln(centers[i].toDouble()/centers[i-1])
        return gains[i-1]+fraction*(gains[i]-gains[i-1])
    }
}
internal data class EqualizerConfig(val enabled:Boolean=false,val gains:List<Int> = List(5){0}) {
    val preset:String get()=EqualizerPresets.modes.entries.firstOrNull{it.value==gains}?.key?:"Custom"
    fun atBand(index:Int,value:Int)=copy(enabled=true,gains=gains.mapIndexed{i,old->if(i==index)value.coerceIn(-12,12) else old})
    fun preset(name:String)=copy(enabled=true,gains=EqualizerPresets.modes[name]?:gains)
    companion object {
        fun prefs(context:Context)=context.getSharedPreferences("jobbi-equalizer-v1",Context.MODE_PRIVATE)
        fun read(prefs:SharedPreferences)=EqualizerConfig(prefs.getBoolean("enabled",false),
            List(5){prefs.getInt("band-$it",0).coerceIn(-12,12)})
        fun write(prefs:SharedPreferences,value:EqualizerConfig){
            val edit=prefs.edit().putBoolean("enabled",value.enabled)
            value.gains.forEachIndexed{i,gain->edit.putInt("band-$i",gain.coerceIn(-12,12))}
            edit.apply()
        }
    }
}
/** This effect is bound to this player's audio session, including background and offline playback. */
internal class NativeEqualizer(context:Context,private val player:ExoPlayer) {
    private val prefs=EqualizerConfig.prefs(context)
    private var effect:Equalizer?=null
    private var sessionId=0
    private val listener=SharedPreferences.OnSharedPreferenceChangeListener { _,key ->
        if(key=="enabled"||key?.startsWith("band-")==true)apply()
    }
    init { prefs.registerOnSharedPreferenceChangeListener(listener) }
    fun attach(id:Int){
        if(id==sessionId&&effect!=null)return
        effect?.release();effect=null;sessionId=id
        apply()
    }
    fun apply(){
        val config=EqualizerConfig.read(prefs)
        if(!config.enabled){
            runCatching{effect?.setEnabled(false)}
            player.volume=1f
            prefs.edit().remove("status").apply()
            return
        }
        if(sessionId<=0)return
        try {
            val eq=effect?:Equalizer(0,sessionId).also{effect=it}
            val range=eq.bandLevelRange
            var headroom=0.0
            for(i in 0 until eq.numberOfBands.toInt()){
                val band=i.toShort()
                val gain=(100*EqualizerPresets.gainAt(eq.getCenterFreq(band)/1000.0,config.gains))
                    .roundToInt().coerceIn(range[0].toInt(),range[1].toInt()).toShort()
                eq.setBandLevel(band,gain)
                headroom+=maxOf(0,gain.toInt())/100.0
            }
            player.volume=10.0.pow(-headroom/20.0).toFloat().coerceIn(0f,1f)
            check(eq.setEnabled(true)==android.media.audiofx.AudioEffect.SUCCESS) { "Audio effect activation failed" }
            prefs.edit().remove("status").apply()
        }catch(e:Exception){
            runCatching{effect?.release()};effect=null;player.volume=1f
            prefs.edit().putString("status","Equalizer is unavailable on this audio session. Playback is unchanged.").apply()
        }
    }
    fun release(){
        prefs.unregisterOnSharedPreferenceChangeListener(listener)
        runCatching{effect?.release()};effect=null
    }
}
internal fun Song.matchesCollection(query:String):Boolean {
    fun fold(value:String)=java.text.Normalizer.normalize(value,java.text.Normalizer.Form.NFD)
        .replace(Regex("\\p{M}+"),"").lowercase(java.util.Locale.ROOT)
    val text=fold("$title $artist $album")
    return fold(query).trim().split(Regex("\\s+")).filter{it.isNotEmpty()}.all{text.contains(it)}
}
internal fun earlyTrackEnd(positionMs:Long,expectedMs:Long):Boolean =
    expectedMs>0 && positionMs>=0 && expectedMs-positionMs>maxOf(4000L,minOf(6000L,(expectedMs*.03).toLong()))
