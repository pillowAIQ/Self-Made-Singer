# Requirements: Self-Made-Singer

**Defined:** 2026-06-26
**Core Value:** 让用户对着麦克风唱歌时，能实时看到自己的音高、知道哪里不准、并立即得到纠正反馈

## v1 Requirements

Requirements for initial release. Each maps to roadmap phases.

### Audio Pipeline（音频采集与核心管线）

- [ ] **AUDIO-01**: 用户授权后，应用通过 getUserMedia 采集麦克风音频（显式禁用 echoCancellation/autoGainControl/noiseSuppression，避免扭曲音高）
- [ ] **AUDIO-02**: 应用通过 AudioWorklet 在音频渲染线程上处理音频，不阻塞 UI 主线程
- [ ] **AUDIO-03**: 应用对采集的音频实时执行音高检测（基于 pitchy / MPM 算法），逐帧输出 (Hz, 置信度, 时间戳)
- [ ] **AUDIO-04**: AudioContext 在用户手势（如点击"开始"）内懒创建，并在 suspended 时能 resume
- [ ] **AUDIO-05**: 应用检测安全上下文（isSecureContext），非 HTTPS/localhost 时给出清晰错误提示
- [ ] **AUDIO-06**: 应用在练习结束/页面隐藏（visibilitychange）时正确释放麦克风流，保护隐私

### Visualization & Feedback（可视化与反馈）

- [ ] **VIS-01**: 应用通过 Canvas + requestAnimationFrame 实时滚动绘制用户音高曲线（从主线程外的环形缓冲读取，不阻塞音频）
- [ ] **VIS-02**: 应用实时显示当前唱到的音名与八度（如 C4、F#5）
- [ ] **VIS-03**: 应用在音高曲线上叠加目标音高线，并用颜色区分「准了 / 偏高 / 偏低」
- [ ] **VIS-04**: 应用在把检测结果用于反馈之前，先做八度误差剔除（避免把正确的音误判为错误）
- [ ] **VIS-05**: 用户可触发参考音播放（Web Audio 振荡器），辅助找准目标音高

### Exercise Framework & Mode（练习框架与练习模式）

- [ ] **EXER-01**: 应用提供可插拔的练习框架接口（ExerciseMode / TargetProvider / ScoringStrategy），使新增模式无需改动核心管线
- [ ] **EXER-02**: 用户可进行「音高匹配」练习模式：系统给出目标音 → 用户跟唱 → 实时对比 → 给出准/偏高/偏低反馈 → 给出得分（端到端可玩）

### Practice Loop & Persistence（练习闭环与数据）

- [ ] **LOOP-01**: 用户在一次练习结束后可一键重练同一内容，反复练习直到满意
- [ ] **PERS-01**: 应用把练习结果（得分等派生数据，不含原始音频）保存到浏览器 localStorage
- [ ] **PERS-02**: 数据 schema 向前兼容，为未来云同步预留扩展空间

### Platform & Usability（平台与可用性）

- [ ] **PLAT-01**: 应用在现代桌面与移动浏览器（Chrome / Safari / Firefox）上可用
- [ ] **PLAT-02**: 应用针对 iOS Safari 做加固处理（权限拒绝后无重弹的恢复引导、麦克风正确释放等）
- [ ] **PLAT-03**: 应用提供麦克风权限引导页，并在权限被拒（NotAllowedError）时给出设备特定的恢复指引
- [ ] **PLAT-04**: 应用提供 HTTPS 部署配置（如 Vercel/Netlify），保证麦克风 API 在生产环境可用

## v1.x Requirements

Deferred to a near-term release after the v1 spine is validated with real users.

### Exercise Modes（练习模式扩展）

- **EXER-03**: 用户可进行「音阶练声」练习模式（向上/向下唱指定音阶，逐音评分）
- **EXER-04**: 用户可调节难度/容差（初学者宽窗口、进阶者严格 cents 评分）

### Data & History（数据与历史）

- **HIST-01**: 用户可查看练习历史与成绩（每次练习的得分、准确率、薄弱音区）

## v2 Requirements

Deferred to future release. Tracked but not in current roadmap.

### Advanced Modes（高级模式）

- **ADV-01**: 用户可进行「听音复唱」模式（系统播放参考音 → 用户复唱 → 判断准确度；需录音窗口状态机，最高复杂度）
- **ADV-02**: 应用检测用户音域并自动转调，把练习内容调整到适合用户舒适的音区
- **ADV-03**: 应用提供逐音赛后分解（如"在 C4→G4 跨度上偏低约 30 cents，共 3 次"）
- **ADV-04**: 用户可导入自定义旋律作为练习目标（通过 TargetProvider 接口）

## Out of Scope

Explicitly excluded. Documented to prevent scope creep.

| Feature | Reason |
|---------|--------|
| 后端与账号系统 | v1 纯前端，账号与云同步会破坏"零账号、隐私优先"的差异化定位；留待 v2+ 作为独立产品决策 |
| AI 发声方式/声音特质分析（气声、颤音、共鸣、气息支撑） | 需要训练数据和 ML 模型，准确度不可靠，且会损害"诚实测量"的可信度；留待未来且需独立验证 |
| 卡拉 OK 点歌库 / 带歌词的跟唱伴奏 | 涉及版权授权与歌词同步，属于另一类产品（复杂度与成本极高） |
| 社交 / 对唱二重唱 / 分享 | 需要后端，且与"隐私优先（音频不离设备）"的定位直接冲突 |
| 视频声乐教学课程 | 非核心功能，属于内容运营而非训练管线 |
| 重度连胜/徽章游戏化 | 设计文献表明其对行为改变无效，且偏离核心训练价值 |
| 多声部/带伴奏音轨的音高反馈 | 技术上未解决，且会降低单声道检测准确度 |
| 原生手机 App（iOS/Android 原生） | 先 Web-first，移动端通过浏览器访问；v1 不做原生开发 |

## Traceability

Which phases cover which requirements. Updated during roadmap creation.

| Requirement | Phase | Status |
|-------------|-------|--------|
| AUDIO-01 | (pending roadmap) | Pending |
| AUDIO-02 | (pending roadmap) | Pending |
| AUDIO-03 | (pending roadmap) | Pending |
| AUDIO-04 | (pending roadmap) | Pending |
| AUDIO-05 | (pending roadmap) | Pending |
| AUDIO-06 | (pending roadmap) | Pending |
| VIS-01 | (pending roadmap) | Pending |
| VIS-02 | (pending roadmap) | Pending |
| VIS-03 | (pending roadmap) | Pending |
| VIS-04 | (pending roadmap) | Pending |
| VIS-05 | (pending roadmap) | Pending |
| EXER-01 | (pending roadmap) | Pending |
| EXER-02 | (pending roadmap) | Pending |
| LOOP-01 | (pending roadmap) | Pending |
| PERS-01 | (pending roadmap) | Pending |
| PERS-02 | (pending roadmap) | Pending |
| PLAT-01 | (pending roadmap) | Pending |
| PLAT-02 | (pending roadmap) | Pending |
| PLAT-03 | (pending roadmap) | Pending |
| PLAT-04 | (pending roadmap) | Pending |

**Coverage:**
- v1 requirements: 20 total
- Mapped to phases: 0 (filled by roadmap)
- Unmapped: 20 ⚠️ (pending roadmap creation)

---
*Requirements defined: 2026-06-26*
*Last updated: 2026-06-26 after initial definition*
