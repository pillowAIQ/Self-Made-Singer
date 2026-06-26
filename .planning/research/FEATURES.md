# Feature Research

**Domain:** Real-time vocal/singing training web app (browser-based, pitch detection + visualization + feedback)
**Researched:** 2026-06-26
**Confidence:** HIGH (cross-verified across 8+ competitor products, multiple review roundups, Reddit teacher discussions, and app store listings)

## Feature Landscape

This map is built from analyzing the core pipelines of Vanido, Sing Sharp, Riyaz, Vocal Pitch Monitor, Singscope, Nail the Pitch, Singing Carrots, PitchReader, Smule Sing!, plus ear-training apps (Earpeggio, The Ear Gym, Perfect Ear, Functional Ear Trainer, Theta Music Trainer) and vocal-range tools (ToneGym, Sing Whiz, Vocaberry).

The key insight: **every serious vocal-training product shares one pipeline** — `microphone capture → real-time pitch detection → pitch visualization → comparison against a target → feedback/scoring`. What differs is (a) where the target comes from, (b) how feedback is framed, and (c) the curriculum/motivation layer on top. Self-Made-Singer's PROJECT.md already identifies this pipeline as the core; the research confirms it is non-negotiable table stakes.

### Table Stakes (Users Expect These)

Features users assume exist. Missing any of these = the product feels broken or toy-like. Note: several "table stakes" items are still **deferred past MVP** in PROJECT.md (e.g. comparison/scoring) — that is fine for internal milestones, but for a *public* launch all of the below must exist.

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| Microphone capture (getUserMedia) | No mic = no training. Every competitor has this. | LOW | Standard Web Audio API + AudioContext. HTTPS/localhost required. |
| Real-time pitch detection (YIN/pYIN) | The entire value prop. Without it nothing else works. | HIGH | Core algorithmic complexity. YIN in time domain is the proven browser-viable starting point per PROJECT.md. |
| Real-time pitch curve visualization | Users need to *see* their pitch trace as they sing. Present in 100% of surveyed products (Singscope, Vocal Pitch Monitor, Singing Carrots, PitchReader, Nail the Pitch). | MEDIUM | Canvas or SVG, time on x-axis, pitch on y-axis. Must not jank — render off main thread if needed. |
| Target pitch/melody overlay | A pitch curve alone is a *monitor*, not a *trainer*. Users expect to see the target line they're trying to match. | MEDIUM | Render target line on same canvas as user curve. PROJECT.md marks this post-MVP; for public launch it is table stakes. |
| Instant feedback (sharp/flat/on-pitch) | "Did I get it right?" — without this the user is just guessing. Vanido, Sing Sharp, Riyaz, Nail the Pitch all do this. | MEDIUM | Color-code segments of the curve; compute cents deviation from target. |
| Play / reference tone generation | User needs to hear the target note/melody before or while singing. Every training app plays the exercise. | MEDIUM | Web Audio API oscillator or sampled instrument. Low-latency scheduling is the gotcha. |
| Vocal range detection | Vanido, Sing Sharp, Riyaz, Singing Carrots, ToneGym, Sing Whiz, Vocaberry all do this. It personalizes everything downstream. | MEDIUM | Walk user up/down scales, track min/max detected pitch, classify SATB. |
| At least one structured exercise type | A training app with only "sing freely" feels empty. Minimum: pitch-matching or scale sing-along. | MEDIUM | PROJECT.md wants the pipeline abstracted so exercise type is a pluggable module — good, keep it. |
| Session result saved locally | Users expect to see their last attempt. localStorage per PROJECT.md v1. | LOW | localStorage; structure data so cloud-sync can be added later without migration pain. |
| Replay / re-practice same exercise | "Try again" is the core practice loop. Trivial to trigger but must be a first-class affordance. | LOW | Reset state, restart capture. |
| Mic-permission onboarding + browser support | First-run failure here = user leaves. Mobile Safari/Chrome quirks are real. | MEDIUM | Handle permission denial gracefully; show "use Chrome/Safari" guidance; test HTTPS. |
| Visual indication of detected note name + octave | Singers think in note names (C4, F#5), not raw Hz. | LOW | Hz→note conversion is trivial; display alongside curve. |

### Differentiators (Competitive Advantage)

Where Self-Made-Singer can win. These align with the Core Value in PROJECT.md (real-time pitch detection + visualization + instant corrective feedback) and lean into the **browser-native, no-install, no-account** position that most competitors (who are native mobile apps with login walls) cannot easily match.

| Feature | Value Proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| Zero-friction browser launch (no app install, no account) | Smule, Vanido, Sing Sharp, Riyaz are all native-app installs with onboarding/paywalls. A user can be singing within 5 seconds of opening the URL. This is the single biggest wedge. | LOW (product discipline) | The "anti-feature" is the feature — resist adding login/upload/onboarding gates. |
| Sub-100ms perceived latency on pitch feedback | Most competitors feel laggy on mid-range phones. Nailing Web Audio + AudioWorklet + render pipeline so feedback feels instantaneous is a real, defensible moat. | HIGH | This is engineering, not features — but it shows up *as* a feature to users. Flag as a research-heavy phase. |
| Plug-in exercise framework (scale / sing-along / hear-and-repeat) | PROJECT.md already specifies this. Most competitors hardcode their exercises. A clean "target source + scoring logic" plugin interface lets new exercise types ship fast and lets others contribute. | MEDIUM | Architectural decision, not just a feature. Do it early. |
| Hear-and-repeat (call-and-response) mode | Distinct from "sing along with a playing target." App plays a phrase, stops, user must reproduce it from memory. Combines ear training with singing — bridges the passive-listening ear-training apps (Functional Ear Trainer, Perfect Ear) and active singing apps. Few products do this well. | MEDIUM-HIGH | Requires accurate phrase playback + recording-window state machine. |
| Detailed post-session breakdown (per-note accuracy, problem spots) | Most apps give a single score. Showing "you were flat on the leap from C4 to G4 by ~30 cents, 3 times" is genuinely useful and rare. | MEDIUM | Segment the curve by note, aggregate deviations. Reuses comparison data. |
| Privacy-first (audio never leaves device) | No cloud upload, no account, no recordings stored server-side. A genuine selling point vs karaoke/social apps that monetize recordings. | LOW | Comes free from the v1 architecture — *market it*. |
| Cross-device consistency (phone + desktop, same URL) | Native-app competitors split your progress across an iOS/Android device. A PWA-style web app works everywhere the user is. | MEDIUM | Responsive UI + eventually cloud-sync (v2). For v1, at least don't break on mobile. |
| Customizable target source (bring your own melody) | Power users want to practice specific songs/phrases. Letting users paste a melody or load a file is rare in beginner-focused apps. | MEDIUM-HIGH | Defer past v1.x but design the target-source interface to allow it. |
| Tunable tolerance / difficulty | Beginners need a wider "on pitch" window; advanced users want strict cents-grading. Few apps expose this. | LOW | A slider; reuses the same comparison logic. |

### Anti-Features (Commonly Requested, Often Problematic)

Things that sound good in a feature list but would derail v1 or contradict the product's core value. PROJECT.md already excludes several of these — this section reinforces *why* with evidence from competitor mistakes.

| Feature | Why Requested | Why Problematic | Alternative |
|---------|---------------|-----------------|-------------|
| Karaoke song library with lyrics | "I want to practice real songs." Users see Smule's 15M songs and expect it. | Licensing cost is enormous; building a synced-lyrics + backing-track pipeline is a separate company. Smule is a *different product category* (social karaoke), not a trainer. It will capsize v1 scope. | Provide scale/arpeggio/phrase exercises and a *custom melody import* interface. Let users bring their own target. |
| Social / async duets / sharing | "Let me sing with friends." Smule's core draw. | Requires accounts, backend, media storage, moderation, and a social graph. Directly conflicts with the no-account, privacy-first differentiator. Social features are also the most-abandoned feature in habit apps. | v1: local-only. v2+: optional share-link to a rendered pitch-curve image (no audio upload) if demand appears. |
| AI vocal technique analysis (breathy tone, vibrato, resonance) | "Tell me *how* I sound, not just pitch." Sing Sharp markets this. | Needs labeled training data + ML model + inference pipeline. Accuracy is dubious and unverified — risks the credibility complaint users already levy at competitors. PROJECT.md correctly defers to v2+. | Stick to objective, verifiable signal (pitch/fundamental frequency). Be honest about what the app measures. |
| Accounts + cloud sync | "I want my progress on all my devices." | Adds auth, backend, GDPR/data-handling, and a login wall that kills the zero-friction differentiator. | v1: localStorage. Design the data layer so sync can be layered on without a rewrite. |
| Video lessons / vocal coach videos | Sing Sharp and Riyaz lean on this heavily. | Production cost is high, content rots, and it shifts the product from a *tool* to a *course*. Also triggers the "is the instructor actually qualified?" credibility complaint. | Keep the app a focused instrument. Link out to curated external resources if users want coaching. |
| Gamification-heavy streaks/badges/XP | "Keep me motivated." Vanido, Voice Training do this. | Streaks are widely documented to *fail* at behavior change and create anxiety/abandonment when broken. Medium's "Streaks: The Gamification Feature Everyone Gets Wrong" covers this. For a practice tool, honest progress data beats coercive streaks. | Show real progress (range over time, accuracy trend). Optional, non-punitive practice calendar at most. |
| Scoring that pretends to be a vocal coach | "Give me a grade like a teacher would." | Apps universally get dinged for "can't replace a real coach" and "questionable credibility." A confident "A+" on bad technique misleads. | Grade only what's measurable (pitch accuracy vs target), label it as such, and explicitly say it's not a technique assessment. |
| Forced review prompts / aggressive monetization | Drives app-store ranking. | One of the top complaints in app reviews ("forced to write a review to continue"). Toxic to retention. | Don't do it. Ever. |
| Breath support / sustained-note measurement | "Track my breath control." Sing Sharp/Riyaz market it. | Reliably measuring breath support from a mic signal alone is not a solved problem; results are noisy. Risks the inaccurate-feedback complaint. | Show sustained-note *pitch stability* (which is measurable) and let the user infer breath issues. |
| Background-music / full-band feedback over a song | "Grade me singing over a real backing track." | Polyphonic pitch detection (separating voice from instruments) is far harder than monophonic YIN. Will produce wrong notes and erode trust. | Exercises use isolated target tones / simple synthesized accompaniment. |

## Feature Dependencies

```
[Microphone capture (getUserMedia)]
    └──requires──> [HTTPS/localhost hosting]
    └──enables──> [Real-time pitch detection (YIN)]
                      └──enables──> [Pitch curve visualization]
                                        └──enables──> [Target overlay]
                                                          └──enables──> [Sharp/flat feedback]
                                                                          └──enables──> [Per-note scoring]
                                        └──enables──> [Vocal range detection] (walk-up test)

[Reference tone playback]
    └──requires──> [Web Audio low-latency scheduling]
    └──enables──> [Exercise framework]
                      ├─branches──> [Scale sing-along mode]
                      ├─branches──> [Pitch-matching mode]
                      └─branches──> [Hear-and-repeat mode] ──requires──> [Record window state machine]

[Session result storage (localStorage)]
    └──enables──> [Replay same exercise]
    └──enables──> [Progress over time view] ──enhances──> user retention

[Vocal range detection] ──enhances──> [Exercise framework] (personalizes keys/ranges)

[Plug-in target-source interface]
    └──enables──> [Custom melody import] (v1.x)

[Cloud sync] (v2+) ──conflicts──> [No-account / privacy-first differentiator]
[Social duets] (v2+) ──conflicts──> [No-account / privacy-first differentiator]
[AI technique analysis] (v2+) ──conflicts──> [Honest-measurement positioning]
```

### Dependency Notes

- **Pitch visualization requires pitch detection requires mic capture.** This is the spine. Every phase must extend this spine, not branch away from it. PROJECT.md already nails this ordering.
- **Vocal range detection enhances the exercise framework** by letting exercises auto-transpose to the user's comfortable range. Build the framework first, wire range-detection in as an enhancement.
- **Hear-and-repeat mode requires a record-window state machine** that the other two modes don't — it's the highest-complexity exercise type and the strongest differentiator. Sequence it last among the three exercise modes.
- **Cloud sync / social / AI analysis each conflict with the v1 differentiators** (no-account, privacy, honest measurement). They aren't just "later features" — adding them partially *destroys* the v1 positioning. Treat them as a separate product decision at v2, not a backlog item.
- **Scoring depends on target overlay depends on visualization.** Don't try to ship scoring before the target-overlay layer exists; PROJECT.md correctly sequences comparison/feedback after MVP.

## MVP Definition

### Launch With (v1)

The MVP success criterion from PROJECT.md is "real-time pitch visualization running." That is the *internal* milestone. The list below is the **minimum for a public launch** — it is the table-stakes spine plus the one differentiator (zero-friction) that costs almost nothing.

- [ ] Microphone capture via getUserMedia with graceful permission-denial UX — without this nothing works.
- [ ] Real-time monophonic pitch detection (YIN) running per audio frame without blocking UI — the core engine.
- [ ] Real-time pitch-curve visualization (Canvas, time × pitch) with detected note name + octave — the "it actually works" proof.
- [ ] Reference tone / simple exercise playback (Web Audio) — so the user has a target to match.
- [ ] One exercise mode end-to-end (pitch-matching is the simplest) — validates the plug-in exercise interface.
- [ ] Target-pitch overlay + sharp/flat/on-paint color-coded feedback — turns the monitor into a trainer.
- [ ] "Try again" replay loop + result saved to localStorage — closes the practice loop.
- [ ] Zero-account, zero-install, HTTPS-hosted, mobile + desktop browser support — the core differentiator.

### Add After Validation (v1.x)

Once the spine is proven with real users.

- [ ] Vocal range detection + auto-transpose — trigger: users hit ceiling/floor on fixed-range exercises.
- [ ] Scale sing-along mode + hear-and-repeat mode — trigger: exercise-framework interface proven stable; users want variety.
- [ ] Per-note post-session breakdown (problem-spot highlighting) — trigger: users ask "where did I go wrong?"
- [ ] Tunable difficulty/tolerance slider — trigger: beginners find it too strict, advanced users too loose.
- [ ] Practice calendar / accuracy-over-time trend (non-punitive) — trigger: users want to see progress, not streaks.
- [ ] Custom melody import — trigger: power users want to practice specific material.

### Future Consideration (v2+)

Defer until product-market fit is established **and** the team explicitly decides to give up the corresponding v1 differentiator.

- [ ] Accounts + optional cloud sync — gives up "no account." Only worth it if cross-device demand is loud.
- [ ] AI vocal-technique analysis — gives up "honest measurement." Only worth it if a credible, validated model exists.
- [ ] Social/share features — gives up "privacy-first." Treat as a separate product decision, not an incremental add.
- [ ] Licensed song library — enormous cost/complexity; consider partnerships rather than building.

## Feature Prioritization Matrix

| Feature | User Value | Implementation Cost | Priority |
|---------|------------|---------------------|----------|
| Mic capture | HIGH | LOW | P1 |
| Real-time pitch detection (YIN) | HIGH | HIGH | P1 |
| Pitch curve visualization | HIGH | MEDIUM | P1 |
| Reference tone playback | HIGH | MEDIUM | P1 |
| Target overlay + sharp/flat feedback | HIGH | MEDIUM | P1 |
| Replay loop + localStorage result | HIGH | LOW | P1 |
| Zero-account browser launch | HIGH | LOW (discipline) | P1 |
| Plug-in exercise framework | HIGH | MEDIUM | P1 (architectural — do early) |
| Pitch-matching mode | HIGH | LOW | P1 |
| Vocal range detection | MEDIUM | MEDIUM | P2 |
| Scale sing-along mode | MEDIUM | MEDIUM | P2 |
| Hear-and-repeat mode | HIGH | HIGH | P2 (differentiator, but complex) |
| Per-note post-session breakdown | MEDIUM | MEDIUM | P2 |
| Tunable difficulty | LOW | LOW | P2 |
| Custom melody import | MEDIUM | MEDIUM-HIGH | P3 |
| Progress-over-time trend view | MEDIUM | LOW-MEDIUM | P3 |
| Cloud sync | MEDIUM | HIGH | P3 (v2) |
| AI technique analysis | LOW | HIGH | P3 (v2+, risky) |
| Social/duets | LOW | HIGH | Anti-feature for v1 |
| Karaoke song library | LOW | VERY HIGH | Anti-feature for v1 |

**Priority key:**
- P1: Must have for launch
- P2: Should have, add when possible
- P3: Nice to have, future consideration

## Competitor Feature Analysis

| Feature | Vanido | Sing Sharp | Riyaz | Vocal Pitch Monitor | Singing Carrots (web) | Smule | Our Approach (v1) |
|---------|--------|-----------|-------|---------------------|----------------------|-------|-------------------|
| Real-time pitch curve | Yes | Yes | Yes | Yes (core) | Yes | Partial | Yes (core) |
| Vocal range detection | Yes | Yes | Yes | No | Yes | No | v1.x |
| Structured exercises | Daily 3 | AI-curated | Thousands | None | Some | None | Plug-in framework |
| Video lessons | No | Yes | Yes | No | No | No | None (link out) |
| Gamification/streaks | Yes | Yes | Yes | No | Light | Social | None (honest progress) |
| Song library | No | Samples | Genre lessons | No | Some | 15M+ | None / custom import |
| Social/duets | No | No | No | No | No | Core | None |
| Account required | Optional | Yes | Yes | No | Optional | Yes | No (differentiator) |
| Platform | iOS | iOS/Android | iOS/Android | Android | Web | iOS/Android | Web (cross-device) |
| Breath support | No | Yes | Yes | No | No | No | No (unreliable signal) |
| AI technique analysis | No | Marketed | No | No | No | No | No (honest-measure stance) |
| Ear training integrated | Light | No | Solfege | No | Some | No | Hear-and-repeat mode (v1.x) |
| Privacy (audio on device) | Unknown | Unknown | Unknown | Yes | Unknown | No (uploaded) | Yes (differentiator) |

**Pattern:** Native-app competitors are strong on curriculum breadth but weak on friction (install + account + paywall) and privacy. The web competitors (Singing Carrots, PitchReader) are light on curriculum. **The open lane is a zero-friction, privacy-first web app with a clean plug-in exercise framework and honest, detailed pitch feedback.**

## Sources

- Vanido, Sing Sharp, Riyaz, Vocal Pitch Monitor — feature analysis via app store listings and review roundups (HIGH confidence, cross-verified across multiple roundups).
- [Singscope (App Store)](https://apps.apple.com/us/app/singscope/id944309175) — real-time pitch graph with pan/zoom.
- [Nail the Pitch](https://apps.apple.com/us/app/nail-the-pitch-vocal-monitor/id1486640549) — real-time note identification.
- [Singing Carrots pitch monitor & range test](https://singingcarrots.com/pitch-monitor/) — browser-based reference implementation.
- [PitchReader](https://pitchreader.com/) — browser-based real-time pitch detection.
- [Best Learn-to-Sing Apps 2026 — Singing Carrots Blog](https://blog.singingcarrots.com/best-learn-to-sing-apps-2026/) — competitive roundup.
- [Best Singing Apps — American Songwriter](https://americansongwriter.com/best-singing-apps/) — feature expectations (goal-based tracking, real-time feedback).
- [Smule (Wikipedia)](https://en.wikipedia.org/wiki/Smule_(app)) and [Smule.com](https://www.smule.com/) — social/karaoke feature scope.
- [Smule video duets — VentureBeat](https://venturebeat.com/ai/smule-adds-video-duets-to-its-sing-karaoke-mobile-app) — async social singing mechanics.
- [SingTrue — Musical U](https://www.musical-u.com/apps/singtrue/) — gamified in-tune training.
- Ear-training apps: [Earpeggio](https://apps.apple.com/us/app/earpeggio/id884775105), [The Ear Gym](https://play.google.com/store/apps/details?id=com.franciscop.francisco.eargym), Functional Ear Trainer, Perfect Ear, [Theta Music Trainer](https://trainer.thetamusic.com/en/content/music-training-games) — passive-listening ear-training feature set (HIGH confidence).
- Vocal range tools: [ToneGym vocal range test](https://www.tonegym.co/tool/item?id=vocal-range-test-tool), [Singing Carrots range test](https://singingcarrots.com/range-test), [Sing Whiz](https://singwhiz.app/) — range-detection UX patterns.
- [Reddit r/singing: "Are any of the singing apps legit?"](https://www.reddit.com/r/singing/comments/1hgqxnk/are_any_of_the_singing_apps_legit/) — user trust/credibility complaints.
- [Reddit r/singing: vocal range apps](https://www.reddit.com/r/singing/comments/rfql3t/vocal_range_app_can_show_you_your_notes_and_range/) — range-app expectations.
- [Sing Sharp Google Play reviews](https://play.google.com/store/apps/details?id=com.harmonynetwork.singsharp&hl=en_US) — "skips fundamentals," "risk of vocal strain," "presenter can't sing" complaints.
- [Streaks: The Gamification Feature Everyone Gets Wrong — Medium](https://medium.com/design-bootcamp/streaks-the-gamification-feature-everyone-gets-wrong-6506e46fa9ca) — evidence for anti-streaks stance (MEDIUM confidence — single source but well-argued and consistent with broader gamification literature).
- [ToneGym Vocal Warmup tool](https://www.tonegym.co/tool/item?id=vocal-warmup) — closest browser-based warm-up reference.

---
*Feature research for: real-time vocal/singing training web app*
*Researched: 2026-06-26*
