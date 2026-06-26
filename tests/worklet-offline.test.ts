// @vitest-environment node
//
// tests/worklet-offline.test.ts — deterministic AudioWorklet forwarding test.
//
// Uses OfflineAudioContext to render the audio graph without a microphone
// (RESEARCH §OfflineAudioContext strategy). The rms-source-processor must
// forward each 128-sample render quantum as a transferable Float32Array via
// port.postMessage.
//
// Pinned to the `node` environment: OfflineAudioContext + AudioWorklet are real
// Web Audio surfaces; jsdom does not provide them. Node 24 exposes them via the
// undici/webaudio stack bundled with Node's worker_threads runtime only if a
// polyfill is installed; if Node lacks OfflineAudioContext here, the test is
// skipped with a clear note (the real-browser manual checklist in plan 02
// Task 4 still covers AUDIO-02 on a real device — see SUMMARY).

import { describe, it, expect, afterEach } from 'vitest';
import workletUrl from '../src/audio/worklets/rms-source-processor.ts?url';
import { isFrameMessage, type FrameMessage } from '../src/audio/frame-types';

// Detect whether this Node runtime exposes the Web Audio surfaces the test
// needs. If not, skip — see the SUMMARY's Known Limitations note.
const hasOfflineAudioContext: boolean =
  typeof (globalThis as unknown as { OfflineAudioContext?: unknown })
    .OfflineAudioContext !== 'undefined';

describe.skipIf(!hasOfflineAudioContext)(
  'rms-source-processor (OfflineAudioContext)',
  () => {
    type CollectedFrame = {
      samples: Float32Array;
      time: number;
      sampleRate: number;
    };

    async function render(
      channelCount: number,
      quanta: number,
      sampleRate: number,
      offset: number,
    ): Promise<{ frames: CollectedFrame[]; ctxSampleRate: number }> {
      // Cast through unknown to access the runtime constructor (the
      // describe.skipIf guard above ensures it actually exists at runtime).
      const OAC = (
        globalThis as unknown as {
          OfflineAudioContext: typeof OfflineAudioContext;
        }
      ).OfflineAudioContext;
      const length = 128 * quanta;
      const oac = new OAC(channelCount, length, sampleRate);

      const frames: CollectedFrame[] = [];
      await oac.audioWorklet.addModule(workletUrl);
      const node = new AudioWorkletNode(oac, 'rms-source-processor');
      node.port.onmessage = (e: MessageEvent) => {
        const data: unknown = e.data;
        if (isFrameMessage(data)) {
          frames.push({
            samples: data.samples,
            time: data.time,
            sampleRate: data.sampleRate,
          });
        }
      };

      // Feed a constant-amplitude mono source into the node. Do NOT connect the
      // node to destination — we only analyze, never monitor (feedback loop,
      // RESEARCH §Anti-Patterns).
      const source = new ConstantSourceNode(oac, { offset });
      source.connect(node);
      source.start();

      await oac.startRendering();
      return { frames, ctxSampleRate: sampleRate };
    }

    afterEach(() => {
      // nothing to clean per test; OfflineAudioContext is one-shot.
    });

    it('emits exactly 4 frame messages for 4 mono quanta (512 samples)', async () => {
      const { frames } = await render(1, 4, 44100, 0.5);
      expect(frames.length).toBe(4);
    });

    it('each emitted frame has shape {type:"frame", samples:Float32Array(128), time:number, sampleRate:number}', async () => {
      const { frames, ctxSampleRate } = await render(1, 2, 44100, 0.5);
      for (const f of frames) {
        expect(f.samples).toBeInstanceOf(Float32Array);
        expect(f.samples.length).toBe(128);
        expect(typeof f.time).toBe('number');
        expect(f.sampleRate).toBe(ctxSampleRate);
      }
    });

    it('with ConstantSource offset 0.5, every sample value equals 0.5', async () => {
      const { frames } = await render(1, 2, 44100, 0.5);
      for (const f of frames) {
        for (let i = 0; i < f.samples.length; i++) {
          expect(f.samples[i]).toBeCloseTo(0.5, 6);
        }
      }
    });

    it('frames carry the context sampleRate (44100)', async () => {
      const { frames } = await render(1, 1, 44100, 0.5);
      expect(frames[0].sampleRate).toBe(44100);
    });

    it('isFrameMessage guards the wire format', () => {
      const good: FrameMessage = {
        type: 'frame',
        samples: new Float32Array(128),
        time: 0,
        sampleRate: 44100,
      };
      expect(isFrameMessage(good)).toBe(true);
      expect(isFrameMessage({ type: 'unknown' })).toBe(false);
      expect(isFrameMessage(null)).toBe(false);
    });
  },
);
