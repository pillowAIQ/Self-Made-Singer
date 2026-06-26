// src/audio/worklets/rms-source-processor.ts
//
// AudioWorkletProcessor that forwards each 128-sample render quantum to the
// main thread as a TRANSFERABLE Float32Array via port.postMessage.
//
// THIS FILE RUNS IN AudioWorkletGlobalScope — it is NOT bundled with main.
// Keep it dependency-free (no npm imports) so audioWorklet.addModule(url)
// loads it cleanly (RESEARCH §Pattern 1, §Anti-Patterns).
//
// Globals injected by AudioWorkletGlobalScope (do NOT declare/import them):
//   - AudioWorkletProcessor (base class)
//   - registerProcessor(name, ctor)
//   - currentTime (number, seconds)
//   - sampleRate (number, Hz)
//
// Per D-02 there is NO AnalyserNode fallback path anywhere in this project.
// Per RESEARCH §Anti-Patterns: do NOT connect this node to ctx.destination
// (feedback loop); do NOT post `inputs[0][0]` directly (the engine reuses it
// next quantum — copy first, then transfer).

class RmsSourceProcessor extends AudioWorkletProcessor {
  process(
    inputs: Float32Array[][],
    _outputs: Float32Array[][],
    _parameters: Record<string, Float32Array>,
  ): boolean {
    const input = inputs[0]?.[0]; // mono input channel, Float32Array(128) or undefined

    if (input && input.length > 0) {
      // Detach-safe copy: the buffer handed to process() is owned by the engine
      // and reused next quantum. We copy into a fresh Float32Array and transfer
      // ITS buffer — zero-copy handoff to the main thread, no corruption.
      const copy = new Float32Array(input);
      this.port.postMessage(
        {
          type: 'frame',
          samples: copy,
          time: currentTime,
          sampleRate,
        },
        [copy.buffer],
      );
    }

    // outputs left empty — we only analyze, never emit audio.
    // Return true to keep the node alive across quantums.
    return true;
  }
}

registerProcessor('rms-source-processor', RmsSourceProcessor);

// Keep this file a module for Vite/TS (isolatedModules).
export {};
