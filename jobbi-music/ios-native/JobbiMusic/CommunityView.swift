import SwiftUI

private struct PeopleResponse: Decodable {
    let users: [SocialPerson]?
    var nextOffset: Int? = nil
}

struct CommunityView: View {
    @EnvironmentObject private var api: JobbiAPI
    @State private var overview: SocialOverview?
    @State private var mode = 0
    @State private var query = ""
    @State private var people: [SocialPerson] = []
    @State private var error: String?
    @State private var busy = false
    @State private var showingSharedCreate = false
    @State private var showingBlend = false

    var body: some View {
        List {
            Group {
            Section {
                Group {
                Picker("Community", selection: $mode) {
                    Text("Discover").tag(0)
                    Text("Friends").tag(1)
                    Text("My Profile").tag(2)
                }
                .pickerStyle(.segmented)
                }.listRowBackground(Color.clear)
            }.listRowBackground(Color.clear)
            if mode == 0 {
                Section("People") {
                    Group {
                    HStack {
                        TextField("Search people", text: $query)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .submitLabel(.search)
                            .onSubmit { Task { await findPeople() } }
                        Button("Find", systemImage: "magnifyingglass") {
                            Task { await findPeople() }
                        }
                        .disabled(busy)
                    }
                    if api.user?.admin == true {
                        Button("Refresh Navidrome accounts") {
                            Task { do { try await api.send("/api/social/directory/refresh", json: [:]); await findPeople() } catch { self.error = error.localizedDescription } }
                        }
                    }
                    ForEach(people) { person in
                        NavigationLink {
                            SocialProfileView(username: person.username)
                        } label: { personRow(person) }
                    }
                    }.listRowBackground(Color.clear)
                }.listRowBackground(Color.clear)
                Section("Public playlists") {
                    Group {
                    if (overview?.discover ?? []).isEmpty {
                        Text("No shared playlists to discover yet.")
                            .foregroundStyle(.secondary)
                    }
                    ForEach(overview?.discover ?? []) { playlist in
                        NavigationLink {
                            SocialPlaylistView(id: playlist.id)
                        } label: {
                            Label {
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(playlist.title)
                                    Text("@\(playlist.owner ?? "unknown") · \(playlist.song_count ?? 0) songs")
                                        .font(.caption).foregroundStyle(.secondary)
                                }
                            } icon: { SocialPlaylistThumbnail(id: playlist.id, size: 44) }
                        }
                    }
                    }.listRowBackground(Color.clear)
                }.listRowBackground(Color.clear)
            } else if mode == 1 {
                Section("Friends") {
                    Group {
                    Button("Create group blend", systemImage: "person.3.fill") { showingBlend = true }.disabled((overview?.friends ?? []).isEmpty)
                    ForEach(overview?.friends ?? []) { person in
                        NavigationLink {
                            SocialProfileView(username: person.username)
                        } label: { personRow(person) }
                    }
                    }.listRowBackground(Color.clear)
                }.listRowBackground(Color.clear)
                Section("Incoming requests") {
                    Group {
                    ForEach(overview?.incoming ?? []) { person in
                        HStack {
                            Text(person.displayName)
                            Spacer()
                            Button("Accept") {
                                Task {
                                    do {
                                        try await api.send("/api/social/friends/"
                                            + JobbiAPI.encode(person.username) + "/respond",
                                            json: ["accept": true])
                                        await reload()
                                    } catch { self.error = error.localizedDescription }
                                }
                            }
                            .buttonStyle(.bordered)
                        }
                    }
                    }.listRowBackground(Color.clear)
                }.listRowBackground(Color.clear)
                Section("Playlist invitations") {
                    Group {
                    if (overview?.playlistInvitations ?? []).isEmpty {
                        Text("No pending playlist invitations.")
                            .font(.footnote).foregroundStyle(.secondary)
                    }
                    ForEach(overview?.playlistInvitations ?? []) { invite in
                        VStack(alignment: .leading, spacing: 7) {
                            Text(invite.title ?? "Shared playlist").font(.headline)
                            Text("From @" + (invite.sender ?? "unknown") +
                                 (invite.can_edit == true ? " · Can edit" : " · Can listen"))
                                .font(.caption).foregroundStyle(.secondary)
                            HStack {
                                Button("Accept") {
                                    Task { await respondToInvitation(invite, accept: true) }
                                }
                                .buttonStyle(.borderedProminent)
                                Button("Decline", role: .destructive) {
                                    Task { await respondToInvitation(invite, accept: false) }
                                }
                                .buttonStyle(.bordered)
                            }
                        }
                    }
                    }.listRowBackground(Color.clear)
                }.listRowBackground(Color.clear)
                Section("Shared with me") {
                    Group {
                    ForEach(overview?.playlists ?? []) { playlist in
                        NavigationLink {
                            SocialPlaylistView(id: playlist.id)
                        } label: { HStack { SocialPlaylistThumbnail(id: playlist.id, size: 44); Text(playlist.title) } }
                    }
                    }.listRowBackground(Color.clear)
                }.listRowBackground(Color.clear)
            } else if let username = api.user?.username {
                Section {
                    Group {
                    NavigationLink {
                        SocialProfileView(username: username)
                    } label: {
                        Label("Edit my profile", systemImage: "person.crop.circle")
                    }
                    }.listRowBackground(Color.clear)
                }.listRowBackground(Color.clear)
                Section("My playlists") {
                    Group {
                    ForEach((overview?.playlists ?? []).filter {
                        $0.owner?.lowercased() == username.lowercased()
                    }) { playlist in
                        NavigationLink {
                            SocialPlaylistView(id: playlist.id)
                        } label: { Text(playlist.title) }
                    }
                    }.listRowBackground(Color.clear)
                }.listRowBackground(Color.clear)
            }
            if let error {
                Section {
                    Group {
                    Label(error, systemImage: "exclamationmark.triangle")
                        .font(.caption).foregroundStyle(.secondary)
                    }.listRowBackground(Color.clear)
                }.listRowBackground(Color.clear)
            }
            }.listRowBackground(Color.clear)
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .background { MusicGlassBackground() }
        .navigationTitle("Community")
        .navigationBarTitleDisplayMode(.large)
        .toolbar {
            ToolbarItemGroup(placement: .topBarLeading) {
                Button("New shared playlist", systemImage: "person.2.badge.plus") {
                    showingSharedCreate = true
                }
                Button("Refresh", systemImage: "arrow.clockwise") {
                    Task { await reload() }
                }
            }
        }
        .sheet(isPresented: $showingSharedCreate) {
            SharedPlaylistComposer(mode: .create) { _ in
                Task { await reload() }
            }
            .environmentObject(api)
        }
        .sheet(isPresented: $showingBlend, onDismiss: { Task { await reload() } }) { BlendComposer(friends: overview?.friends ?? []) }
        .task { await reload() }
        .refreshable { await reload() }
    }

    private func personRow(_ person: SocialPerson) -> some View {
        HStack(spacing: 12) {
            SocialAvatar(username: person.username, size: 36)
            VStack(alignment: .leading, spacing: 2) {
                Text(person.displayName)
                Text("@\(person.username)")
                    .font(.caption).foregroundStyle(.secondary)
            }
        }
    }

    private func respondToInvitation(_ invite: SocialPlaylistInvite, accept: Bool) async {
        do {
            try await api.send("/api/social/invitations/" +
                JobbiAPI.encode(invite.id) + "/respond",
                json: ["accept": accept])
            await reload()
        } catch { self.error = error.localizedDescription }
    }

    private func findPeople() async {
        do {
            var all: [SocialPerson] = []
            var offset: Int? = 0
            let currentQuery = query
            while let next = offset {
                let response: PeopleResponse = try await api.get("/api/social/people?q=" + JobbiAPI.encode(currentQuery) + "&offset=" + String(next))
                all += response.users ?? []
                offset = response.nextOffset
                if offset == next { break }
            }
            if query == currentQuery { people = all }
        } catch { self.error = error.localizedDescription }
    }

    private func reload() async {
        busy = true
        defer { busy = false }
        do {
            overview = try await api.get("/api/social/home")
            error = nil
            await findPeople()
        } catch { self.error = error.localizedDescription }
    }
}

struct SocialPlaylistView: View {
    @EnvironmentObject private var api: JobbiAPI
    @EnvironmentObject private var player: MusicPlayer
    let id: String
    @State private var detail: SocialPlaylistDetail?
    @State private var error: String?
    @State private var showingInvite = false

    private var ownPlaylist: Bool {
        detail?.playlist.owner?.lowercased() == api.user?.username.lowercased()
    }

    var body: some View {
        List {
            Group {
            if let detail {
                Section {
                    Group {
                    VStack(alignment: .leading, spacing: 10) {
                        PlaylistMosaic(artworks: (detail.tracks ?? []).map { $0.song.coverArt }, size: 180)
                        Text(detail.playlist.title).font(.title.bold())
                        if detail.playlist.kind == "blend" {
                            Text("Rotates every Monday · \((detail.tracks ?? []).count) of 40 songs")
                                .font(.caption).foregroundStyle(.secondary)
                            if (detail.tracks ?? []).count < 40 {
                                Text("More distinct favorites are needed for an equal 40-song mix.").font(.footnote).foregroundStyle(.secondary)
                            }
                        }
                        Text("@\(detail.playlist.owner ?? "unknown") · \(detail.playlist.visibility ?? "private")")
                            .font(.caption).foregroundStyle(.secondary)
                        Button {
                            player.play((detail.tracks ?? []).map(\.song))
                        } label: { Label("Play playlist", systemImage: "play.fill") }
                        .buttonStyle(.borderedProminent)
                    }
                    }.listRowBackground(Color.clear)
                }.listRowBackground(Color.clear)
                if ownPlaylist && detail.playlist.kind != "blend" {
                    Section("Collaborators") {
                        Group {
                        Button {
                            showingInvite = true
                        } label: {
                            Label("Invite collaborator", systemImage: "person.badge.plus")
                        }
                        ForEach(detail.members ?? []) { member in
                            HStack {
                                Text("@" + member.username)
                                Spacer()
                                Text(member.can_edit == true ? "Can edit" : "Can listen")
                                    .font(.caption).foregroundStyle(.secondary)
                            }
                        }
                        ForEach(detail.pendingInvitations ?? []) { pending in
                            Label("Pending: @" + pending.recipient,
                                  systemImage: "clock")
                                .font(.caption).foregroundStyle(.secondary)
                        }
                        }.listRowBackground(Color.clear)
                    }.listRowBackground(Color.clear)
                }
                Section("Tracks") {
                    Group {
                    let tracks = (detail.tracks ?? []).map(\.song)
                    ForEach(Array(tracks.enumerated()), id: \.element.id) { index, song in
                        HStack {
                            SongRow(song: song, queue: tracks, index: index)
                            if detail.playlist.kind == "blend", let username = detail.tracks?[index].added_by { SocialAvatar(username: username, size: 28) }
                        }
                    }
                    }.listRowBackground(Color.clear)
                }.listRowBackground(Color.clear)
            } else if let error {
                ContentUnavailableView("Unable to open playlist",
                    systemImage: "lock", description: Text(error))
            } else {
                ProgressView("Loading shared playlist…")
            }
            }.listRowBackground(Color.clear)
        }
        .scrollContentBackground(.hidden)
        .background { MusicGlassBackground() }
        .navigationTitle("Shared Playlist")
        .sheet(isPresented: $showingInvite) {
            SharedPlaylistComposer(mode: .invite(id: id,
                title: detail?.playlist.title ?? "Shared playlist")) { _ in
                Task { await load() }
            }
            .environmentObject(api)
        }
        .task { await load() }
        .refreshable { await load() }
    }
    private func load() async {
        do {
            detail = try await api.get("/api/social/playlists/" + JobbiAPI.encode(id))
            error = nil
        } catch { self.error = error.localizedDescription }
    }
}

struct SocialProfileView: View {
    @EnvironmentObject private var api: JobbiAPI
    let username: String
    @State private var data: SocialProfile?
    @State private var name = ""
    @State private var bio = ""
    @State private var discoverable = true
    @State private var avatarRevision = 0
    @AppStorage("jobbi.profileAvatarRevision") private var sharedAvatarRevision = 0
    @State private var message: String?
    @State private var showingBlend = false
    @State private var confirmingUnfriend = false
    private var mine: Bool { username.lowercased() == api.user?.username.lowercased() }

    var body: some View {
        Form {
            Group {
            if let profile = data?.profile {
                Section {
                    Group {
                    HStack(spacing: 16) {
                        let avatarPath = "/api/social/profiles/"
                            + JobbiAPI.encode(username) + "/avatar?v=" + String(avatarRevision)
                        AsyncImage(url: api.url(avatarPath)) { image in
                            image.resizable().scaledToFill()
                        } placeholder: {
                            Image(systemName: "person.crop.circle.fill")
                                .resizable().scaledToFit().foregroundStyle(MusicAppearance.violet)
                        }
                        .frame(width: 78, height: 78).clipShape(Circle())
                        VStack(alignment: .leading, spacing: 4) {
                            Text(profile.displayName).font(.title2.bold())
                            Text("@\(profile.username)")
                                .font(.caption).foregroundStyle(.secondary)
                            Text(profile.bio ?? "").font(.subheadline)
                        }
                    }
                    }.listRowBackground(Color.clear)
                }.listRowBackground(Color.clear)
                if mine {
                    Section("Your profile") {
                        Group {
                        TextField("Display name", text: $name)
                        TextField("About you", text: $bio, axis: .vertical)
                            .lineLimit(2...4)
                        Toggle("Allow other listeners to find me", isOn: $discoverable)
                        PhotoUploadButton(path: "/api/social/me/avatar",
                                          title: "Change profile picture") {
                            avatarRevision += 1
                            sharedAvatarRevision += 1
                            await load()
                        }
                        Button(profile.blend_opt_in == true ? "Stop sharing favorites for blends" : "Share favorites for blends") {
                            Task { do { try await api.send("/api/social/blend/picks", method: profile.blend_opt_in == true ? "DELETE" : "POST", json: [:]); await load() } catch { message = error.localizedDescription } }
                        }
                        Text("Only opted-in, accepted friends can see songs contributed to private blends. Turning sharing off removes your blends.").font(.footnote).foregroundStyle(.secondary)
                        Button("Save profile") {
                            Task {
                                do {
                                    try await api.send("/api/social/me", method: "PATCH",
                                        json: ["displayName": name, "bio": bio,
                                               "discoverable": discoverable])
                                    message = "Profile updated."
                                    await load()
                                } catch { message = error.localizedDescription }
                            }
                        }
                        .disabled(name.trimmingCharacters(in: .whitespaces).isEmpty)
                        }.listRowBackground(Color.clear)
                    }.listRowBackground(Color.clear)
                } else {
                    Section {
                        Group {
                        if data?.isFriend == true {
                            Button("Create blend", systemImage: "music.note.list") { showingBlend = true }
                            Button("Remove friend", role: .destructive) { confirmingUnfriend = true }
                        } else {
                        Button("Send friend request") {
                            Task {
                                do {
                                    try await api.send("/api/social/friends/request",
                                        json: ["username": username])
                                    message = "Friend request sent."
                                    await load()
                                } catch { message = error.localizedDescription }
                            }
                        }
                        }
                        }.listRowBackground(Color.clear)
                    }.listRowBackground(Color.clear)
                }
                Section("Visible shared playlists") {
                    Group {
                    ForEach(data?.playlists ?? []) { playlist in
                        NavigationLink {
                            SocialPlaylistView(id: playlist.id)
                        } label: { Text(playlist.title) }
                    }
                    }.listRowBackground(Color.clear)
                }.listRowBackground(Color.clear)
            } else {
                ProgressView("Loading profile…")
            }
            }.listRowBackground(Color.clear)
        }
        .scrollContentBackground(.hidden)
        .background { MusicGlassBackground() }
        .navigationTitle(mine ? "My Profile" : "@\(username)")
        .sheet(isPresented: $showingBlend, onDismiss: { Task { await load() } }) {
            BlendComposer(friends: data.map { [$0.profile] } ?? [], preselected: [username])
        }
        .confirmationDialog("Remove this friend?", isPresented: $confirmingUnfriend) {
            Button("Remove friend", role: .destructive) {
                Task { do { try await api.send("/api/social/friends/" + JobbiAPI.encode(username), method: "DELETE", json: [:]); await load() } catch { message = error.localizedDescription } }
            }
        } message: { Text("This also removes blends you share with this friend.") }
        .task { await load() }
        .alert("Community", isPresented: Binding(
            get: { message != nil }, set: { if !$0 { message = nil } }
        )) {
            Button("OK") { message = nil }
        } message: { Text(message ?? "") }
    }

    private func load() async {
        do {
            let result: SocialProfile = try await api.get(
                "/api/social/profiles/" + JobbiAPI.encode(username))
            data = result
            if mine {
                name = result.profile.displayName
                bio = result.profile.bio ?? ""
                discoverable = result.profile.discoverable ?? true
            }
        } catch { message = error.localizedDescription }
    }
}
