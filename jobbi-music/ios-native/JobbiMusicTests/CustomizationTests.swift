import XCTest
@testable import JobbiMusic

final class CustomizationTests: XCTestCase {
    func testTabConfigurationRejectsDuplicatesAndEmptySelection() {
        XCTAssertEqual(MusicTab.parse("home,home,garbage,favorites,search,artists,albums,community"), [.home,.favorites,.search,.artists,.albums])
        XCTAssertEqual(MusicTab.parse("garbage"), [.library])
    }
    func testPerSongLyricPreferences() {
        let key = UUID().uuidString
        defer { UserDefaults.standard.removeObject(forKey: "jobbi.lyrics." + key) }
        SongLyricsSettings(offset: -3, staticMode: true).save(key: key)
        XCTAssertEqual(SongLyricsSettings.read(key: key).offset, -3)
        XCTAssertTrue(SongLyricsSettings.read(key: key).staticMode)
        XCTAssertEqual(SongLyricsSettings.read(key: key + "-other").offset, 0)
    }
    func testArtistSearchDecodesAndSongArtistIdSurvives() throws {
        let result = try JSONDecoder().decode(SearchResponse.self, from: Data(#"{"artist":[{"id":"a1","name":"Artist"}],"song":[{"id":"s1","title":"Song","artist":"Artist","artistId":"a1"}]}"#.utf8))
        XCTAssertEqual(result.artist?.first?.id, "a1")
        XCTAssertEqual(result.song?.first?.artistId, "a1")
    }
    func testBlendContributorMetadata() throws {
        let track = try JSONDecoder().decode(SocialTrack.self, from: Data(#"{"id":"1","track_id":"song","title":"Track","coverArt":"cover","added_by":"alice"}"#.utf8))
        XCTAssertEqual(track.song.coverArt, "cover")
        XCTAssertEqual(track.added_by, "alice")
    }
}
