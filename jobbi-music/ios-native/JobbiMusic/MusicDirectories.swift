import SwiftUI

struct MusicPlaylistDirectory: View {
    @EnvironmentObject private var library: MusicLibrary
    @EnvironmentObject private var offline: OfflineLibrary
    @State private var query = ""
    @State private var playlistToClear: MusicPlaylist?

    var body: some View {
        List {
            Group {
            ForEach(library.playlists.filter {
                query.isEmpty || $0.name.localizedStandardContains(query)
            }) { playlist in
                NavigationLink {
                    CollectionView(kind: .playlist, id: playlist.id)
                } label: {
                    HStack(spacing: 12) {
                        PlaylistThumbnail(id: playlist.id, size: 54)
                        VStack(alignment: .leading, spacing: 3) {
                            Text(playlist.name)
                                .font(.body.weight(.medium))
                            Text("\(playlist.songCount ?? 0) songs")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    }
                    .padding(.vertical, 2)
                }
                .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                    if offline.hasPlaylistDownloads(playlist.id) {
                        Button(role: .destructive) { playlistToClear = playlist } label: {
                            Label("Remove downloads", systemImage: "trash")
                        }
                        .disabled(offline.isBatchDownloading)
                    }
                }
            }
            }.listRowBackground(Color.clear)
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .background { MusicGlassBackground() }
        .navigationTitle("Playlists")
        .searchable(text: $query, prompt: "Find a playlist")
        .confirmationDialog("Remove offline playlist downloads?",
                            isPresented: Binding(get: { playlistToClear != nil },
                                                 set: { if !$0 { playlistToClear = nil } })) {
            Button("Remove from iPhone", role: .destructive) {
                if let playlistToClear {
                    offline.removePlaylistDownloads(playlistToClear.id)
                }
                playlistToClear = nil
            }
        } message: {
            Text("This leaves the playlist and all music files on your NAS unchanged.")
        }
    }
}

struct MusicAlbumDirectory: View {
    @EnvironmentObject private var library: MusicLibrary
    @State private var query = ""

    var body: some View {
        List {
            Group {
            ForEach(library.albums.filter {
                query.isEmpty || $0.name.localizedStandardContains(query) ||
                    ($0.artist?.localizedStandardContains(query) ?? false)
            }) { album in
                NavigationLink {
                    CollectionView(kind: .album, id: album.id)
                } label: {
                    HStack(spacing: 12) {
                        CoverArt(art: album.coverArt, size: 54, cornerRadius: 8)
                        VStack(alignment: .leading, spacing: 3) {
                            Text(album.name).font(.body.weight(.medium)).lineLimit(1)
                            Text(album.artist ?? "Unknown Artist")
                                .font(.caption).foregroundStyle(.secondary)
                        }
                    }
                    .padding(.vertical, 2)
                }
            }
            }.listRowBackground(Color.clear)
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .background { MusicGlassBackground() }
        .navigationTitle("Albums")
        .searchable(text: $query, prompt: "Albums and artists")
    }
}

struct MusicDirectoryArtist: Decodable, Identifiable {
    let id: String
    let name: String
    let coverArt: String?
}
struct MusicDirectoryArtists: Decodable {
    let artists: [MusicDirectoryArtist]
}
struct MusicDirectoryArtistDetail: Decodable {
    let id: String
    let name: String
    let album: [MusicAlbum]?
    var song: [Song]?
    var coverArt: String? = nil
    var nextOffset: Int? = nil
}

struct MusicArtistDirectory: View {
    @EnvironmentObject private var api: JobbiAPI
    @State private var artists: [MusicDirectoryArtist] = []
    @State private var query = ""
    @State private var error: String?

    var body: some View {
        List {
            Group {
            if let error {
                Text(error).font(.footnote).foregroundStyle(.secondary)
            }
            ForEach(artists.filter {
                query.isEmpty || $0.name.localizedStandardContains(query)
            }) { artist in
                NavigationLink {
                    MusicArtistDetailView(id: artist.id, initialArtwork: artist.coverArt)
                } label: {
                    HStack(spacing: 12) {
                        CoverArt(art: artist.coverArt, size: 54, cornerRadius: 27)
                        Text(artist.name).font(.body.weight(.medium))
                    }
                    .padding(.vertical, 3)
                }
            }
            }.listRowBackground(Color.clear)
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .background { MusicGlassBackground() }
        .navigationTitle("Artists")
        .searchable(text: $query, prompt: "Find an artist")
        .task {
            do {
                let data: MusicDirectoryArtists = try await api.get("/api/library/artists")
                artists = data.artists.sorted {
                    $0.name.localizedStandardCompare($1.name) == .orderedAscending
                }
            } catch {
                self.error = error.localizedDescription
            }
        }
    }
}

struct MusicArtistDetailView: View {
    @EnvironmentObject private var api: JobbiAPI
    @EnvironmentObject private var player: MusicPlayer
    @EnvironmentObject private var library: MusicLibrary
    @EnvironmentObject private var offline: OfflineLibrary
    let id: String
    var initialArtwork: String? = nil
    @State private var detail: MusicDirectoryArtistDetail?
    @State private var playlistSongs: Set<String> = []
    @State private var loadingMore = false
    @State private var error: String?

    var body: some View {
        List {
            Group {
            if let detail {
                Section {
                    Group {
                    VStack(spacing: 16) {
                        if let art = initialArtwork ?? detail.coverArt, !art.isEmpty {
                            CoverArt(art: art, size: 150, cornerRadius: 75).clipShape(Circle())
                        } else {
                            MusicListArtwork(symbol: "music.mic", size: 150).clipShape(Circle())
                        }
                        Text(detail.name).font(.largeTitle.bold())
                        MusicPlaybackActions(play: {
                            player.play(detail.song ?? [])
                        }, shuffle: {
                            player.shuffled = true
                            player.play(detail.song ?? [])
                        }, disabled: (detail.song ?? []).isEmpty)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 18)
                    .listRowBackground(Color.clear)
                    }.listRowBackground(Color.clear)
                }.listRowBackground(Color.clear)
                if !(detail.album ?? []).isEmpty {
                    Section("Albums") {
                        Group {
                        ForEach(detail.album ?? []) { album in
                            NavigationLink {
                                CollectionView(kind: .album, id: album.id)
                            } label: {
                                HStack(spacing: 12) {
                                    CoverArt(art: album.coverArt, size: 54, cornerRadius: 8)
                                    Text(album.name)
                                }
                            }
                        }
                        }.listRowBackground(Color.clear)
                    }.listRowBackground(Color.clear)
                }
                if !(detail.song ?? []).isEmpty {
                    Section("Songs") {
                        Group {
                        ForEach(Array((detail.song ?? []).enumerated()), id: \.offset) { index, song in
                            VStack(alignment: .leading, spacing: 3) {
                                SongRow(song: song, queue: detail.song ?? [], index: index)
                                if playlistSongs.contains(song.id) { Label("In your playlists", systemImage: "music.note.list").font(.caption2).foregroundStyle(.secondary) }
                                if song.downloadedByYou == true { Label("Added to NAS by you", systemImage: "externaldrive.badge.plus").font(.caption2).foregroundStyle(.secondary) }
                            }
                        }
                        }.listRowBackground(Color.clear)
                    }.listRowBackground(Color.clear)
                }
                if loadingMore { ProgressView("Loading more albums…") }
                if let error { Text(error).font(.footnote).foregroundStyle(.red) }
                if detail.nextOffset != nil && !loadingMore { Button("Load remaining songs") { Task { await loadRemaining() } } }
            } else if let error {
                ContentUnavailableView("Artist unavailable", systemImage: "music.mic",
                    description: Text(error))
            } else {
                ProgressView("Loading artist…")
            }
            }.listRowBackground(Color.clear)
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .background { MusicGlassBackground() }
        .navigationTitle(detail?.name ?? "Artist")
        .task(id: id) {
            do {
                detail = try await api.get("/api/artists/" + JobbiAPI.encode(id))
                await loadRemaining()
                for playlist in library.playlists where playlist.owner == nil || playlist.owner == api.user?.username {
                    if let collection: CollectionDetail = try? await api.get("/api/playlists/" + JobbiAPI.encode(playlist.id)) { playlistSongs.formUnion(collection.tracks.map(\.id)) }
                }
            } catch {
                self.error = error.localizedDescription
            }
        }
    }
    private func loadRemaining() async {
        loadingMore = true; defer { loadingMore = false }
        error = nil
        while let offset = detail?.nextOffset {
            do {
                let next: MusicDirectoryArtistDetail = try await api.get("/api/artists/" + JobbiAPI.encode(id) + "?offset=" + String(offset))
                var seen = Set((detail?.song ?? []).map(\.id))
                detail?.song = (detail?.song ?? []) + (next.song ?? []).filter { seen.insert($0.id).inserted }
                detail?.nextOffset = next.nextOffset
                if offset == next.nextOffset { break }
            } catch { self.error = error.localizedDescription; break }
        }
    }
}
