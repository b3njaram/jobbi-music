import Foundation
import SwiftUI

struct MusicEqualizer: Codable, Equatable {
    var enabled = false
    var gains = Array(repeating: 0, count: 5)
    static let frequencies = [60,230,910,3600,14000]
    static let presets: [(String,[Int])] = [
        ("Flat",[0,0,0,0,0]), ("Bass Boost",[6,3,0,0,0]), ("Bass Reducer",[-6,-3,0,0,0]),
        ("Treble Boost",[0,0,0,3,6]), ("Vocal Boost",[-3,-1,4,4,1]),
        ("Pop",[-1,2,4,2,-1]), ("Rock",[4,2,-2,2,4]), ("Hip-Hop",[5,3,0,1,3]),
        ("Electronic",[5,2,0,2,5]), ("Jazz",[3,1,0,2,3]), ("Classical",[3,0,-1,1,3]),
        ("Acoustic",[3,1,1,3,2]), ("Late Night",[-3,-1,2,1,-3])
    ]
    static let key = "jobbi.ios.equalizer.v1"
    var preset: String { Self.presets.first(where: { $0.1 == gains })?.0 ?? "Custom" }
    func normalized() -> Self {
        Self(enabled: enabled, gains: Self.frequencies.indices.map { index in
            gains.indices.contains(index) ? min(12,max(-12,gains[index])) : 0
        })
    }
    static func load() -> Self {
        guard let data = UserDefaults.standard.data(forKey: key),
              let value = try? JSONDecoder().decode(Self.self,from:data) else {return Self()}
        return value.normalized()
    }
    func save() {
        if let data=try? JSONEncoder().encode(normalized()) {UserDefaults.standard.set(data,forKey:Self.key)}
    }
}

struct MusicEqualizerView: View {
    @EnvironmentObject private var player: MusicPlayer
    var body: some View {
        Form {
            Section {
                Toggle("Enabled",isOn:Binding(get:{player.equalizer.enabled},set:{enabled in
                    var value=player.equalizer;value.enabled=enabled;player.setEqualizer(value)
                }))
                Picker("Preset",selection:Binding(get:{player.equalizer.preset},set:{name in
                    guard let preset=MusicEqualizer.presets.first(where:{$0.0==name}) else{return}
                    player.setEqualizer(MusicEqualizer(enabled:true,gains:preset.1))
                })) {
                    ForEach(MusicEqualizer.presets.map{$0.0},id:\.self){Text($0).tag($0)}
                    if player.equalizer.preset=="Custom" {Text("Custom").tag("Custom")}
                }
                ForEach(MusicEqualizer.frequencies.indices,id:\.self){index in
                    let frequency=MusicEqualizer.frequencies[index]
                    HStack {
                        Text(frequency>=1000 ? "\(Double(frequency)/1000) kHz" : "\(frequency) Hz")
                            .font(.caption).frame(width:70,alignment:.leading)
                        Slider(value:Binding(get:{Double(player.equalizer.gains[index])},set:{gain in
                            var value=player.equalizer;value.enabled=true;value.gains[index]=Int(gain.rounded());player.setEqualizer(value)
                        }),in:-12...12,step:1)
                        .accessibilityLabel("\(frequency) Hz")
                        Text("\(player.equalizer.gains[index]>0 ? "+" : "")\(player.equalizer.gains[index]) dB")
                            .font(.caption.monospacedDigit()).frame(width:52,alignment:.trailing)
                    }
                }
                Button("Reset to flat") {player.setEqualizer(MusicEqualizer(enabled:true))}
            } header: {
                Text("Equalizer")
            } footer: {
                Text("Adjusts audio on this iPhone, including downloaded tracks. Automatic headroom reduces clipping.")
            }
            if let status=player.equalizerStatus { Section{ Text(status).foregroundStyle(.secondary) } }
        }
        .scrollContentBackground(.hidden)
        .background { MusicGlassBackground() }
        .navigationTitle("Equalizer")
    }
}

extension Song {
    func matchesCollection(_ query: String) -> Bool {
        let text = [title,artist,album ?? ""].joined(separator:" ")
        return query.split(whereSeparator:{$0.isWhitespace}).allSatisfy{
            text.range(of:String($0),options:[.caseInsensitive,.diacriticInsensitive]) != nil
        }
    }
}
