import XCTest
@testable import JobbiMusic
final class EqualizerAndEndingTests: XCTestCase {
    @MainActor func testPresetAndEarlyEnd() {
        XCTAssertTrue(MusicEqualizer.presets.allSatisfy{$0.1.count==5})
        XCTAssertEqual(MusicEqualizer(enabled:true,gains:[-99,1,2,3,99]).normalized().gains,[-12,1,2,3,12])
        XCTAssertEqual(MusicEqualizer().preset,"Flat")
        XCTAssertTrue(MusicPlayer.endedTooEarly(at:240,catalog:260,decoded:240))
        XCTAssertFalse(MusicPlayer.endedTooEarly(at:258,catalog:260,decoded:260))
    }
}
