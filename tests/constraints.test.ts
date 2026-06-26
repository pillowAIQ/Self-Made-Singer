import { describe, it, expect } from 'vitest';
import { buildAudioConstraints, verifyConstraints } from '../src/audio/constraints';

describe('buildAudioConstraints', () => {
  it('returns an object with an `audio` key', () => {
    const c = buildAudioConstraints();
    expect(c).toHaveProperty('audio');
    expect(typeof c.audio).toBe('object');
    expect(c.audio).not.toBeNull();
  });

  it('sets echoCancellation === false', () => {
    const audio = buildAudioConstraints().audio as MediaTrackConstraints;
    expect(audio.echoCancellation).toBe(false);
  });

  it('sets autoGainControl === false', () => {
    const audio = buildAudioConstraints().audio as MediaTrackConstraints;
    expect(audio.autoGainControl).toBe(false);
  });

  it('sets noiseSuppression === false', () => {
    const audio = buildAudioConstraints().audio as MediaTrackConstraints;
    expect(audio.noiseSuppression).toBe(false);
  });
});

describe('verifyConstraints', () => {
  it('returns null when the stream has no audio tracks', () => {
    const stub = { getAudioTracks: () => [] } as unknown as MediaStream;
    expect(verifyConstraints(stub)).toBeNull();
  });

  it('returns the three booleans from the first track\'s getSettings()', () => {
    const settings = {
      echoCancellation: false,
      autoGainControl: false,
      noiseSuppression: false,
      sampleRate: 48000,
    };
    const track = { getSettings: () => settings } as unknown as MediaStreamTrack;
    const stream = { getAudioTracks: () => [track] } as unknown as MediaStream;
    const result = verifyConstraints(stream);
    expect(result).toEqual({
      echoCancellation: false,
      autoGainControl: false,
      noiseSuppression: false,
    });
  });

  it('reflects a Safari-style mismatch (echoCancellation came back true)', () => {
    // WebKit bug #179411: Safari may ignore echoCancellation:false.
    // verifyConstraints must surface that mismatch (caller decides warn vs block).
    const settings = {
      echoCancellation: true,
      autoGainControl: false,
      noiseSuppression: false,
    };
    const track = { getSettings: () => settings } as unknown as MediaStreamTrack;
    const stream = { getAudioTracks: () => [track] } as unknown as MediaStream;
    expect(verifyConstraints(stream)?.echoCancellation).toBe(true);
  });

  it('never throws on a trackless stream', () => {
    const stub = { getAudioTracks: () => [] } as unknown as MediaStream;
    expect(() => verifyConstraints(stub)).not.toThrow();
  });
});
