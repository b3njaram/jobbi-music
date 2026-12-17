import SwiftUI

struct SongLyricsSettings: Codable {
    var offset: Int = 0
    var staticMode = false
    static func read(key: String) -> Self {
        guard let data = UserDefaults.standard.data(forKey: "jobbi.lyrics." + key), let value = try? JSONDecoder().decode(Self.self, from: data) else { return Self() }
        return value
    }
    func save(key: String) {
        if let data = try? JSONEncoder().encode(self) { UserDefaults.standard.set(data, forKey: "jobbi.lyrics." + key) }
    }
}

struct PlayerPlaylistAction: Identifiable {
    let song: Song
    let removing: Bool
    var id: String { song.id + (removing ? "-remove" : "-add") }
}
struct PlayerPlaylistEditor: View {
    @EnvironmentObject private var api: JobbiAPI
    @EnvironmentObject private var library: MusicLibrary
    @Environment(\.dismiss) private var dismiss
    let action: PlayerPlaylistAction
    @State private var playlists: [MusicPlaylist] = []
    @State private var loading = true
    @State private var error: String?
    @State private var selected: MusicPlaylist?
    @State private var changing = false
    var body: some View {
        NavigationStack {
            List {
                Group {
                if loading { ProgressView("Checking your playlists…") }
                if let error { Text(error).foregroundStyle(.red) }
                if !loading && playlists.isEmpty { Text(action.removing ? "This song is not in an accessible playlist you own." : "No editable playlists available.") }
                ForEach(playlists) { playlist in
                    Button(playlist.name) {
                        if action.removing { selected = playlist }
                        else { Task { await change(playlist) } }
                    }.disabled(changing)
                }
                }.listRowBackground(Color.clear)
            }
            .navigationTitle(action.removing ? "Remove from Playlist" : "Add to Playlist")
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
            .task {
                defer { loading = false }
                do {
                    let all: [MusicPlaylist] = try await api.get("/api/playlists")
                    for playlist in all where playlist.owner == nil || playlist.owner == api.user?.username {
                        if action.removing {
                            let detail: CollectionDetail = try await api.get("/api/playlists/" + JobbiAPI.encode(playlist.id))
                            if detail.tracks.contains(where: { $0.id == action.song.id }) { playlists.append(playlist) }
                        } else { playlists.append(playlist) }
                    }
                } catch { self.error = error.localizedDescription }
            }
            .confirmationDialog("Remove this song from \(selected?.name ?? "playlist")?", isPresented: Binding(get: { selected != nil }, set: { if !$0 { selected = nil } })) {
                Button("Remove from playlist", role: .destructive) {
                    if let playlist = selected { Task { await change(playlist) } }
                }
            } message: { Text("The recording stays on the NAS.") }
        }
    }
    private func change(_ playlist: MusicPlaylist) async {
        changing = true; defer { changing = false }
        do {
            let route = "/api/playlists/" + JobbiAPI.encode(playlist.id)
            let before: CollectionDetail = try await api.get(route)
            if action.removing {
                guard let index = before.tracks.firstIndex(where: { $0.id == action.song.id }) else { throw JobbiError.server("This playlist changed. Reopen and retry.") }
                let result: PlaylistMutation = try await api.send(route, method: "PATCH", json: ["removeIndex": index, "expectedSongId": action.song.id])
                guard result.verified == true else { throw JobbiError.server("The server could not verify playlist removal.") }
            } else {
                try await api.send(route, method: "PATCH", json: ["addSongId": action.song.id])
                let after: CollectionDetail = try await api.get(route)
                guard after.tracks.filter({ $0.id == action.song.id }).count > before.tracks.filter({ $0.id == action.song.id }).count else { throw JobbiError.server("The server did not verify an added entry.") }
            }
            await library.refresh(api: api)
            dismiss()
        } catch { self.error = error.localizedDescription }
    }
}
struct SongArtistPage: View {
    @EnvironmentObject private var api: JobbiAPI
    let song: Song
    @State private var id: String?
    @State private var artwork: String?
    @State private var error: String?
    var body: some View {
        Group {
            if let id { MusicArtistDetailView(id: id, initialArtwork: artwork) }
            else if let error { ContentUnavailableView("Artist unavailable", systemImage: "music.mic", description: Text(error)) }
            else { ProgressView("Finding artist…") }
        }.task {
            if let artistId = song.artistId, !artistId.isEmpty { id = artistId; return }
            do {
                if let indexed: Song = try? await api.get("/api/songs/" + JobbiAPI.encode(song.id)), let actual = indexed.artistId, !actual.isEmpty { id = actual; return }
                let found: SearchResponse = try await api.get("/api/search?q=" + JobbiAPI.encode(song.artist))
                let matches = (found.artist ?? []).filter { $0.name.localizedCaseInsensitiveCompare(song.artist) == .orderedSame }
                guard matches.count == 1 else { throw JobbiError.server("No unambiguous artist found. Search for the artist by name.") }
                artwork = matches[0].coverArt
                id = matches[0].id
            } catch { self.error = error.localizedDescription }
        }
    }
}
struct SongAlbumPage: View {
    let song: Song
    @EnvironmentObject private var api: JobbiAPI
    @State private var resolved: String?
    @State private var finished = false
    var body: some View {
        Group {
            if let id = song.albumId ?? resolved { CollectionView(kind: .album, id: id) }
            else if finished { ContentUnavailableView("Album unavailable", systemImage: "square.stack", description: Text("This recording has no indexed album ID.")) }
            else { ProgressView("Finding album…") }
        }.task {
            if song.albumId == nil, let indexed: Song = try? await api.get("/api/songs/" + JobbiAPI.encode(song.id)) { resolved = indexed.albumId }
            finished = true
        }
    }
}
