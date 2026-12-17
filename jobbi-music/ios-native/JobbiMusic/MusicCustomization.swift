import SwiftUI
import Foundation
import UIKit

enum MusicTab: String, CaseIterable, Identifiable {
    case home, community, library, search, favorites, downloads, playlists, artists, albums
    static let defaults = "home,community,library,search"
    var id: String { rawValue }
    var title: String { rawValue.capitalized }
    var symbol: String {
        switch self {
        case .home: "house.fill"
        case .community: "person.2.fill"
        case .library: "square.stack.fill"
        case .search: "magnifyingglass"
        case .favorites: "heart.fill"
        case .downloads: "arrow.down.circle"
        case .playlists: "music.note.list"
        case .artists: "music.mic"
        case .albums: "square.stack"
        }
    }
    static func parse(_ value: String) -> [Self] {
        var result: [Self] = []
        for raw in value.split(separator: ",") {
            if let tab = Self(rawValue: String(raw)), !result.contains(tab), result.count < 5 { result.append(tab) }
        }
        return result.isEmpty ? [.library] : result
    }
}
enum MusicTheme {
    static func color(_ hex: String) -> Color {
        let value = UInt32(hex, radix: 16) ?? 0x6154EB
        return Color(red: Double((value >> 16) & 255) / 255, green: Double((value >> 8) & 255) / 255, blue: Double(value & 255) / 255)
    }
    static func hex(_ color: Color) -> String {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        guard UIColor(color).getRed(&r, green: &g, blue: &b, alpha: &a) else { return "6154EB" }
        return String(format: "%02X%02X%02X", Int(max(0, min(1, r)) * 255), Int(max(0, min(1, g)) * 255), Int(max(0, min(1, b)) * 255))
    }
}

struct MusicGlassBackground: View {
    @AppStorage("jobbi.themeAccent") private var accent = "6154EB"
    @AppStorage("jobbi.themeBackground") private var background = "268F8A"
    @Environment(\.colorScheme) private var scheme
    var body: some View {
        ZStack {
            Color(uiColor: .systemBackground)
            LinearGradient(colors: [MusicTheme.color(accent).opacity(scheme == .dark ? 0.40 : 0.18), MusicTheme.color(background).opacity(scheme == .dark ? 0.25 : 0.12), Color(uiColor: .systemBackground)], startPoint: .topLeading, endPoint: .bottomTrailing)
            Rectangle().fill(.ultraThinMaterial).opacity(0.42)
        }.ignoresSafeArea()
    }
}
struct MusicCustomizationView: View {
    @AppStorage("jobbi.themeAccent") private var accent = "6154EB"
    @AppStorage("jobbi.themeBackground") private var background = "268F8A"
    @AppStorage("jobbi.themeMode") private var mode = "system"
    @AppStorage("jobbi.visibleTabs") private var storedTabs = MusicTab.defaults
    private var tabs: [MusicTab] { MusicTab.parse(storedTabs) }
    private func save(_ list: [MusicTab]) { storedTabs = list.map(\.rawValue).joined(separator: ",") }
    var body: some View {
        List {
            Group {
            Section("Appearance") {
                Group {
                Picker("Appearance", selection: $mode) {
                    Text("System").tag("system")
                    Text("Light").tag("light")
                    Text("Dark").tag("dark")
                }
                ColorPicker("Accent", selection: Binding(get: { MusicTheme.color(accent) }, set: { accent = MusicTheme.hex($0) }), supportsOpacity: false)
                ColorPicker("Glass background", selection: Binding(get: { MusicTheme.color(background) }, set: { background = MusicTheme.hex($0) }), supportsOpacity: false)
                }.listRowBackground(Color.clear)
            }.listRowBackground(Color.clear)
            Section("Bottom bar · in order") {
                Group {
                ForEach(tabs) { tab in
                    HStack {
                        Label(tab.title, systemImage: tab.symbol)
                        Spacer()
                        Button(role: .destructive) { save(tabs.filter { $0 != tab }) } label: { Image(systemName: "minus.circle") }
                            .disabled(tabs.count <= 1).accessibilityLabel("Remove \(tab.title)")
                    }.buttonStyle(.borderless)
                }.onMove { source, destination in
                    var list = tabs
                    list.move(fromOffsets: source, toOffset: destination)
                    save(list)
                }
                }.listRowBackground(Color.clear)
            }.listRowBackground(Color.clear)
            Section("Available tabs") {
                Group {
                ForEach(MusicTab.allCases.filter { !tabs.contains($0) }) { tab in
                    Button { save(tabs + [tab]) } label: { Label(tab.title, systemImage: tab.symbol) }
                        .disabled(tabs.count >= 5)
                }
                Text("Choose one to five tabs. Account settings remain accessible from every tab.").font(.footnote).foregroundStyle(.secondary)
                }.listRowBackground(Color.clear)
            }.listRowBackground(Color.clear)
            Button("Reset appearance and tabs") { accent = "6154EB"; background = "268F8A"; mode = "system"; storedTabs = MusicTab.defaults }
            }.listRowBackground(Color.clear)
        }
        .listStyle(.insetGrouped)
        .environment(\.editMode, .constant(.active))
        .scrollContentBackground(.hidden)
        .background { MusicGlassBackground() }
        .navigationTitle("Appearance & Tabs")
    }
}
