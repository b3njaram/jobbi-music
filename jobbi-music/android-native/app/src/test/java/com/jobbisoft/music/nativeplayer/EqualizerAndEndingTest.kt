package com.jobbisoft.music.nativeplayer

import org.junit.Assert.*
import org.junit.Test

class EqualizerAndEndingTest {
    @Test fun presetsAndInterpolation() {
        assertTrue(EqualizerPresets.modes.values.all{it.size==5 && it.all{g->g in -12..12}})
        val config=EqualizerConfig().preset("Bass Boost")
        assertTrue(config.enabled)
        assertEquals("Bass Boost",config.preset)
        assertEquals(6.0,EqualizerPresets.gainAt(60.0,config.gains),0.001)
        assertTrue(EqualizerPresets.gainAt(120.0,config.gains) in 3.0..6.0)
        assertEquals(12,config.atBand(0,99).gains[0])
    }
    @Test fun filterAndPrematureEnding() {
        val song=Song("fixture","Una canción","Example","Album",null,260)
        assertTrue(song.matchesCollection("cancion example"))
        assertFalse(song.matchesCollection("missing"))
        assertTrue(earlyTrackEnd(240_000,260_000))
        assertFalse(earlyTrackEnd(258_000,260_000))
        assertFalse(earlyTrackEnd(240_000,0))
    }
}
