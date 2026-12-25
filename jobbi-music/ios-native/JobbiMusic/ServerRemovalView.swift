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
    @State private var typed = ""
    @State private var loading = false
    @State private var moving = false
    @State private var error: String?
    @State private var completedMessage: String?
    private var route: String { "/api/songs/" + JobbiAPI.encode(song.id) }

    var body: some View {
        NavigationStack {
            Form {
                Group {
                Section {
                    Group {
                    Label("Shared NAS recording", systemImage: "externaldrive.fill.badge.exclamationmark")
                        .foregroundStyle(.red)
                    Text(song.title).font(.headline)
                    Text(song.artist).foregroundStyle(.secondary)
                    Text("Removing from the server affects every listener, not just your playlist. The audio file is permanently deleted; Jobbi Music does not create a recovery copy.")
                        .font(.footnote)
                    }.listRowBackground(Color.clear)
                }.listRowBackground(Color.clear)
                if let completedMessage {
                    Section("NAS deletion confirmed") {
                        Group {
                        Label("Recording permanently deleted",
                              systemImage: "checkmark.circle.fill")
                            .foregroundStyle(.green)
                        Text(completedMessage)
                            .font(.footnote)
                        Button("Done") { dismiss() }
                        }.listRowBackground(Color.clear)
                    }.listRowBackground(Color.clear)
                } else if loading || (impact == nil && error == nil) {
                    ProgressView("Checking all accessible playlists…")
                } else if let impact {
                    Section("Recording provenance") {
                        Group {
                        LabeledContent("Downloaded by", value: impact.downloadedBy ?? "Unknown · not verified")
                        if impact.downloadedBy == nil { Text("Legacy files or imports without a verified matching download record cannot be reliably attributed.").font(.footnote).foregroundStyle(.secondary) }
                        }.listRowBackground(Color.clear)
                    }.listRowBackground(Color.clear)
                    Section("Playlist references (\(impact.referenceCount ?? impact.references.count))") {
                        Group {
                        if impact.references.isEmpty {
                            Text("No accessible references were found.")
                                .foregroundStyle(.secondary)
                        }
                        ForEach(Array(impact.references.prefix(45).enumerated()), id: \.offset) { _, reference in
                            Label(reference.safeDescription, systemImage: "music.note.list")
                        }
                        if impact.references.count > 45 {
                            Text("And \(impact.references.count - 45) more references.")
                        }
                        }.listRowBackground(Color.clear)
                    }.listRowBackground(Color.clear)
                    Section {
                        Group {
                        Text(impact.warning ?? "Other listeners may have private playlists or Favorites that cannot be inspected.")
                            .foregroundStyle(.red)
                        Text("Private playlist names are never disclosed. Even if no references are visible, removing the recording can break other people's saved music.")
                            .font(.footnote)
                        TextField("Type REMOVE to confirm", text: $typed)
                            .textInputAutocapitalization(.characters)
                            .autocorrectionDisabled()
                            .accessibilityIdentifier("confirmServerRemoval")
                        Button(role: .destructive) {
                            Task { await deleteRecording(ticket: impact.ticket) }
                        } label: {
                            if moving { ProgressView("Deleting recording…") }
                            else { Label("Permanently delete recording", systemImage: "trash") }
                        }
                        .disabled(moving || typed != "REMOVE" || impact.ticket.isEmpty)
                        }.listRowBackground(Color.clear)
                    } header: { Text("Confirmation required") }
                } else {
                    ContentUnavailableView("Removal unavailable",
                        systemImage: "lock.shield",
                        description: Text(error ?? "The NAS storage worker may be disabled or outdated. No deletion was requested."))
                    Button("Retry check") { Task { await load() } }
                }
                }.listRowBackground(Color.clear)
            }
            .navigationTitle("Remove from server?")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
            }
            .alert("Removal failed", isPresented: Binding(
                get: { error != nil && impact != nil },
                set: { if !$0 { error = nil } }
            )) { Button("OK") { error = nil } }
            message: { Text(error ?? "") }
        }
        .task {
            // SwiftUI can restart an appearance task while updating the sheet.
            // Keep the existing review and input once it has loaded.
            guard impact == nil, error == nil, completedMessage == nil else { return }
            await load()
        }
    }

    private func load() async {
        guard !loading else { return }
        loading = true
        defer { loading = false }
        error = nil
        typed = ""
        do {
            let review: RemovalImpact = try await api.get(route + "/removal-impact?mode=delete")
            try Task.checkCancellation()
            guard review.confirmation == "PERMANENT_DELETE_FROM_SHARED_LIBRARY" else {
                throw JobbiError.server("Update the NAS backend to enable permanent deletion. Nothing removed.")
            }
            impact = review
        } catch {
            impact = nil
            if Task.isCancelled || JobbiAPI.isCancellation(error) {
                self.error = "The removal review was interrupted. Tap Retry check to continue."
            } else {
                self.error = error.localizedDescription
            }
        }
    }

    private func deleteRecording(ticket: String) async {
        guard !moving, typed == "REMOVE", !ticket.isEmpty, impact?.ticket == ticket else { return }
        moving = true
        defer { moving = false }
        do {
            let receipt: DeletionReceipt = try await api.send(route + "/delete", json: [
                "ticket": ticket, "confirm": "PERMANENT_DELETE_FROM_SHARED_LIBRARY"
            ])
            guard receipt.deleted else {
                throw JobbiError.server("The NAS did not confirm permanent audio deletion. Inspect NAS before retrying.")
            }
            let status = receipt.scanRequested
                ? "Navidrome scan requested."
                : "Navidrome scan could not be requested. Ask an administrator to scan."
            let explanation = "The song may still appear in Search, playlists or Favorites until Navidrome refreshes its index. The playlist entries themselves were not automatically deleted."
            completedMessage = status + " " + explanation
            library.message = "NAS audio file permanently deleted. " + status + " " + explanation
            onRemoved?()
            await library.refresh(api: api)
        } catch {
            self.error = error.localizedDescription
            // The server may reject a stale ticket when references change.
            // Never attempt a second removal without a fresh warning.
            if self.error?.localizedCaseInsensitiveContains("expired") == true ||
               self.error?.localizedCaseInsensitiveContains("changed") == true {
                impact = nil
                await load()
            }
        }
    }
}
