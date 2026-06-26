// src/audio/worklets/audioworklet-globals.d.ts
//
// Ambient declarations for the globals injected by AudioWorkletGlobalScope.
// The TS DOM lib only types these inside an `AudioWorkletGlobalScope` context;
// when authoring a processor module we need them available as ambient globals
// so `extends AudioWorkletProcessor`, `registerProcessor`, `currentTime`, and
// `sampleRate` type-check without imports (the worklet must remain
// dependency-free — RESEARCH §Pattern 1).
//
// These mirror the W3C Web Audio 1.1 spec surface that the browser actually
// injects into AudioWorkletGlobalScope at runtime.

declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort;
  abstract process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>,
  ): boolean;
}

declare function registerProcessor(
  name: string,
  processorCtor: new (options?: unknown) => AudioWorkletProcessor,
): void;

declare const currentTime: number;
declare const sampleRate: number;
