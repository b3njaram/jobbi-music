import XCTest
@testable import JobbiMusic

final class ArtistArtworkTests: XCTestCase {
    func testArtistDetailPreservesIndexedCover() throws {
        let json = #"{"id":"kino","name":"Кино","coverArt":"artist-kino","album":[],"song":[]}"#
        let detail = try JSONDecoder().decode(MusicDirectoryArtistDetail.self, from: Data(json.utf8))
        XCTAssertEqual(detail.coverArt, "artist-kino")
    }
    func testArtistDetailAcceptsOlderServerWithoutCover() throws {
        let json = #"{"id":"kino","name":"Кино"}"#
        let detail = try JSONDecoder().decode(MusicDirectoryArtistDetail.self, from: Data(json.utf8))
        XCTAssertNil(detail.coverArt)
    }
}
