// src/main.ts — app entry.
//
// Task 1 ships a minimal placeholder so the project builds. Task 3 wires the
// real end-to-end slice: toggle button → AudioPipeline → rAF RMS loop → DOM
// level bar. Do NOT add audio logic here yet (the pipeline lives in
// src/audio/audio-pipeline.ts, built in Task 2).
//
// IMPORTANT: AudioContext MUST be constructed inside the 开始 click gesture,
// never at module load (RESEARCH §Pitfall 4).

// Placeholder import keeps the module graph connected for Vite during Task 1.
// Task 3 will replace this body entirely.
import './style.css';

console.info('[self-made-singer] app shell loaded (Task 1 placeholder)');
