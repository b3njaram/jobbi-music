import SwiftUI

/** Both iPhone and the CarPlay scene must address one authenticated playback
 queue. CarPlay may launch the app without presenting any phone UI first. */
@MainActor
final class JobbiSharedMusicServices {
    static let shared = JobbiSharedMusicServices()
    let api = JobbiAPI()
    let library = MusicLibrary()
    let player = MusicPlayer()
    let offline = OfflineLibrary()

    private init() {
        player.configure(api: api, offline: offline, library: library)
    }
}

@main
struct JobbiMusicApp: App {
    @StateObject private var api = JobbiSharedMusicServices.shared.api
    @StateObject private var library = JobbiSharedMusicServices.shared.library
    @StateObject private var player = JobbiSharedMusicServices.shared.player
    @StateObject private var offline = JobbiSharedMusicServices.shared.offline

    @AppStorage("jobbi.themeAccent") private var themeAccent = "6154EB"
    @AppStorage("jobbi.themeMode") private var themeMode = "system"

    var body: some Scene {
        WindowGroup {
            RootView(api: api, library: library, player: player, offline: offline)
                .environmentObject(api)
                .environmentObject(library)
                .environmentObject(player)
                .environmentObject(offline)
                .tint(MusicTheme.color(themeAccent))
                .preferredColorScheme(themeMode == "dark" ? .dark : themeMode == "light" ? .light : nil)
        }
    }
}

@MainActor
final class MusicLibrary: ObservableObject {
    @Published var home: HomeResponse?
    @Published var recommendations: Recommendations?
    @Published var albums: [MusicAlbum] = []
    @Published var playlists: [MusicPlaylist] = []
    @Published var favorites: [Song] = []
    private var favoriteChanges: Set<String> = []
    @Published var busy = false
    @Published var message: String?

    func refresh(api: JobbiAPI) async {
        guard api.user != nil, !busy else { return }
        busy = true
        defer { busy = false }
        async let homeReq: HomeResponse = api.get("/api/home")
        async let favoritesReq: StarredResponse = api.get("/api/starred")
        async let albumsReq: AlbumDirectory = api.get("/api/library/albums?offset=0&size=100")
        async let playlistsReq: [MusicPlaylist] = api.get("/api/playlists")
        var problems = [String]()
        // One unavailable NAS endpoint must not hide playlists or disable
        // offline downloads for an otherwise authenticated listener.
        do { playlists = try await playlistsReq }
        catch { if !JobbiAPI.isCancellation(error) { problems.append("Playlists: " + error.localizedDescription) } }
        do { home = try await homeReq }
        catch { if !JobbiAPI.isCancellation(error) { problems.append("Listen Now: " + error.localizedDescription) } }
        do { favorites = try await favoritesReq.song ?? [] }
        catch { if !JobbiAPI.isCancellation(error) { problems.append("Favorites: " + error.localizedDescription) } }
        do { albums = try await albumsReq.albums }
        catch { if !JobbiAPI.isCancellation(error) { problems.append("Albums: " + error.localizedDescription) } }
        guard !Task.isCancelled else { return }
        if !problems.isEmpty { message = problems.count == 1 ? problems[0] : "Some library sections could not refresh. Try refreshing again when the server is reachable." }
        await refreshRecommendations(api: api)
    }

    func refreshRecommendations(api: JobbiAPI) async {
        guard api.user != nil else { return }
        let city = UserDefaults.standard.string(forKey: "jobbi.weatherCity") ?? ""
        let offset = TimeZone.current.secondsFromGMT() / -60
        let query = "/api/recommendations?timezoneOffsetMinutes=\(offset)"
            + (city.isEmpty ? "" : "&city=" + JobbiAPI.encode(city))
        do { recommendations = try await api.get(query) }
        catch { if !Task.isCancelled && !JobbiAPI.isCancellation(error) { message = "Recommendations unavailable: \(error.localizedDescription)" } }
    }

    func toggleFavorite(_ song: Song, api: JobbiAPI) async {
        guard api.user != nil, favoriteChanges.insert(song.id).inserted else { return }
        defer { favoriteChanges.remove(song.id) }
        let add = !favorites.contains(where: { $0.id == song.id })
        do {
            try await api.send("/api/star", json: ["id": song.id, "starred": add])
            if add { favorites.append(song) }
            else { favorites.removeAll(where: { $0.id == song.id }) }
        } catch { message = error.localizedDescription }
    }

    func addToPlaylist(_ song: Song, playlist: MusicPlaylist, api: JobbiAPI) async {
        do {
            try await api.send("/api/playlists/" + JobbiAPI.encode(playlist.id),
                method: "PATCH", json: ["addSongId": song.id])
            message = "Added to \(playlist.name)."
        } catch { message = error.localizedDescription }
    }
}

struct AlbumDirectory: Decodable {
    let albums: [MusicAlbum]
}

struct RootView: View {
    @ObservedObject var api: JobbiAPI
    @ObservedObject var library: MusicLibrary
    @ObservedObject var player: MusicPlayer
    @ObservedObject var offline: OfflineLibrary
    @State private var restoring = true
    @AppStorage("jobbi.visibleTabs") private var visibleTabs = MusicTab.defaults
    @State private var selectedTab: MusicTab = .home
    private var tabs: [MusicTab] { MusicTab.parse(visibleTabs) }
    @State private var showingPlayer = false
    @State private var offlineOnly = false

    var body: some View {
        Group {
            if restoring {
                ProgressView("Restoring secure session…")
            } else if api.user == nil {
                if offlineOnly {
                    NavigationStack {
                        OfflineView()
                            .toolbar {
                                ToolbarItem(placement: .topBarTrailing) {
                                    Button("Sign in") {
                                        player.stop()
                                        offlineOnly = false
                                    }
                                }
                            }
                    }
                    .safeAreaInset(edge: .bottom) {
                        if player.hasMusic {
                            MiniPlayerView(onOpen: { showingPlayer = true }, standalone: true)
                                .padding(.horizontal, 10)
                        }
                    }
                    .fullScreenCover(isPresented: $showingPlayer) {
                        NowPlayingView()
                    }
                } else {
                    LoginView(onSuccess: {
                        offlineOnly = false
                        await initializeSession()
                    }, onOffline: {
                        guard let remembered = CredentialVault.load() else { return }
                        offline.configure(server: remembered.server,
                            username: remembered.username)
                        offlineOnly = true
                    })
                }
            } else {
                TabView(selection: $selectedTab) {
                    ForEach(tabs) { tab in
                        Tab(tab.title, systemImage: tab.symbol, value: tab) {
                            NavigationStack {
                                tabContent(tab)
                                    .toolbar {
                                        ToolbarItem(placement: .topBarTrailing) { MusicAccountButton() }
                                    }
                            }
                        }
                    }
                }
                .onAppear { if !tabs.contains(selectedTab) { selectedTab = tabs[0] } }
                .onChange(of: visibleTabs) { _, _ in
                    if !tabs.contains(selectedTab) { selectedTab = tabs[0] }
                }
                .tabBarMinimizeBehavior(.onScrollDown)
                .tabViewBottomAccessory(isEnabled: player.hasMusic) {
                    MiniPlayerView(onOpen: { showingPlayer = true })
                }
                .fullScreenCover(isPresented: $showingPlayer) {
                    NowPlayingView()
                }
                .alert("Jobbi Music", isPresented: Binding(
                    get: { library.message != nil },
                    set: { if !$0 { library.message = nil } }
                )) {
                    Button("OK") { library.message = nil }
                } message: { Text(library.message ?? "") }
            }
        }
        .task {
            player.configure(api: api, offline: offline, library: library)
            // The iPhone and CarPlay scenes must share one authenticated
            // music library and AVPlayer queue, not two unrelated players.
            CarPlayMusicCoordinator.shared.install(
                api: api, library: library, player: player, offline: offline)
            if api.user == nil { await api.restore() }
            restoring = false
            if api.user != nil { await initializeSession() }
        }
    }

    @ViewBuilder private func tabContent(_ tab: MusicTab) -> some View {
        switch tab {
        case .home: ListenNowView()
        case .community: CommunityView()
        case .library: LibraryView()
        case .search: MusicSearchView()
        case .favorites: FavoritesView()
        case .downloads: OfflineView()
        case .playlists: MusicPlaylistDirectory()
        case .artists: MusicArtistDirectory()
        case .albums: MusicAlbumDirectory()
        }
    }

    private func initializeSession() async {
        if let username = api.user?.username {
            offline.configure(server: api.server, username: username)
            Task { @MainActor in
                await library.refresh(api: api)
                await CarPlayMusicCoordinator.shared.refresh()
            }
        }
    }
}

struct LoginView: View {
    @EnvironmentObject private var api: JobbiAPI
    let onSuccess: () async -> Void
    let onOffline: () -> Void
    @State private var server = UserDefaults.standard.string(forKey: "jobbi.server")
        ?? "https://music.jobbisoft.com.mx"
    @State private var username = ""
    @State private var password = ""
    @State private var remember = true
    @State private var working = false
    @FocusState private var focused: Bool

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    Spacer(minLength: 56)
                    Image(systemName: "music.note.house.fill")
                        .font(.system(size: 56, weight: .medium))
                        .foregroundStyle(MusicAppearance.teal)
                        .frame(maxWidth: .infinity)
                        .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Your music. Your place.")
                            .font(.largeTitle.bold())
                        Text("Stream your private music library in a native iPhone experience.")
                            .foregroundStyle(.secondary)
                    }
                    VStack(spacing: 16) {
                        TextField("HTTPS music server", text: $server)
                            .textInputAutocapitalization(.never)
                            .keyboardType(.URL)
                            .textContentType(.URL)
                            .autocorrectionDisabled()
                        TextField("Username", text: $username)
                            .textInputAutocapitalization(.never)
                            .textContentType(.username)
                            .autocorrectionDisabled()
                        SecureField("Password", text: $password)
                            .textContentType(.password)
                            .focused($focused)
                        Toggle("Keep me signed in securely", isOn: $remember)
                            .font(.subheadline)
                    }
                    .padding()
                    .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 22))
                    Button {
                        Task {
                            working = true
                            do {
                                try await api.login(username: username,
                                    password: password, server: server, remember: remember)
                                await onSuccess()
                            } catch { api.error = error.localizedDescription }
                            working = false
                        }
                    } label: {
                        HStack {
                            if working { ProgressView().tint(.white) }
                            Text(working ? "Signing in…" : "Listen now")
                            Image(systemName: "arrow.right")
                        }
                        .frame(maxWidth: .infinity, minHeight: 54)
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(working || username.isEmpty || password.isEmpty)
                    if CredentialVault.load() != nil {
                        Button(action: onOffline) {
                            Label("Listen to downloaded music offline",
                                  systemImage: "arrow.down.to.line.compact")
                        }
                        .buttonStyle(.bordered)
                    }
                    if let error = api.error {
                        Label(error, systemImage: "exclamationmark.triangle")
                            .font(.footnote)
                            .foregroundStyle(.red)
                            .accessibilityAddTraits(.updatesFrequently)
                    }
                    Text("Credentials go only to the HTTPS server you choose. Remembered sign-ins are stored in iOS Keychain.")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
                .padding(24)
                .frame(maxWidth: 560)
                .frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(Color(uiColor: .systemGroupedBackground))
        }
    }
}
