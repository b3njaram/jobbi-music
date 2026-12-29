#import <AVFoundation/AVFoundation.h>

// Creates a five-band PCM audio mix for this asset track. No recording is
// altered, cached or exported by the equalizer.
NS_ASSUME_NONNULL_BEGIN
AVAudioMix * _Nullable JobbiCreateEqualizerMix(AVAssetTrack *track, NSArray<NSNumber *> *gains);
NS_ASSUME_NONNULL_END
