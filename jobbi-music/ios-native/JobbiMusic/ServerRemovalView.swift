import SwiftUI

struct RemovalReference: Decodable, Identifiable {
    let id: String?
    let name: String?
    let owner: String?
    let own: Bool?
    let restricted: Bool?
    let privateReference: Bool?

    enum CodingKeys: String, CodingKey {
        case id, name, owner, own, restricted
        case privateReference = "private"
    }

    var safeDescription: String {
        if restricted == true { return "Another user's private playlist (name hidden)" }
        if own == true { return "Your playlist: \(name ?? "Unnamed playlist")" }
        return "\(owner ?? "Another listener") has this song in \(name ?? "a playlist")"
    }
}

struct RemovalImpact: Decodable {
    let references: [RemovalReference]
    let referenceCount: Int?
    let hiddenPrivateCount: Int?
    let incompleteScope: Bool?
    let warning: String?
    let ticket: String
    let confirmation: String
    var downloadedBy: String? = nil
    var attributionStatus: String? = nil
}

struct DeletionReceipt: Decodable {
    let deleted: Bool
    let scanRequested: Bool
    let indexingPending: Bool?
    let playlistEntriesUnchanged: Bool?
    let message: String?
}

/// Requires a server-issued, short-lived ticket so references are checked
/// again before a recording is permanently deleted from NAS storage.
struct ServerRemovalView: View {
    @EnvironmentObject private var api: JobbiAPI
    @EnvironmentObject private var library: MusicLibrary
    @Environment(\.dismiss) private var dismiss
    let song: Song
    var onRemoved: (() -> Void)? = nil

    @State private var impact: RemovalImpact?
    @State private var loading = false
    @State private var moving = false
    @State private var showingConfirmation = false
    @State private var error: String?
    private var route: String { "/api/songs/" + JobbiAPI.encode(song.id) }

    var body: some View {
        NavigationStack {
            Group {
                if let error {
                    VStack(spacing: 16) {
                        ContentUnavailableView("Removal unavailable",
                            systemImage: "lock.shield", description: Text(error))
                        Button("Retry check") { Task { await load() } }
                    }
                } else {
                    ProgressView(moving ? "Deleting recording…" : "Checking recording and playlists…")
                }
            }
            .navigationTitle("Remove from server?")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }.disabled(moving)
                }
            }
        }
        .interactiveDismissDisabled(moving)
        .task {
            guard impact == nil, error == nil else { return }
            await load()
        }
        .alert("Remove \(song.title) from the server?", isPresented: $showingConfirmation) {
            Button("Yes, remove", role: .destructive) {
                guard let ticket = impact?.ticket else { return }
                Task { await deleteRecording(ticket: ticket) }
            }
            Button("No", role: .cancel) { dismiss() }
        } message: {
            let count = impact?.referenceCount ?? impact?.references.count ?? 0
            Text("This permanently deletes the recording for everyone, with no recovery copy. Accessible playlist and Favorites references: \(count). Other private playlists may also be affected.")
        }
    }

    private func load() async {
        guard !loading, !moving else { return }
        loading = true
        defer { loading = false }
        impact = nil
        error = nil
        do {
            let review: RemovalImpact = try await api.get(route + "/removal-impact?mode=delete")
            try Task.checkCancellation()
            guard review.confirmation == "PERMANENT_DELETE_FROM_SHARED_LIBRARY",
                  !review.ticket.isEmpty else {
                throw JobbiError.server("The NAS could not confirm this recording is ready for removal.")
            }
            impact = review
            showingConfirmation = true
        } catch {
            self.error = JobbiAPI.isCancellation(error)
                ? "The review was interrupted. Tap Retry check to continue."
                : error.localizedDescription
        }
    }

    private func deleteRecording(ticket: String) async {
        guard !moving, impact?.ticket == ticket else { return }
        moving = true
        defer { moving = false }
        do {
            let receipt: DeletionReceipt = try await api.send(route + "/delete", json: [
                "ticket": ticket, "confirm": "PERMANENT_DELETE_FROM_SHARED_LIBRARY"
            ])
            guard receipt.deleted else {
                throw JobbiError.server("The NAS did not confirm deletion. Check your library before retrying.")
            }
            library.message = receipt.scanRequested
                ? "Recording deleted. Navidrome is updating your library."
                : "Recording deleted. Navidrome could not start a scan."
            onRemoved?()
            dismiss()
            await library.refresh(api: api)
        } catch {
            impact = nil
            self.error = error.localizedDescription
        }
    }
}
