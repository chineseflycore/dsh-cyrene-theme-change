# 仓库施工规范（AGENTS.md）

本文件是仓库级编码指令入口，面向在仓库里工作的 AI agent。

## 项目定位

`dsh-cyrene-theme-change` 是 DSH（DeepSeek Harness）插件：**昔涟（Cyrene）角色套件**。
不是单纯的「主题」——主题只是外壳；记忆、关系、世界书、角色委托、纯文本预设是另外几块。

- 直接上游：`berhbro/dsh-cyrene-theme`（GitHub fork 关系）
- 灵魂来源：Cyrene-Agent（MIT）——记忆算法、角色卡、委托协议
- 许可：MIT（保留上游版权声明与 NOTICE）

## 目录结构

```
lib/
  index.js            宿主半（apply + 路由 + 媒体资源）
  client.js           客户端半（手写 CJS bundle，不能 npm 依赖组件库）
  host/
    adapter/          兼容层：只翻译 DSH（事件/服务/键名），禁止业务逻辑
    memory-core.js    记忆内核：分层 / 召回 / 整理 / 衰减 / 钉住
    dmae.js           DMAE 激活引擎（完整移植上游）
    dmae-runtime.js   引擎单例 + 持久化 + 条目适配
    memory-store.js   记忆条目、账本、注入文本
    memory-ops.js     记忆工具与整理
    character-memory.js  黄金裔独立记忆（每人一文件）
    characters.js     12 张角色卡
    delegation-*.js   委托适配/状态/租约
    sections.js       提示词 section 挂载
    state.js          设定持久化
preset/chat/          纯文本对话模式预设（agent.cordis.yml + memory.js）
scripts/              安装脚本（install-preset.mjs）
test/                 node:test 风格自检 + 各 spec
docs/                 架构规则、兼容性清单
```

## 常用命令

```sh
npm test                          # 全量测试（必须 exit 0）
node test/host.dmae.spec.mjs      # 单跑某个 spec
node scripts/install-preset.mjs --profile <name>  # 把纯文本预设写成 <DSH_HOME>/profiles/<name>/cordis.patch.yml 的声明行（0.2.2 起不再用 .agent-presets 目录）
node scripts/install-preset.mjs --profile <name> --dry-run
```

## 架构硬约束

1. **兼容层与核心分开**（`lib/host/adapter/`）：
   - 允许：字段解包、默认值归一、多键名尝试、失败降级、方法映射
   - 禁止：业务判断（角色识别/分层/衰减/租约）、文件或状态读写、依赖核心模块
   - 规则全文见 `docs/architecture.md`
2. **客户端不能引第三方组件库**（Mantine / antd / Fluent），只能自绘 CSS。
3. **提示词注入逐字节稳定**：易变字段要量化成档位，排序必须是纯函数（否则前缀缓存失效）。
4. **发版前必须真机验证**（状态字段、客户端 bundle、页面接口），测试绿不等于能跑。

## 已知坑（都踩过）

- `backdrop-filter` 会创建 containing block：加在槽位或 shell.overlay 上会破坏弹窗定位。
- 移动端侧栏抽屉的真身是 `[data-dsh-frame] > [class*="sidebarCol"]`，不是 `[data-slot="sidebar"]`。
- DSH 配色是 CSS 变量（`--dsw-alias-*`），覆写 token 才生效；`button-elevated-fill` 写死 #fff 会留白块。
- Termux 环境：dpkg 路径坏（装不了系统包）；`/storage/emulated/0` 不可执行；`tar` 不支持 xz。
- DSH 升级时 `koffi` 会现场编译并失败 → 用 `--ignore-scripts` + 复用旧 `koffi.node`。
- `dsh-agent-team`（0.2.2-rc.5 起正式，替代已退役的 `experimental-agent-team`）是「共享任务板」，不是多角色聊天；入口在根会话的「模型与推理」菜单，默认关，选择存 `team/mode`，成员仍用 `subagent / send_message` 通信。
- 委托出去的黄金裔**有独立会话、用户可以直接进去对话**；提示词里要按「允许直连 + 直连规范」写，不能写成「无法直接与用户对话」。
- 模式选择器是官方的 `AgentPresetSeat`：只挂在**空白会话**上，没有可用 preset 行时 options 为空、整个选择器不渲染；已开始的会话 `select()` 返回 `unchanged`（官方锁定，不是 bug）。profile 的 `cordis.patch.yml` 里没有 `@deepseek-ai/dsh-agent-preset` 行时，新建会话就只有默认模式。
- **改完源码桌面端没变化**：profile 里是插件**拷贝**（`~/.dsh/profiles/<p>/node_modules/dsh-cyrene-theme-change/`），不是软链；需要把仓库同步过去（robocopy `/E /XD node_modules .git`）再重启 DSH。
- **web profile 同时启用 `dsh-cyrene` 和我们这个包**会在启动时报 `webserver: duplicate prefix route "/cyrene"`；web（`E:\Dev\.dsh\profiles\web`）的 bundles 里必须移除 `dsh-cyrene`，只留 `dsh-cyrene-theme-change`。
- **eMMC 快满的机器**：只写 SSD（`/mnt/Storage1_sda1`），不要往根分区写大文件。

## 提交规范

单行标题：`type(scope): 中文描述`
- type 只用：`feat` `fix` `refactor` `perf` `style` `docs` `test` `chore`
- scope 用中文模块名（如 `memory`、`delegation`、`ui`）
- 描述以动词开头，只讲一件事，不加句号

## 沟通

默认简体中文。直接说结论、改动、验证结果和限制；不确定的地方明确说「不确定」，不要编。

## 下一阶段目标（Roadmap）

### 已落地、待真机验证

| 能力 | 状态 |
| --- | --- |
| DMAE 完整移植（激活值 / 雪藏 / 唤醒 / 情绪加权） | 已闭环：每轮 `observeTurn` 驱动 `updateActivation`、位次 I 值 `[36,8,8,1]`、命中回升；单测 26/26，未真机回归 |
| 证据账本 + 六维情绪条形 | 已交付（`evidence[]` 只追加；记忆页画六维） |
| 设置页 10 分区 + Ctrl+K 搜索 + 邮件 v1 | 已交付，178/178 |
| 模式切换（会话头部 + `/cyrene/mode`） | 已在 0.2.2-rc.5 真机把空会话切到「纯文本对话模式」；已开始会话的锁提示未验证 |
| 纯文本对话模式预设（`preset/chat/`） | 已在 DSH 0.2.2-rc.5 真机选中并切换（声明行机制） |
| 角色套件（12 卡 / 独立记忆 / 星图 / 整理 / 删除 / 钉住） | 已交付 |
| 委托双通道（agentTeams + 自带 subagent 兜底） | 已交付，新 DSH 上未验证 |

### 待做（按优先级）

1. **P0 · 真机回归**：DMAE 激活值变化、模式切换（preset 锁提示）、角色面板、纯文本预设
2. **P1 · TTS**：云端引擎接口（minimax / gptsovits / mimo / mossland）+ 浏览器 `speechSynthesis` 兜底
3. **P0 · 自动召回注入真机验证**：注入链路已通（`absorbTurn → observeTurn`），需要在 0.2.2-rc.5 上确认激活值确实升降
4. **P1 · 设置页补全**：ASR 分区（消费官方 voice-input，不自研）、TTS（`speechSynthesis` 兜底）、子代理白名单
5. **P2 · 对话流委托卡片**：现在委托只在头部徽章和面板，对话流里没有卡片
6. **P2 · 日记本**：记忆 / 日记 / 世界书三权分立（日记只写不注入，她主动读）
7. **P3 · moments 朋友圈**：角色发动态、互相评论（成本大，先记下）
8. **P3 · 模式全档**：Work / Code / Learn 跑通完整切换

### 明确不做

- 素材瘦身（保留原图精度，32MB 包体可接受）
- Fluent UI 移植（可选但不优先，保持粉白液态玻璃）
- 手机连接 / 全双工实时语音通话（ASR 用 DSH 官方 `voice-input` 栈，TTS 用浏览器 `speechSynthesis`；插件不自研音频链路）
