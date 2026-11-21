# 分层规则

这份文档是硬约束：**兼容层（adapter）里不允许出现核心实现**。

## 三层

```
lib/host/adapter/     兼容层：只翻译 DSH 的 API / 事件 / 键名差异
lib/host/             核心：业务规则、数据、编排（不直接碰 DSH 字段）
lib/client.js         客户端：UI 与 DOM（DSH 槽位/DOM 选择器应集中）
lib/host/dsh-version.js  运行时版本探测（只读）
```

## 兼容层允许做的事

- 字段解包：`event.data.member.name` → `{ kind: 'team-member', name }`
- 默认值归一：`typeof x === 'string' ? x : 'unknown'`
- **多键名/多形状尝试**（版本差异）：先试 `DEPLOYMENT_PERSONA`，再试 `DEPLOYMENT_PERSONA_PREFIX`
- 失败降级：返回 `null` / `{ available: false, reason }`，不抛异常到上层
- 方法映射：`spawn → teams.spawnTeammate`

## 兼容层禁止做的事

- 业务判断：角色识别、分层（L0/L1/L2）、成色衰减、租约/并发规则
- 读写文件或状态（`state`、`memoryStore`）
- 依赖其它核心模块（可以依赖 `characters.js` 这样的纯数据）
- 缓存业务数据（状态一律放核心层）

## 现有文件对照

| 文件 | 层 | 职责 |
| --- | --- | --- |
| `adapter/session-events.js` | 兼容 | DSH 事件 → 内部事件（只解包） |
| `adapter/teams.js` | 兼容 | `agentTeams` 服务 → 5 个稳定方法 |
| `adapter/prompt.js` | 兼容 | section 键名容错 |
| `dsh-version.js` | 兼容 | 版本探测（只读文件） |
| `delegation-state.js` | 核心 | 内部事件 → 成员/子代理状态 |
| `memory-core.js` | 核心 | 分层 / 召回 / 整理 / 衰减 / 钉住 |
| `graph.js` | 核心 | 星图数据 |
| `characters.js` | 纯数据 | 12 角色卡 |
| `sections.js` | 编排 | 挂载/卸载 section（业务在，键名容错走 adapter） |

## 修改检查清单

改 `lib/host/adapter/` 时问自己：

1. 这里有没有「角色/记忆/委托」的业务规则？有 → 移回核心
2. 这里有没有读写文件或状态？有 → 移回核心
3. DSH 升级后，这个文件要改吗？要 → 它确实属于兼容层

改核心时问自己：

1. 我有没有直接引用 DSH 的事件字段 / 服务方法 / 键名？有 → 加一层 adapter
2. 深色主题 / 槽位 / DOM 选择器有没有散落在业务代码里？有 → 集中到客户端常量

## DSH DOM 契约清单（客户端皮肤层）

这些选择器直接依赖 DSH 的 DOM 结构 / 属性，升级时要对照检查：

| 选择器 | 用在哪 | 断了会怎样 |
| --- | --- | --- |
| `[data-dsh-frame]` | 整窗 / 侧栏玻璃 | 玻璃不生效 |
| `[class*="sidebarCol"]` | 移动端侧栏抽屉 | 抽屉玻璃失效 |
| `[data-ds-dark-theme]` | 深色模式分支 | 深色样式不生效 |
| `[data-composer-input]` / `[data-composer-placeholder]` | 输入框占位与玻璃 | 占位提示不换、玻璃丢 |
| `[data-composer-card]` | 输入卡片 | 卡片样式丢 |
| `[data-conversation-scroll]` | 对话滚动区 | 背景/滚动样式丢 |
| `[data-shell-overlay]` | 整窗遮罩 | 遮罩层样式丢 |
| `[data-dockkit-pane]` / `[data-dockkit-float]` | dockkit 停靠面板 | 面板玻璃丢 |
| `[class*="_headline"]` | 欢迎页标题 | 标题样式丢 |
| `[role="treeitem"][aria-label]` | 子智能体下拉头像增强 | 头像增强不生效（静默） |

槽位名（客户端 JS 里）集中在 `lib/client.js` 的 `CY_SLOTS`，改 DSH 槽位名只改这张表。

注意：CSS 字符串里的选择器无法用 JS 常量，所以「槽位名集中」只覆盖 JS 引用；CSS 选择器以本清单为准。
