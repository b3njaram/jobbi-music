package com.jobbisoft.music.nativeplayer

import org.junit.Assert.assertEquals
import org.junit.Test

class NativeAppearanceTest {
    @Test fun tabPreferencesPreserveOrderAndRejectDuplicates(){
        assertEquals(listOf("Search","Favorites","Library"),parseMusicTabs("Search,Favorites,Search,unknown,Library"))
    }
    @Test fun tabPreferencesCannotBeEmptyOrExceedFive(){
        assertEquals(listOf("Library"),parseMusicTabs(""))
        assertEquals(5,parseMusicTabs(musicTabNames.keys.joinToString(",")).size)
        assertEquals(defaultMusicTabs,parseMusicTabs(null))
    }
}
