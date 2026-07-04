# Roadmap: Self-Made-Singer

## Overview

Self-Made-Singer 是一个纯前端实时声乐训练 Web 应用。核心价值是让用户对着麦克风唱歌时，实时看到自己的音高、知道哪里不准、并立即得到纠正反馈。本路线图沿研究建议的「采集 → 检测 → 可视化+反馈 → 练习框架 → 练习闭环+持久化 → 移动/权限 UX + 加固」严格依赖链推进。每个阶段交付一个端到端、可被用户观察到的能力，而非孤立的技术层。Phase 1 承载了最昂贵且难以回填的线程/生命周期架构（AudioWorklet、手势内懒创建 AudioContext、安全上下文与麦克风释放），其余阶段在「这条核心管线上」逐层扩展，无一旁支。

## Phases

**Phase Numbering:**

- Integer phases (1, 2, 3): Planned milestone work
- Decimal phases (2.1, 2.2): Urgent insertions (marked with INSERTED)

Decimal phases appear between their surrounding integers in numeric order.

- [x] **Phase 1: 音频管线地基（Audio Pipeline Foundation）** - 麦克风采集 + AudioWorklet 离主线程处理 + 手势内 AudioContext 生命周期 + 安全上下文守卫 + 麦克风释放 (completed 2026-06-26)
- [x] **Phase 2: 音高检测算法（Pitch-Detection Algorithm）** - 基于 pitchy/MPM 的实时音高检测引擎，逐帧输出 (Hz, 置信度, 时间戳)，满足准确度验收标准 (completed 2026-06-30)
- [x] **Phase 3: 可视化与反馈（Visualization + Feedback）** - Canvas 滚动音高曲线 + 音名/八度显示 + 目标音叠加 + 准/偏高/偏低反馈 + 参考音播放 + 八度误差剔除层 (completed 2026-07-04)
- [x] **Phase 4: 练习框架与首个模式（Exercise Framework + First Mode）** - 可插拔 ExerciseMode/TargetProvider/ScoringStrategy 接口 + 端到端可玩的「音高匹配」模式 (completed 2026-07-04)
- [ ] **Phase 5: 练习闭环与持久化（Practice Loop + Persistence）** - 一键重练 + localStorage 持久化（仅派生数据，向前兼容 schema）
- [ ] **Phase 6: 移动/权限 UX 与加固（Mobile/Permission UX + Polish）** - 权限引导页 + NotAllowedError 恢复指引 + iOS Safari 加固 + HTTPS 部署配置 + 跨浏览器一致性

## Phase Details

### Phase 1: 音频管线地基（Audio Pipeline Foundation）

**Goal**: 用户在浏览器中点击「开始」后，应用能安全地拿到麦克风音频、在音频渲染线程上离主线程处理、并以事件流形式吐出可被后续阶段消费的原始音频帧/检测管线骨架——在真实 iOS Safari / Android Chrome 上、通过 HTTPS 访问（非仅 localhost）可验证。
**Mode**: mvp
**Depends on**: Nothing (first phase)
**Requirements**: AUDIO-01, AUDIO-02, AUDIO-04, AUDIO-05, AUDIO-06
**Success Criteria** (what must be TRUE):

  1. 用户授权后，应用通过 getUserMedia 采集到麦克风音频（显式关闭 echoCancellation/autoGainControl/noiseSuppression，避免扭曲音高），且在桌面浏览器与 iOS Safari 上都能采集成功
  2. 应用通过 AudioWorklet 在音频渲染线程上处理音频，UI 主线程在采集与处理期间不卡顿（动画/交互保持流畅）
  3. 用户通过点击「开始」之类的手势触发 AudioContext 的懒创建；若上下文处于 suspended 状态，应用能将其 resume（在生产 HTTPS 部署上也能工作，而非仅 localhost）
  4. 当页面通过非 HTTPS/非 localhost 访问时，应用检测 isSecureContext 并给用户清晰的错误提示（而非静默失败）
  5. 当练习结束或页面被隐藏（visibilitychange）时，应用正确释放麦克风流（指示灯熄灭、无残留录制状态），保护用户隐私

**Plans**: 2/2 plans complete

Plans:
**Wave 1**

- [x] 01-01-PLAN.md — Walking Skeleton: Vite+TS scaffold + Wave 0 test infra + getUserMedia→AudioWorklet→RMS DOM bar (AUDIO-01, AUDIO-02)

**Wave 2** *(blocked on Wave 1 completion)*

- [x] 01-02-PLAN.md — Lifecycle hardening: isSecureContext gate + http→https button (AUDIO-05), gesture-anchored ctx.resume() (AUDIO-04), idempotent releaseMic on visibilitychange/pagehide (AUDIO-06), real-device SC1–SC5 sign-off

### Phase 2: 音高检测算法（Pitch-Detection Algorithm）

**Goal**: 用户对着麦克风唱出一个稳态音或音阶时，应用实时给出准确的音高（Hz），在低音到高音（男低音到女高音）范围都能正确跟踪，无明显八度跳变、无明显丢音——这是应用「真的能工作」的核心可信证明。
**Mode**: mvp
**Depends on**: Phase 1
**Requirements**: AUDIO-03
**Success Criteria** (what must be TRUE):

  1. 应用对采集到的音频实时执行音高检测（基于 pitchy / MPM 算法），逐帧输出 (Hz, 置信度, 时间戳)，可供后续阶段消费
  2. 在覆盖男低音到女高音（约 80–1100 Hz）的预录人声样本上，检测器满足可定义的八度误差率上限（不把正确的音误报成 2×/½× 频率）
  3. 用户唱一个 10 秒稳态长音时，音高跟踪不出现持续丢音或大幅跳变（基于置信度门控 + 时间平滑的浊音/清音判定）
  4. 在最低规格目标设备上，端到端「唱 → 检测输出」延迟 < 100ms（达成可延迟预算）

**Plans**: 2/2 plans complete

Plans:
**Wave 1**

- [x] 02-01-PLAN.md — Pure-fn foundation: RingBuffer (2048-sample O(1) ring buffer, Pitfall-2 prevention) + pitch-utils (cents/octave-error/note-name math for SC2) + install pitchy@4.1.0 (AUDIO-03 foundation)

**Wave 2** *(blocked on Wave 1 completion)*

- [x] 02-02-PLAN.md — PitchDetectorEngine (pitchy/MPM push→onResult, 0.9 clarity gate D-03/D-04) + SC2/SC3 offline corpus + main.ts end-to-end wiring (Hz DOM readout, rAF-tick integration, SC4 latency probe) + blocking SC4 real-device sign-off checkpoint (AUDIO-03, SC1–SC4)

### Phase 3: 可视化与反馈（Visualization + Feedback）

**Goal**: 用户唱歌时，能实时在屏幕上看到自己音高的滚动曲线、当前唱到的音名（如 C4、F#5）、与目标音的对比（准/偏高/偏低用颜色区分），并能播放参考音辅助找准——MVP 成功标准「实时音高可视化跑起来」在此阶段对用户变得可见。
**Mode**: mvp
**Depends on**: Phase 2
**Requirements**: VIS-01, VIS-02, VIS-03, VIS-04, VIS-05
**Success Criteria** (what must be TRUE):

  1. 用户唱歌时，应用通过 Canvas + requestAnimationFrame 实时滚动绘制音高曲线（从主线程外的环形缓冲读取，不阻塞音频处理），曲线流畅无卡顿
  2. 用户唱歌时，应用实时显示当前唱到的音名与八度（如 C4、F#5）
  3. 用户可触发参考音播放（Web Audio 振荡器），辅助找准目标音高
  4. 当目标音高存在时，应用在曲线上叠加目标线，并用颜色区分「准了 / 偏高 / 偏低」，反馈在被显示之前先经过八度误差剔除（VIS-04：避免把正确的音误判为错误）
  5. 在静音或噪声场景下，可视化不出现明显的鬼点/抖动（依赖 Phase 2 的门控 + 本阶段平滑）

**Plans**: 2/2 plans complete

**Wave 1**

- [x] 03-01-PLAN.md — Pure-fn foundation: OctaveSuppressor (VIS-04 / D-08 median-of-5 + Phase 2 isOctaveError reuse) + PitchResultBuffer (VIS-01 / D-03 10s window + D-04 null-gap retention + Pitfall 7 cap=512) + piano-roll (VIS-01 / D-02 log2 Hz→Y C3..C6) + feedback-color (VIS-03 / D-06 color boundaries) + pitch-readout VIS-02 upgrade

**Wave 2** *(blocked on Wave 1 completion)*

- [x] 03-02-PLAN.md — Integration + human sign-off: PitchCurve Canvas driver (VIS-01/VIS-03) + ReferenceToneControl (VIS-05 / D-09/D-10/D-11 click-free sine) + AudioPipelineHandle.ctx extension (planner decision) + main.ts startRafLoop wiring (CF-06 — suppressor→buffer→redraw in same tick, Pitfall 8 ordering) + index.html canvas + reference controls + blocking SC5 real-voice visual sign-off

### Phase 4: 练习框架与首个模式（Exercise Framework + First Mode）

**Goal**: 用户可进行一次端到端、真正可玩的「音高匹配」练习（系统给目标音 → 用户跟唱 → 实时对比 → 给出准/偏高/偏低反馈 → 给出得分），并且这一具体实现背后已抽出可插拔的 ExerciseMode / TargetProvider / ScoringStrategy 接口，使新增模式无需改动核心管线。
**Mode**: mvp
**Depends on**: Phase 3
**Requirements**: EXER-01, EXER-02
**Success Criteria** (what must be TRUE):

  1. 用户可完成一次端到端「音高匹配」练习：系统给出目标音 → 用户跟唱 → 应用实时对比 → 给出准/偏高/偏低反馈 → 给出得分
  2. 应用提供可插拔的练习框架接口（ExerciseMode / TargetProvider / ScoringStrategy），使得新增一个练习模式无需改动核心音频管线（接口已用一个真实实现验证过，而非空抽象）
  3. 在一次完整「音高匹配」练习中，反馈与得分基于经过八度误差剔除的对比结果，不会把正确的音误判为错误

**Plans**: 2/2 plans complete

Plans:

**Wave 1**

- [x] 04-01-PLAN.md — Pure-fn EXER-01 interface foundation + SC2 single-real-implementation validation: types.ts (Target/Score/Grade) + target-provider.ts (TargetProvider + ConstantTargetProvider with A4_HZ single-source-of-truth import) + scoring-strategy.ts (ScoringStrategy + AccuracyScorer + isInTune + classifyGrade, D-09 ±10 boundary, D-11 null-not-denominator + minVoiced=15, D-14 O(1) streaming counters) + exercise-mode.ts (ExerciseMode + PitchMatchMode, D-06 10s state machine, D-07 abort-on-reset, D-15 main.ts-knows-only-mode.tick) + 3 Wave-0 unit-test files (EXER-01, SC2, D-01/D-02/D-06/D-07/D-09/D-11/D-13/D-14/D-15 unit-testable; autonomous:true)

**Wave 2** *(blocked on Wave 1 completion)*

- [x] 04-02-PLAN.md — Integration + SC1/SC3 real-voice sign-off APPROVED: ScoreDisplay DOM driver class (mirrors PitchReadout, textContent-only T-03-04, CF-08 Chinese 准确率：/完成) + main.ts 5 insertion points (onResult chain mode.tick after buffer.append per Pitfall 8/SC3; startRafLoop tick isFinished polling with Pitfall 4 getResult-before-reset ordering; startCapture construction; releaseMicKeepCaptureFlag T-02-07 reset ordering; wireExerciseControls + helpers) + index.html practice-controls block. **Task 3 SC1/SC3/D-03/D-07/D-08 real-voice device sign-off APPROVED** on real PC + microphone over mkcert HTTPS — OctaveSuppressor median-of-5 folded A3-against-A4 octave error per SC3, no sustained false-flat regression, constants kept unchanged. Commits: cf1a9e2 RED, d96a5ff GREEN, 32d908b integration, a42b27a docs. 260/265 tests pass, build + tsc exit 0, all 4 Pitfall grep gates green.

### Phase 5: 练习闭环与持久化（Practice Loop + Persistence）

**Goal**: 用户在一次练习结束后可一键重练同一内容、反复练习直到满意，且练习结果（得分等派生数据，不含原始音频）被保存到浏览器本地——闭环了「训练器」所开启的练习循环。
**Mode**: mvp
**Depends on**: Phase 4
**Requirements**: LOOP-01, PERS-01, PERS-02
**Success Criteria** (what must be TRUE):

  1. 用户在一次练习结束后，可通过一键「重练」立即以相同内容再次练习，反复进行直到满意
  2. 应用把练习结果（得分等派生数据，不含原始音频）保存到浏览器 localStorage，用户刷新/重开页面后结果仍在
  3. 数据 schema 向前兼容：为未来云同步预留扩展空间，后续接入云同步时无需重写本地存储层
  4. localStorage 写入不发生在音频帧处理路径上（不阻塞检测/可视化）

**Plans**: 2 plans

Plans:

**Wave 1**

- [ ] 05-01-PLAN.md — LOOP-01 slice: add `resetPracticeToggleToFreeMode(els)` helper to main.ts + wire into the isFinished branch (between `scoreDisplay.setFinal` and `practiceActive = false`) so one-tap re-practice works after a normal 10s finish; blocking SC1 real-device sign-off checkpoint (LOOP-01)

**Wave 2** *(blocked on Wave 1 completion — both plans modify src/main.ts isFinished branch)*

- [ ] 05-02-PLAN.md — PERS-01 + PERS-02 + SC4 slice: Wave-0 unit tests for the store (RED); new `src/persistence/practice-store.ts` (loadAll/append/prune/migrate + try/catch + versioned envelope + zero src/audio imports); main.ts integration at two points (loadAll in wireUi per D-12; queueMicrotask-persist in isFinished between getResult and reset per D-04/D-10/D-11/Pitfall 4); blocking SC2 real-device DevTools sign-off checkpoint (PERS-01, PERS-02)

### Phase 6: 移动/权限 UX 与加固（Mobile/Permission UX + Polish）

**Goal**: 应用在现代桌面与移动浏览器上都能用，特别针对 iOS Safari 做加固（权限拒绝后无重弹的恢复引导、麦克风正确释放），提供清晰的麦克风权限引导页与拒绝恢复指引，并提供 HTTPS 部署配置保证生产环境可用——权限 UX 不被推迟到「润色」，因为在 iOS 上它决定应用能否工作。
**Mode**: mvp
**Depends on**: Phase 5
**Requirements**: PLAT-01, PLAT-02, PLAT-03, PLAT-04
**Success Criteria** (what must be TRUE):

  1. 应用在现代桌面与移动浏览器（Chrome / Safari / Firefox）上端到端可用（采集 → 检测 → 可视化 → 反馈 → 练习 → 持久化全链路）
  2. 应用提供麦克风权限引导页，并在权限被拒（NotAllowedError）时给出针对设备特定的恢复指引（不只是一句「请授权」）
  3. 应用针对 iOS Safari 做加固：权限拒绝后无重弹的恢复引导可用、麦克风在练习结束/页面隐藏时正确释放
  4. 应用提供 HTTPS 部署配置（如 Vercel/Netlify），保证麦克风 API 在生产环境可用（不是只在 localhost 上工作）

**Plans**: TBD

Plans:

- [ ] 06-01: TBD
- [ ] 06-02: TBD

## Progress

**Execution Order:**
Phases execute in numeric order: 1 → 2 → 3 → 4 → 5 → 6

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. 音频管线地基 | 2/2 | Complete    | 2026-06-26 |
| 2. 音高检测算法 | 2/2 | Complete    | 2026-06-30 |
| 3. 可视化与反馈 | 2/2 | Complete    | 2026-07-04 |
| 4. 练习框架与首个模式 | 2/2 | Complete    | 2026-07-04 |
| 5. 练习闭环与持久化 | 0/TBD | Not started | - |
| 6. 移动/权限 UX 与加固 | 0/TBD | Not started | - |

---

## Coverage & Notes

**v1 Requirement Coverage: 20/20 mapped ✓ (no orphans, no duplicates)**

| Phase | Requirements |
|-------|--------------|
| 1. 音频管线地基 | AUDIO-01, AUDIO-02, AUDIO-04, AUDIO-05, AUDIO-06 |
| 2. 音高检测算法 | AUDIO-03 |
| 3. 可视化与反馈 | VIS-01, VIS-02, VIS-03, VIS-04, VIS-05 |
| 4. 练习框架与首个模式 | EXER-01, EXER-02 |
| 5. 练习闭环与持久化 | LOOP-01, PERS-01, PERS-02 |
| 6. 移动/权限 UX 与加固 | PLAT-01, PLAT-02, PLAT-03, PLAT-04 |

**v1.x Requirements (deferred, NOT force-mapped into v1 phases):**

- EXER-03: 音阶练声模式
- EXER-04: 可调难度/容差
- HIST-01: 练习历史与成绩查看

These will be scheduled in a near-term milestone after the v1 spine is validated with real users (research Phase 7+ territory).

**Vertical MVP note:** Every phase delivers an end-to-end user capability, not a standalone technical layer. Phase 1 alone gives a verifiable pipeline on real devices; each subsequent phase extends the spine with a capability the user can observe.

**Research flags (for plan-phase):** Phases 1 and 2 are HIGH research-need (AudioWorklet/Worker/lifecycle architecture; YIN/MPM accuracy calibration). Phase 6 is MEDIUM (iOS Safari permission model, recovery-UI patterns). Phases 3, 4, 5 follow standard documented patterns.
