#import "JobbiEqualizer.h"
#import <MediaToolbox/MediaToolbox.h>
#import <AudioToolbox/AudioToolbox.h>
#import <math.h>
#import <stdlib.h>
#import <string.h>
#import <stdbool.h>
#import <stdint.h>

// The effect owns its state until the tap finalizes. No allocations, locks,
// Objective-C messages or UI access in the real-time process callback.
#define EQ_BANDS 5
#define EQ_CHANNELS 32
typedef struct { double b0,b1,b2,a1,a2; } EQCoefficients;
typedef struct {
    double gains[EQ_BANDS], preamp;
    EQCoefficients filters[EQ_BANDS];
    double z1[EQ_CHANNELS][EQ_BANDS], z2[EQ_CHANNELS][EQ_BANDS];
    AudioStreamBasicDescription format;
    bool valid;
} EQState;
static const double centers[EQ_BANDS]={60,230,910,3600,14000};

static void EqInit(MTAudioProcessingTapRef tap, void *client, void **storage) {
    *storage=client;
}
static void EqFinalize(MTAudioProcessingTapRef tap) {
    free(MTAudioProcessingTapGetStorage(tap));
}
static void EqPrepare(MTAudioProcessingTapRef tap, CMItemCount maxFrames,
                      const AudioStreamBasicDescription *format) {
    EQState *s=MTAudioProcessingTapGetStorage(tap);
    s->format=*format;
    s->valid=NO;
    memset(s->z1,0,sizeof(s->z1));memset(s->z2,0,sizeof(s->z2));
    if(format->mFormatID!=kAudioFormatLinearPCM ||
       format->mChannelsPerFrame<1 || format->mChannelsPerFrame>EQ_CHANNELS ||
       format->mSampleRate<1000 || (format->mFormatFlags & kAudioFormatFlagIsBigEndian)) return;
    const bool floats=(format->mFormatFlags & kAudioFormatFlagIsFloat)!=0;
    const bool ints=(format->mFormatFlags & kAudioFormatFlagIsSignedInteger)!=0;
    const bool planar=(format->mFormatFlags & kAudioFormatFlagIsNonInterleaved)!=0;
    if(!((floats && format->mBitsPerChannel==32)||(ints && format->mBitsPerChannel==16)))return;
    const UInt32 needed=(format->mBitsPerChannel/8)*(planar?1:format->mChannelsPerFrame);
    if(format->mBytesPerFrame!=needed)return;
    double attenuation=0;
    for(int i=0;i<EQ_BANDS;i++){
        const double g=s->gains[i];
        attenuation+=fmax(0,g);
        const double A=pow(10,g/40), omega=2*M_PI*fmin(centers[i],format->mSampleRate*.475)/format->mSampleRate;
        const double alpha=sin(omega)/2, a0=1+alpha/A;
        s->filters[i]=(EQCoefficients){(1+alpha*A)/a0,-2*cos(omega)/a0,(1-alpha*A)/a0,-2*cos(omega)/a0,(1-alpha/A)/a0};
    }
    s->preamp=pow(10,-attenuation/20);
    s->valid=YES;
}
static void EqUnprepare(MTAudioProcessingTapRef tap) {
    EQState *s=MTAudioProcessingTapGetStorage(tap);s->valid=NO;
}
static inline float EqSample(EQState *s, double x, UInt32 channel) {
    x*=s->preamp;
    for(int i=0;i<EQ_BANDS;i++){
        const EQCoefficients c=s->filters[i];
        double y=c.b0*x+s->z1[channel][i];
        s->z1[channel][i]=c.b1*x-c.a1*y+s->z2[channel][i];
        s->z2[channel][i]=c.b2*x-c.a2*y;
        x=y;
    }
    return (float)fmax(-1,fmin(1,x));
}
static void EqProcess(MTAudioProcessingTapRef tap, CMItemCount requested,
    MTAudioProcessingTapFlags flags, AudioBufferList *buffers,
    CMItemCount *frames, MTAudioProcessingTapFlags *flagsOut) {
    OSStatus status=MTAudioProcessingTapGetSourceAudio(tap,requested,buffers,flagsOut,NULL,frames);
    if(status!=noErr){*frames=0;return;}
    EQState *s=MTAudioProcessingTapGetStorage(tap);
    if(!s->valid||*frames<=0)return;
    if((*flagsOut & kMTAudioProcessingTapFlag_StartOfStream)!=0){
        memset(s->z1,0,sizeof(s->z1));memset(s->z2,0,sizeof(s->z2));
    }
    const bool floats=(s->format.mFormatFlags & kAudioFormatFlagIsFloat)!=0;
    const UInt32 bytes=floats?4:2;
    UInt32 baseChannel=0;
    for(UInt32 b=0;b<buffers->mNumberBuffers;b++){
        AudioBuffer buffer=buffers->mBuffers[b];
        UInt32 channels=buffer.mNumberChannels;
        if(!buffer.mData||!channels||baseChannel+channels>EQ_CHANNELS)return;
        size_t available=buffer.mDataByteSize/(channels*bytes);
        size_t count=fmin((double)*frames,(double)available);
        for(size_t frame=0;frame<count;frame++){
            for(UInt32 ch=0;ch<channels;ch++){
                size_t offset=frame*channels+ch;
                if(floats){float *data=buffer.mData;data[offset]=EqSample(s,data[offset],baseChannel+ch);}
                else {int16_t *data=buffer.mData;data[offset]=(int16_t)lrint(EqSample(s,data[offset]/32768.0,baseChannel+ch)*32767.0);}
            }
        }
        baseChannel+=channels;
    }
}
AVAudioMix *JobbiCreateEqualizerMix(AVAssetTrack *track, NSArray<NSNumber *> *gains) {
    if(gains.count!=EQ_BANDS)return nil;
    EQState *s=calloc(1,sizeof(EQState));
    if(!s)return nil;
    for(int i=0;i<EQ_BANDS;i++)s->gains[i]=fmax(-12,fmin(12,gains[i].doubleValue));
    MTAudioProcessingTapCallbacks callbacks={
        .version=kMTAudioProcessingTapCallbacksVersion_0,.clientInfo=s,
        .init=EqInit,.finalize=EqFinalize,.prepare=EqPrepare,.unprepare=EqUnprepare,.process=EqProcess
    };
    MTAudioProcessingTapRef tap=NULL;
    if(MTAudioProcessingTapCreate(kCFAllocatorDefault,&callbacks,
        kMTAudioProcessingTapCreationFlag_PostEffects,&tap)!=noErr||!tap){free(s);return nil;}
    AVMutableAudioMixInputParameters *parameters=[AVMutableAudioMixInputParameters audioMixInputParametersWithTrack:track];
    parameters.audioTapProcessor=tap;
    CFRelease(tap);
    AVMutableAudioMix *mix=[AVMutableAudioMix audioMix];
    mix.inputParameters=@[parameters];
    return mix;
}
