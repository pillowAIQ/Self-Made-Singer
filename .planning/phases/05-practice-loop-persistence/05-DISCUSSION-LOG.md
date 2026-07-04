# Phase 5: 练习闭环与持久化（Practice Loop + Persistence）- Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-07-05
**Phase:** 5-练习闭环与持久化（Practice Loop + Persistence）
**Areas discussed:** 一键重练形态、持久化可见呈现、记录内容与留存策略、写入时机与 SC4

---

## 讨论方式说明

本 phase 用户将**全部 4 个灰色地带一次性委派为「推荐默认」**（原话："我选错了，我应该是选按推荐默认交给 researcher/planner"）。

Claude 据此为每个灰色地带锁定一个**具体推荐默认决策**（非 TBD），并标注来源：
- **[委派默认]** —— 用户批准的推荐默认，plan 阶段可微调。
- **[侦察发现]** —— 源于代码侦察的硬约束（非用户主观选择）。

用户在看到 4 条默认摘要（含一处代码侦察发现）后回复"没问题"批准。

---

## ① 一键重练形态（LOOP-01）

| Option | Description | Selected |
|--------|-------------|----------|
| 复用「开始练习」按钮作为重练（不新增按钮） | YAGNI；目标固定 A4，"同一内容"天然成立；Phase 5 补 isFinished 后复位 #practice-toggle + 落盘 | ✓ [委派默认 + 侦察发现] |
| 新增独立「重练」按钮 | 与「开始练习」功能完全重叠 | ✗ |

**User's choice:** 委派默认（复用按钮）。
**Notes / 侦察发现:** Phase 4 的 `isFinished` 分支（`main.ts`）**未复位 `#practice-toggle`** —— 练习正常 10s 结束后按钮卡在 disabled +「结束练习」，用户当前**无法一键重练**（需关麦再开麦）。故 LOOP-01 并非"已被 Phase 4 满足"；补复位 + 落盘是 Phase 5 的必要工作（CONTEXT.md D-02）。这是本次讨论最有价值的发现。

---

## ② 持久化的可见呈现（PERS-01 + SC2）

| Option | Description | Selected |
|--------|-------------|----------|
| 静默持久化，v1 不做查看界面 | 严守 Phase 5/HIST-01 边界；SC2 按"数据存活"验证（重载 + 查 localStorage） | ✓ [委派默认·最可商榷] |
| 加一行极简「上次成绩」回显 | 让 SC2 对用户可感知、真机可直接签收；非列表/非游戏化 | 备选未锁（D-06），交 planner 权衡 |
| 「最佳成绩」/趋势/列表 | 属 HIST-01（v1.x）+ 涉游戏化（PROJECT.md Out of Scope） | ✗ |

**User's choice:** 委派默认（静默持久化）。
**Notes:** 这是 4 个里最可商榷的一项。默认选静默是为了严守 HIST-01 边界；planner 可在"SC2 真机签收可验证性"vs"HIST-01 边界严守"间权衡后启用单行「上次成绩」回显（D-06）。任何超出"上次一条"的呈现一律推迟 HIST-01。

---

## ③ 记录内容与留存策略（PERS-01）

| Option | Description | Selected |
|--------|-------------|----------|
| 字段 = target+score+durationSec+timestamp+schemaVersion；滚动上限最近 50 条 | 复用 Phase 4 Score/Target；单 key 存数组 FIFO | ✓ [委派默认] |
| 仅存 Score 四字段（最简） | 缺 target/timestamp，不利 HIST-01 排序与多目标区分 | ✗ |
| 无上限 / 按天数淘汰 | 不可预测；个人应用条数上限更稳 | ✗ |

**子决策（采样不足 / abort 是否存）:**

| Option | Selected |
|--------|----------|
| 「采样不足」存（诚实记录），中断/abort 不存（无出分） | ✓ [委派默认] |
| 全存 / 全不存 | ✗ |

**User's choice:** 委派默认。
**Notes:** abort 天然不落盘（abort 走 fullReset，从不进 isFinished 分支、从不出分）；「采样不足」是真实低质量尝试，存之契合 PROJECT.md「诚实测量」。

---

## ④ 写入时机与 SC4（SC4）

| Option | Description | Selected |
|--------|-------------|----------|
| isFinished 分支写入 + queueMicrotask 延后 | 每练习 1 次、非逐帧路径，字面满足 SC4；microtask 进一步 off-tick | ✓ [委派默认] |
| 直接在 isFinished 同步写 | 单次 ~5KB 亚毫秒，已够；microtask 是边际提升 | 备选（planner 裁量） |
| 逐帧/定时器写 | 违反 SC4 | ✗ |

**User's choice:** 委派默认（microtask 延后为 planner 裁量项）。
**Notes:** SC4 字面已由"写入只在 isFinished 一次性分支"满足；microtask 延后是零成本稳健性提升，planner 可在「最简直接写」与「严格 off-tick」间权衡（倾向 microtask）。

---

## Claude's Discretion

用户将全部 4 个灰色地带委派为推荐默认后，以下架构细节完全交 researcher/planner（CONTEXT.md `### Claude's Discretion` 已逐条列出）：

- 存储模块文件位置与 API 形状（倾向 `src/persistence/practice-store.ts`，`loadAll`/`append`/`prune`/`migrate`）。
- 版本化信封精确形状（PERS-02：`{ version, records[] }` + 每条 `schemaVersion` + `migrate()` 钩子）。
- localStorage key 命名（倾向 `sms:practice-records:v1` 带版本前缀）。
- D-02 复位 `#practice-toggle` 的精确实现（新增 `resetPracticeToggleToFreeMode` vs 内联）。
- D-11 microtask 延后的精确包装。
- D-06「上次成绩」回显是否启用（默认不启用）。
- 单元测试覆盖（store 纯函数 Wave-0 单测 + Pitfall 4 时序回归守护）。

## Deferred Ideas

- 练习历史/成绩查看界面 → v1.x HIST-01（Phase 5 store 已为 `loadAll` + timestamp 排序铺路）。
- 「最佳成绩」/连胜/徽章游戏化 → PROJECT.md Out of Scope。
- 云同步/账号 → v2+（PERS-02 只预留 schema 扩展位）。
- 可调时长/难度 → v1.x EXER-04（记录已存 `durationSec`）。
- 多目标/序列/音阶模式 → v1.x EXER-03（记录已存 `target`）。
- 数据导出/清除历史控件 → 随 HIST-01 一同交付。
