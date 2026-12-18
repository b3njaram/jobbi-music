import SwiftUI

struct SocialAvatar: View {
    @EnvironmentObject private var api: JobbiAPI
    let username: String
    let size: CGFloat
    var body: some View {
        AsyncImage(url: api.url("/api/social/profiles/" + JobbiAPI.encode(username) + "/avatar")) { image in
            image.resizable().scaledToFill()
        } placeholder: {
            Circle().fill(.ultraThinMaterial).overlay { Text(String(username.prefix(1)).uppercased()).font(.caption.bold()) }
        }
        .frame(width: size, height: size).clipShape(Circle()).accessibilityLabel("Contributed by \(username)")
    }
}

private struct BlendReply: Decodable { let id: String; let count: Int }
struct BlendComposer: View {
    @EnvironmentObject private var api: JobbiAPI
    @Environment(\.dismiss) private var dismiss
    let friends: [SocialPerson]
    @State private var selected: Set<String> = []
    @State private var error: String?
    @State private var busy = false
    @State private var blendId: String?
    init(friends: [SocialPerson], preselected: Set<String> = []) {
        self.friends = friends; _selected = State(initialValue: preselected)
    }
    var body: some View {
        NavigationStack {
            Group {
                if let blendId { SocialPlaylistView(id: blendId) }
                else {
                    Form {
                        Group {
                        Section("Participants") {
                            Group {
                            ForEach(friends) { friend in
                                Toggle(isOn: Binding(get: { selected.contains(friend.username) }, set: { value in
                                    if value { if selected.count < 9 { selected.insert(friend.username) } }
                                    else { selected.remove(friend.username) }
                                })) {
                                    HStack { SocialAvatar(username: friend.username, size: 30); VStack(alignment: .leading) {
                                        Text(friend.displayName)
                                        if friend.blend_opt_in != true { Text("Must opt in first").font(.caption).foregroundStyle(.secondary) }
                                    } }
                                }.disabled(friend.blend_opt_in != true)
                            }
                            }.listRowBackground(Color.clear)
                        }.listRowBackground(Color.clear)
                        Section {
                            Group {
                            Text("A private mix of 40 unique favorite songs, split as evenly as possible and rotated each Monday. Every participant must opt in and be friends with one another.")
                            Button("Opt in and share my Favorites") {
                                Task { do { try await api.send("/api/social/blend/picks", json: [:]); error = nil } catch { self.error = error.localizedDescription } }
                            }
                            Button("Create blend") {
                                Task {
                                    busy = true; defer { busy = false }
                                    do {
                                        let reply: BlendReply = try await api.send("/api/social/blends", json: ["usernames": selected.sorted()])
                                        blendId = reply.id
                                    } catch { self.error = error.localizedDescription }
                                }
                            }.disabled(busy || selected.isEmpty || friends.contains(where: { selected.contains($0.username) && $0.blend_opt_in != true }))
                            if let error { Text(error).foregroundStyle(.red) }
                            }.listRowBackground(Color.clear)
                        }.listRowBackground(Color.clear)
                        }.listRowBackground(Color.clear)
                    }.navigationTitle("Create Blend")
                }
            }.toolbar { ToolbarItem(placement: .cancellationAction) { Button("Done") { dismiss() } } }
        }
    }
}
