// src/audio/constraints.ts
// getUserMedia audio-constraint helpers. CF-03 / AUDIO-01: we explicitly disable
// the browser's echo cancellation, auto gain control, and noise suppression.
// Browser DSP (AEC/AGC/NS) modulates the amplitude envelope after a few seconds,
// which would corrupt the Phase 2 MPM detector's clarity/confidence values
// (WebAudio issue #1187). We then call track.getSettings() to verify the browser
// actually honored the request — WebKit bug #179411: Safari may silently ignore
// echoCancellation:false. On mismatch we log a warning and continue; never block.

export interface AudioConstraintFlags {
  echoCancellation: boolean;
  autoGainControl: boolean;
  noiseSuppression: boolean;
}

/**
 * Build the MediaStreamConstraints for mic capture with AEC/AGC/NS disabled.
 * Passed directly to navigator.mediaDevices.getUserMedia().
 */
export function buildAudioConstraints(): MediaStreamConstraints {
  return {
    audio: {
      echoCancellation: false,
      autoGainControl: false,
      noiseSuppression: false,
    },
  };
}

/**
 * Read back the first audio track's effective settings and return the three
 * DSP flags as booleans. Returns null if the stream has no audio tracks.
 *
 * Never throws — callers can use this in a warn-only path.
 *
 * @param stream a MediaStream obtained from getUserMedia
 * @returns the three flags as read from track.getSettings(), or null
 */
export function verifyConstraints(stream: MediaStream): AudioConstraintFlags | null {
  const track = stream.getAudioTracks()[0];
  if (!track) return null;

  const settings = track.getSettings();
  return {
    echoCancellation: settings.echoCancellation === true,
    autoGainControl: settings.autoGainControl === true,
    noiseSuppression: settings.noiseSuppression === true,
  };
}
