import SwiftUI

struct PlaylistMosaic: View {
    @EnvironmentObject private var api: JobbiAPI
    let artworks: [String?]
    let size: CGFloat
    var customPath: String? = nil
    private var mosaic: some View {
        let tiles = Array(artworks.prefix(4))
        return Group {
            if tiles.count <= 1 { CoverArt(art: tiles.first ?? nil, size: size, cornerRadius: 0) }
            else {
                VStack(spacing: 0) {
                    ForEach(0..<2) { row in
                        HStack(spacing: 0) {
                            ForEach(0..<2) { col in
                                let index = row * 2 + col
                                CoverArt(art: index < tiles.count ? tiles[index] : nil, size: size / 2, cornerRadius: 0)
                            }
                        }
                    }
                }
            }
        }
    }
    var body: some View {
        Group {
            if let customPath {
                AsyncImage(url: api.url(customPath)) { phase in
                    if let image = phase.image { image.resizable().scaledToFill() } else { mosaic }
                }
            } else { mosaic }
        }.frame(width: size, height: size).clipShape(RoundedRectangle(cornerRadius: size > 100 ? 12 : 8))
    }
}
struct PlaylistThumbnail: View {
    @EnvironmentObject private var api: JobbiAPI
    let id: String
    let size: CGFloat
    @State private var artworks: [String?] = []
    var body: some View {
        PlaylistMosaic(artworks: artworks, size: size, customPath: "/api/artwork/playlist/" + JobbiAPI.encode(id))
            .task(id: id) {
                if let detail: CollectionDetail = try? await api.get("/api/playlists/" + JobbiAPI.encode(id)) {
                    artworks = Array(detail.tracks.prefix(4)).map(\.coverArt)
                }
            }
    }
}

struct SocialPlaylistThumbnail: View {
    @EnvironmentObject private var api: JobbiAPI
    let id: String
    let size: CGFloat
    @State private var artworks: [String?] = []
    var body: some View {
        PlaylistMosaic(artworks: artworks, size: size)
            .task(id: id) {
                if let detail: SocialPlaylistDetail = try? await api.get("/api/social/playlists/" + JobbiAPI.encode(id)) {
                    artworks = Array((detail.tracks ?? []).prefix(4)).map { $0.song.coverArt }
                }
            }
    }
}
