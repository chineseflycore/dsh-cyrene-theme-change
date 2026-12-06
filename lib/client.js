/**
 * dsh-cyrene-theme — 客户端半（Client half）。
 *
 * 这是一个**手写的 CJS bundle**，按 DSH 客户端的 module-loader 约定包装：
 *   window.__ModuleLoader__.load({ id, factory })
 * factory 里写普通 CommonJS，导出 `apply(ctx)` 与 `inject`（无需 JSX / TS / 构建）。
 * 本包不需要 React 之外任何外部模块；React 只为两个槽位组件服务，
 * 拿不到时主题照常生效（只是没有侧边栏入口）。
 *
 * 客户端半做三件事：
 *  1. 注入一份作用域化样式表（粉白渐变 + 毛玻璃 + 完整 --dsw-alias-* token 覆写）。
 *  2. 给 body 打上 data-dsh-cyrene / data-cyrene-skin 作用域；卸载时全部还原。
 *  3. 通过宿主半自己的 fenced 路由 /cyrene/state 读写人格设定，
 *     并把编辑器挂到 sidebar.footer.action 与 settings.section 两个槽位。
 *  4. 两处对话界面微调（不跟主题开关走，见 CSS 末尾一段）：
 *     用 conversation.hero.brand.mark 把新会话欢迎页的鱼换成昔涟的形象 + 艺术字欢迎语；
 *     用 CSS 把输入框的默认占位提示换成昔涟的招呼语。
 */
window.__ModuleLoader__.load({
  id: "dsh-cyrene-theme-change",
  factory: (require) => {
    var module = { exports: {} };
    // ── 客户端兼容层：槽位名只在这张表里出现（DSH 改槽位名时只改这里）──────
    const CY_SLOTS = {
      sidebarFooter: "sidebar.footer.action",
      sidebarSettings: "sidebar.settings",
      heroBrandMark: "conversation.hero.brand.mark",
      sessionHeaderActions: "conversation.session.header.actions",
      assistantActions: "conversation.chat.assistant-actions",
      settingsSection: "settings.section",
    };

    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

    /** 与 package.json 的 name 一致（module id 与归属标记）。 */
    const PACKAGE_ID = "dsh-cyrene-theme-change";
    /** 插件作用域属性：只要插件在，body 上就有它。 */
    const BODY_ATTR = "data-dsh-cyrene";
    /** 主题开关属性：on / off。 */
    const SKIN_ATTR = "data-cyrene-skin";
    /** 宿主半路由：<base>/cyrene/state。 */
    const API_PATH = "cyrene/state";
    /** 活页面取证路由：<base>/cyrene/report（诊断用，只存宿主内存）。 */
    const REPORT_PATH = "cyrene/report";
    /** 表情包清单：<base>/cyrene/stickers。 */
    const STICKERS_PATH = "cyrene/stickers";
    /** 单张表情包字节：<base>/cyrene/sticker/<id>（宿主半只服务包内文件）。 */
    const STICKER_PATH = "cyrene/sticker";
    /** 新会话欢迎页的形象字节：<base>/cyrene/hero（同样是包内文件）。 */
    const HERO_PATH = "cyrene/hero";
    /** 背景图清单：<base>/cyrene/backgrounds（Background/ 目录的实时扫描结果）。 */
    const BACKGROUNDS_PATH = "cyrene/backgrounds";
    /** 单张背景字节：<base>/cyrene/background/<文件名>（只能取到清单里的那张）。 */
    const BACKGROUND_PATH = "cyrene/background";
    /** 长期记忆：<base>/cyrene/memory（读 / 增 / 删 / 清空 / 开关都走这一条）。 */
    const MEMORY_PATH = "cyrene/memory";
    /** 记忆整理（云端 LLM）的可用状态：<base>/cyrene/memory/llm。 */
    const MEMORY_LLM_PATH = "cyrene/memory/llm";
    /** 画像 + 近况 + 关系（面板「画像与关系」卡的数据源）。 */
    const MEMORY_PROFILE_PATH = "cyrene/memory/profile";
    /** 只读的原文视图：在浏览器里直接看 cyrene-memory.json（text/plain，不缓存）。 */
    const MEMORY_RAW_PATH = "cyrene/memory/raw";
    /** 记忆星图：<base>/cyrene/memory/graph（宿主半把条目与画像整理成 { nodes, edges }）。 */
    const GRAPH_PATH = "cyrene/memory/graph";
    /** 世界书：<base>/cyrene/worldbook（读索引 / 抓取 / 重载 / 清空 / 打开文件位置）。 */
    const WORLDBOOK_PATH = "cyrene/worldbook";
    /** 关系与情绪：<base>/cyrene/relationship（桌宠轮询主导情绪）。 */
    const RELATIONSHIP_PATH = "cyrene/relationship";
    /** 桌宠：<base>/cyrene/pet（活动阶段 + 情绪展示建议）。 */
    const PET_STATE_PATH = "cyrene/pet";
    /** Live2D 模型与 Cubism Core（宿主半的字节路由，和 dsh-cyrene 同路径）。 */
    const PET_MODEL_URL = "cyrene/model/Cyrene.model3.json";
    const PET_CORE_URL = "cyrene/live2dcubismcore.min.js";
    /** PIXI 7 与 pixi-live2d-display（CDN，和 dsh-cyrene 用的同一版）。 */
    const PET_PIXI_URL = "https://cdn.jsdelivr.net/npm/pixi.js@7.4.2/dist/pixi.min.js";
    const PET_LIVE2D_URL = "https://cdn.jsdelivr.net/npm/pixi-live2d-display/dist/cubism4.min.js";
    /** 桌宠轮询节奏：实施单要求 5 秒；页面隐藏时暂停。 */
    const PET_POLL_MS = 5000;
    /** idle 动作轮播：10–15 秒一次，且只在阶段确实空闲时播。 */
    const PET_IDLE_MS = 10000;
    const PET_IDLE_JITTER_MS = 5000;
    /** 点击随机表情后，过一会儿回正到当前情绪。 */
    const PET_CLICK_REVERT_MS = 4000;
    /** 阶段动作（优先级最高；会 FORCE 打断正在播的动作）。 */
    const PET_PHASE_MOTION = {
      thinking: { group: "动作#6", index: 1 },
      tool: { group: "动作#6", index: 2 },
      done: { group: "动作#6", index: 3 },
      failed: { group: "动作#6", index: 0 },
    };
    /** idle 动作池：Tick3 四段（Wink / 可爱 / 微笑 / 荡秋千）。 */
    const PET_IDLE_MOTIONS = [
      { group: "Tick3", index: 0 },
      { group: "Tick3", index: 1 },
      { group: "Tick3", index: 2 },
      { group: "Tick3", index: 3 },
    ];
    /** 点击时随机换的表情（都在 model3.json 的 Expressions 里）。 */
    const PET_RANDOM_EXPRESSIONS = ["墨镜", "问号", "闪耀", "星星眼", "圈圈眼", "开心眼", "拽秋千1", "拽秋千2"];
    /**
     * 一张背景图的可加载地址。宿主半在清单里已经给了 url（它自己拼的、带编码），
     * 优先用那个——不同外壳（桌面 / 手机 APK / 浏览器）的 baseURI 不一样，
     * 少拼一次路径就少一处对不上的机会；老宿主没有 url 时按老规矩拼。
     */
    function backgroundSrc(item) {
      const id = item && typeof item.id === "string" ? item.id : "";
      const raw = item && typeof item.url === "string" && item.url !== ""
        ? item.url
        : BACKGROUND_PATH + "/" + encodeURIComponent(id);
      try {
        return new URL(raw, document.baseURI).href;
      } catch {
        return raw;
      }
    }
    /** 色纱浓度兜底值 / 轮换间隔兜底值与下限（与宿主半的 0.2–0.85、15–3600 对齐）。 */
    const BG_DIM_FALLBACK = 0.6;
    const BG_INTERVAL_FALLBACK = 90;
    const BG_INTERVAL_MIN = 15;
    /** 欢迎语：宿主半没给出 title 时用这句。 */
    const HERO_TITLE_FALLBACK = "让昔涟来帮帮你吧🎵";
    /** 输入框占位提示的替换文案（由 CSS 的 ::after 写出去，改这里就够）。 */
    const PLACEHOLDER_TEXT = "有问题？有任务？来找昔涟♪";
    /**
     * 取证扫描节奏：5 秒一次，报告内容没变就不重复上报。
     * 这是诊断旁路（桌面外壳的页面没法从沙箱里截图/读 DOM），
     * 把全页 DOM 扫一遍有成本，所以节奏放慢、内容不变不上报。
     */
    const REPORT_INTERVAL_MS = 5000;

    // ---------------------------------------------------------------------
    // 样式表
    // ---------------------------------------------------------------------
    const CSS = `
/* =====================================================================
   昔涟 · 粉白渐变毛玻璃主题
   作用域：body[data-dsh-cyrene][data-cyrene-skin="on"]
   全部规则随样式表移除而消失，不改动任何宿主文件。
   ===================================================================== */

/* ---- 浅色：表面 token ---- */
body[data-dsh-cyrene][data-cyrene-skin="on"]{
  --cy-ink:#4a2b3f;
  --cy-ink-soft:#87627a;
  --dsw-alias-bg-base:transparent;
  --dsw-alias-bg-layer-1:rgba(255,255,255,.62);
  --dsw-alias-bg-layer-2:rgba(255,255,255,.5);
  --dsw-alias-bg-layer-3:rgba(255,255,255,.4);
  --dsw-alias-bg-module-platform:rgba(255,255,255,.55);
  --dsw-alias-bg-overlay:rgba(255,247,252,.88);
  --dsw-alias-border-l1:rgba(239,150,192,.3);
  --dsw-alias-border-l2:rgba(229,120,176,.42);
  --dsw-alias-border-l2-darkmode-thin:rgba(229,120,176,.22);
  --dsw-alias-border-l3:rgba(214,96,160,.55);
  --dsw-alias-border-l4:rgba(198,74,146,.7);
  --dsw-alias-brand-primary:#d94b86;
  --dsw-alias-brand-text:#ffffff;
  /* 「新会话」这类浮起按钮原本是纯白 #fff，做成半透明玻璃白。 */
  --dsw-alias-button-elevated-fill:rgba(255,250,253,.62);
  --dsw-alias-button-floating-fill:rgba(255,250,253,.94);
  --dsw-alias-button-floating-hover:#ffe3f0;
  --dsw-alias-button-info-fill:#d94b86;
  --dsw-alias-button-info-hover:#c33e77;
  --dsw-alias-interactive-bg-active:rgba(239,107,168,.2);
  --dsw-alias-interactive-bg-hover:rgba(239,107,168,.1);
  --dsw-alias-interactive-bg-hover-solid:#ffe6f2;
  --dsw-alias-label-caption:#806675;
  --dsw-alias-label-deep-diving:#aa4a87;
  --dsw-alias-label-dimmed:#c1a2b3;
  --dsw-alias-label-primary:#4a2b3f;
  --dsw-alias-label-primary-bluish:#5b3a58;
  --dsw-alias-label-primary-dimmed:#8a6076;
  --dsw-alias-label-primary-foreground:#ffffff;
  --dsw-alias-label-primary-inverted:#fff8fc;
  --dsw-alias-label-secondary:#87627a;
  --dsw-alias-label-tertiary:#826477;
  --dsw-alias-markdown-code-block:rgba(255,255,255,var(--cyre-glass-a,.62));
  --dsw-alias-menu-group-header-fill:rgba(255,236,246,.85);
  --dsw-alias-scrollbar-bg-l2:rgba(239,107,168,.18);
  --dsw-alias-scrollbar-hover-l2:rgba(239,107,168,.36);
  --dsw-alias-state-business-primary:#ac6dc0;
  --dsw-alias-state-business-tertiary:#f3e6fb;
  --dsw-alias-state-error-primary:#ba4459;
  --dsw-alias-state-idle-primary:#c3a3b5;
  --dsw-alias-state-success-primary:#3f946e;
  --dsw-alias-state-warn-primary:#b6774a;
  --dsw-alias-state-warn-label:#9a5f27;
  --dsw-alias-state-warn-tertiary:#fdeee0;
  --dsw-alias-tooltip-bg:rgba(74,43,63,.94);
  --dsw-specific-bubble:rgba(255,255,255,var(--cyre-glass-a,.55));
  --dsw-specific-input-major:rgba(255,255,255,var(--cyre-glass-a,.72));
  --dsw-specific-menu:rgba(255,250,253,.95);
  --dsw-specific-selector:rgba(255,255,255,.8);
  --dsw-specific-sidebar-fill:rgba(255,241,248,var(--cyre-glass-a,.55));
  --dsw-specific-sidebar-nav-item-active-accent:rgba(239,107,168,.16);
  --dsw-static-neutral-bluish-00:#fdf6fa;
  --dsw-shadow-lv2:0 18px 48px rgba(214,96,160,.16), 0 2px 8px rgba(214,96,160,.1);
  background-color:transparent;
  color:var(--cy-ink);
}

/* ---- 深色：表面 token ---- */
body[data-dsh-cyrene][data-cyrene-skin="on"][data-ds-dark-theme]{
  --cy-ink:#faeef5;
  --cy-ink-soft:#cfa8bd;
  --dsw-alias-bg-base:transparent;
  --dsw-alias-bg-layer-1:rgba(58,38,54,.62);
  --dsw-alias-bg-layer-2:rgba(70,46,66,.5);
  --dsw-alias-bg-layer-3:rgba(84,56,78,.4);
  --dsw-alias-bg-module-platform:rgba(58,38,54,.55);
  --dsw-alias-bg-overlay:rgba(40,26,38,.9);
  --dsw-alias-border-l1:rgba(246,170,208,.22);
  --dsw-alias-border-l2:rgba(246,170,208,.32);
  --dsw-alias-border-l2-darkmode-thin:rgba(246,170,208,.16);
  --dsw-alias-border-l3:rgba(246,170,208,.45);
  --dsw-alias-border-l4:rgba(246,170,208,.6);
  --dsw-alias-brand-primary:#f7a6cd;
  --dsw-alias-brand-text:#2a1622;
  --dsw-alias-button-elevated-fill:rgba(62,44,60,.62);
  --dsw-alias-button-floating-fill:rgba(58,36,52,.92);
  --dsw-alias-button-floating-hover:rgba(92,56,80,.95);
  --dsw-alias-button-info-fill:#ef6ba8;
  --dsw-alias-button-info-hover:#f794c3;
  --dsw-alias-interactive-bg-active:rgba(247,166,205,.24);
  --dsw-alias-interactive-bg-hover:rgba(247,166,205,.14);
  --dsw-alias-interactive-bg-hover-solid:#4a2c40;
  --dsw-alias-label-caption:#b18fa3;
  --dsw-alias-label-deep-diving:#f7a6cd;
  --dsw-alias-label-dimmed:#9d7c90;
  --dsw-alias-label-primary:#faeef5;
  --dsw-alias-label-primary-bluish:#e9cedd;
  --dsw-alias-label-primary-dimmed:#cda9bd;
  --dsw-alias-label-primary-foreground:#2a1622;
  --dsw-alias-label-primary-inverted:#2a1622;
  --dsw-alias-label-secondary:#cfa8bd;
  --dsw-alias-label-tertiary:#b08fa2;
  --dsw-alias-markdown-code-block:rgba(30,20,28,var(--cyre-glass-a,.6));
  --dsw-alias-menu-group-header-fill:rgba(60,36,54,.9);
  --dsw-alias-scrollbar-bg-l2:rgba(247,166,205,.18);
  --dsw-alias-scrollbar-hover-l2:rgba(247,166,205,.38);
  --dsw-alias-state-business-primary:#c79ae6;
  --dsw-alias-state-business-tertiary:#3c2b48;
  --dsw-alias-state-error-primary:#f2708a;
  --dsw-alias-state-idle-primary:#8e6f81;
  --dsw-alias-state-success-primary:#6ccfa1;
  --dsw-alias-state-warn-primary:#eaa96f;
  --dsw-alias-state-warn-label:#f0b982;
  --dsw-alias-state-warn-tertiary:#43301f;
  /* 深色模式下 tooltip / toast 的字色由宿主硬绑到 --dsw-static-neutral-bluish-00，
     而这一档在本主题的深色块里是深色（#2a1a26）——深底 + 深字会看不清。
     所以这两种"小浮层"在深色下改成浅底：字仍然是那个深色，对比度约 13:1。 */
  --dsw-alias-tooltip-bg:rgba(255,246,251,.97);
  --dsw-alias-toast-bg:rgba(255,246,251,.97);
  --dsw-specific-bubble:rgba(58,36,52,var(--cyre-glass-a,.5));
  --dsw-specific-input-major:rgba(54,34,50,var(--cyre-glass-a,.75));
  --dsw-specific-menu:rgba(40,26,38,.96);
  --dsw-specific-selector:rgba(52,32,48,.85);
  --dsw-specific-sidebar-fill:rgba(46,28,44,var(--cyre-glass-a,.58));
  --dsw-specific-sidebar-nav-item-active-accent:rgba(247,166,205,.18);
  --dsw-static-neutral-bluish-00:#2a1a26;
  --dsw-shadow-lv2:0 20px 52px rgba(0,0,0,.45), 0 2px 10px rgba(0,0,0,.35);
  color:var(--cy-ink);
}

/* ---- 整页渐变底：固定在最底层的伪元素，不参与布局 ---- */
body[data-dsh-cyrene][data-cyrene-skin="on"]::before{
  content:"";
  position:fixed;
  inset:0;
  z-index:-1;
  pointer-events:none;
  background:
    radial-gradient(1100px 760px at 12% -6%, rgba(255,196,226,.95), rgba(255,196,226,0) 62%),
    radial-gradient(900px 700px at 88% 4%, rgba(206,190,255,.8), rgba(206,190,255,0) 60%),
    radial-gradient(760px 620px at 76% 96%, rgba(178,220,255,.65), rgba(178,220,255,0) 62%),
    radial-gradient(900px 800px at 8% 92%, rgba(255,214,233,.85), rgba(255,214,233,0) 65%),
    linear-gradient(158deg, #fff8fc 0%, #ffeef7 34%, #f7ecff 68%, #eef6ff 100%);
}
body[data-dsh-cyrene][data-cyrene-skin="on"][data-ds-dark-theme]::before{
  background:
    radial-gradient(1000px 720px at 14% -8%, rgba(150,72,124,.75), rgba(150,72,124,0) 62%),
    radial-gradient(880px 680px at 86% 2%, rgba(104,86,168,.7), rgba(104,86,168,0) 60%),
    radial-gradient(760px 620px at 70% 98%, rgba(70,96,150,.55), rgba(70,96,150,0) 62%),
    linear-gradient(158deg, #20141f 0%, #2a1727 36%, #241a33 70%, #1a1a2c 100%);
}
/* 顶部一层极淡的珠光，让毛玻璃有可折射的内容 */
body[data-dsh-cyrene][data-cyrene-skin="on"]::after{
  content:"";
  position:fixed;
  inset:0;
  z-index:-1;
  pointer-events:none;
  background:linear-gradient(180deg, rgba(255,255,255,.34), rgba(255,255,255,0) 42%);
}
body[data-dsh-cyrene][data-cyrene-skin="on"][data-ds-dark-theme]::after{
  background:linear-gradient(180deg, rgba(255,214,236,.1), rgba(255,255,255,0) 46%);
}

/* ---- 整页背景图：两层交叉淡入 + 一层色纱 ----
   这一层是 body 的真实子元素、z-index:-1，树序排在 body::before（粉白渐变）之后，
   所以有图时它盖住渐变；没有图时整层 display:none，渐变照旧。
   它 position:fixed 且 pointer-events:none：不参与布局、不接指针，不影响任何交互。
   图片走宿主半的 /cyrene/background/<文件名>（页面是 http 来源，file:// 加载不出来）。 */
body[data-dsh-cyrene][data-cyrene-skin="on"] .cyre-bg{
  position:fixed;
  inset:0;
  z-index:-1;
  pointer-events:none;
  overflow:hidden;
  background:#fff8fc;
}
body[data-dsh-cyrene][data-cyrene-skin="on"][data-ds-dark-theme] .cyre-bg{
  background:#20141f;
}
body[data-dsh-cyrene][data-cyrene-skin="on"][data-cyre-bg="off"] .cyre-bg{
  display:none;
}
/* ---- 窗口拖拽区：这一层必须退出宿主的 no-drag 减法 ----
   macOS 桌面（hiddenInset，没有原生标题栏）把 body 的每个直接子元素都标成 no-drag：
     html[data-platform=darwin] body > :not(#root){-webkit-app-region:no-drag}
   而 app-region 的合成分法是「文档顺序里最后一个包含该点的盒子说了算」
   （宿主 ui-web 的 window-drag/regions.ts）。
   背景层是插件 append 到 body 末尾的、position:fixed;inset:0 铺满视口 —— 它正好是
   最后那个盒子，于是把 [data-window-drag] 的整片拖拽区减掉：整扇窗拖不动，
   双击标题栏也不会缩放了。pointer-events:none 和 z-index:-1 都救不了它，
   因为合成只看 app-region 盒子的文档顺序，不看绘制顺序。
   用 initial 让它退出 drag / no-drag 合成（computed 值回到 none）。
   宿主那条选择器带 #root 的 id，普通声明压不住，所以必须 !important。 */
body[data-dsh-cyrene] > .cyre-bg{
  -webkit-app-region:initial !important;
  app-region:initial !important;
}
body[data-dsh-cyrene][data-cyrene-skin="on"] .cyre-bg-img{
  position:absolute;
  inset:0;
  background-position:center center;
  background-size:cover;
  background-repeat:no-repeat;
  opacity:0;
  transition:opacity 900ms ease;
}
body[data-dsh-cyrene][data-cyrene-skin="on"] .cyre-bg-img[data-active="1"]{
  opacity:1;
}
/* 色纱：把照片压到"能读字"的程度，配色也拉回主题那一套。
   浓度 --cyre-bg-dim（0.2–0.85）由控制板的滑杆写，越大越淡。 */
body[data-dsh-cyrene][data-cyrene-skin="on"] .cyre-bg-veil{
  position:absolute;
  inset:0;
  background:
    radial-gradient(1200px 800px at 12% -6%, rgba(255,196,226,calc(var(--cyre-bg-dim) * .55)), rgba(255,196,226,0) 62%),
    radial-gradient(900px 700px at 88% 4%, rgba(206,190,255,calc(var(--cyre-bg-dim) * .45)), rgba(206,190,255,0) 60%),
    rgba(255,250,253,var(--cyre-bg-dim));
}
body[data-dsh-cyrene][data-cyrene-skin="on"][data-ds-dark-theme] .cyre-bg-veil{
  background:
    radial-gradient(1000px 720px at 14% -8%, rgba(150,72,124,calc(var(--cyre-bg-dim) * .5)), rgba(150,72,124,0) 62%),
    radial-gradient(880px 680px at 86% 2%, rgba(104,86,168,calc(var(--cyre-bg-dim) * .45)), rgba(104,86,168,0) 60%),
    rgba(28,18,32,var(--cyre-bg-dim));
}

/* ---- 对话列：照片直接透上来，整列**不**刷白 ----
   之前给 [data-conversation-scroll] 铺了一层 90% 的白纸，结果背景图基本看不见。
   现在只对"对话本身"做处理，整列保持透明：
     · 对话气泡本来就用 --dsw-specific-bubble 上色，有图时把它调厚一点；
     · 正文（段落 / 列表 / 表格）加一圈很淡的光晕，压在照片最花的地方也读得动。
   光晕只落在真正的文字块上，所以预格式化的代码块（自带深色底）不受影响。
   这里同样**不能**用 backdrop-filter：输入框卡片（以及发送键那个没开 portal、
   气泡 position:fixed 的 Tooltip）是这一层的后代，一旦它成为 fixed 后代的
   包含块，鼠标停在发送键上时界面就会闪。 */
body[data-dsh-cyrene][data-cyrene-skin="on"][data-cyre-bg="on"]{
  --dsw-specific-bubble:rgba(255,255,255,var(--cyre-glass-a,.78));
}
body[data-dsh-cyrene][data-cyrene-skin="on"][data-cyre-bg="on"][data-ds-dark-theme]{
  --dsw-specific-bubble:rgba(66,44,62,var(--cyre-glass-a,.76));
}
body[data-dsh-cyrene][data-cyrene-skin="on"][data-cyre-bg="on"] [data-conversation-scroll] :is(p,li,h1,h2,h3,h4,h5,h6,blockquote,td,th){
  text-shadow:0 1px 2px rgba(255,255,255,.9), 0 0 10px rgba(255,250,253,.72);
}
body[data-dsh-cyrene][data-cyrene-skin="on"][data-cyre-bg="on"][data-ds-dark-theme] [data-conversation-scroll] :is(p,li,h1,h2,h3,h4,h5,h6,blockquote,td,th){
  text-shadow:0 1px 2px rgba(18,10,18,.85), 0 0 10px rgba(28,18,32,.66);
}

/* ---- 窗口画布兜底 ----
   桌面版窗口带原生材质（lib/main.js 里 backgroundMaterial: "acrylic"，
   renderer/assets/window-material.css 的注释也写着 "native material owns the blur"），
   而本主题把 --dsw-alias-bg-base 设成 transparent、body 也透明。
   如果连 html 画布都没有不透明底色，整扇窗就会透出系统模糊、看起来整屏发糊。
   这里给画布一个不透明底；可见的粉白渐变仍由上面的 ::before 提供。 */
html:has(body[data-dsh-cyrene][data-cyrene-skin="on"]){
  background-color:#fff8fc;
}
html:has(body[data-dsh-cyrene][data-cyrene-skin="on"][data-ds-dark-theme]){
  background-color:#20141f;
}

/* ---- 毛玻璃：只加在列级面板 / 真正浮起的表面 ----
   注意：不要给 [data-shell-overlay]（AppFrame 的 overlayLayer，永远存在且铺满整帧）
   或 [data-slot="shell.overlay"]（它的槽位宿主）加 backdrop-filter ——
   那会让整个窗口一起发糊。浮层本身用下面第二条规则里的直接子元素来打。
   同理，也不要给 [data-sidebar-right-panel]（右侧栏容器 .OUqwTW_panel）加：
   它 position:absolute;top:0;bottom:0;right:0 且自身没有背景，收起时只是把窗格
   设成 visibility:hidden（布局宽度仍在），于是那块区域会一直保持模糊 ——
   表现就是"打开设置页后右半边发雾、关掉也不散"。毛玻璃要打在真正的窗格
   [data-dockkit-pane] / [data-dockkit-float] 上，它们在收起时不被绘制。 */
body[data-dsh-cyrene][data-cyrene-skin="on"] [data-slot="sidebar"],
body[data-dsh-cyrene][data-cyrene-skin="on"] [data-slot=CY_SLOTS.sidebarSettings],
/* ── 侧栏抽屉：一层让位、一层做玻璃 ───────────────────────────────
   结构（来自移动端插件真实实现 @dsh-android/dsh-client-ui-responsive）：
       div[data-dsh-frame] > div.sidebarCol > [data-slot="sidebar"]
   它的手势代码里写死的抽屉选择器就是 data-dsh-frame 下的 sidebarCol 列。
   之前我们一直在给里层的 [data-slot="sidebar"]（槽位宿主）上样式——那是空的壳，
   既画不出玻璃，也挡不住背后的正文，所以才出现"字叠字"。
   正确分工：外层 .sidebarCol 做玻璃，里层槽位彻底透明。 */
body[data-dsh-cyrene][data-cyrene-skin="on"] [data-dsh-frame] > [class*="sidebarCol"],
body[data-dsh-cyrene][data-cyrene-skin="on"] [data-dsh-frame] > [class*="sidebarRightCol"]{
  background-color:rgba(255,246,251,.62) !important;
  -webkit-backdrop-filter:blur(24px) saturate(175%);
  backdrop-filter:blur(24px) saturate(175%);
}
body[data-dsh-cyrene][data-cyrene-skin="on"] [data-dsh-frame] > [class*="sidebarCol"] > [data-slot="sidebar"],
body[data-dsh-cyrene][data-cyrene-skin="on"] [data-dsh-frame] > [class*="sidebarCol"] > [data-slot=CY_SLOTS.sidebarSettings]{
  background:none !important;
  background-image:none !important;
  -webkit-backdrop-filter:none !important;
  backdrop-filter:none !important;
}
body[data-dsh-cyrene][data-cyrene-skin="on"][data-ds-dark-theme] [data-dsh-frame] > [class*="sidebarCol"],
body[data-dsh-cyrene][data-cyrene-skin="on"][data-ds-dark-theme] [data-dsh-frame] > [class*="sidebarRightCol"]{
  background-color:rgba(38,26,36,.66) !important;
}
/* 折射档：抽屉也跟着扭 */
body[data-dsh-cyrene][data-cyrene-glass="heavy"] [data-dsh-frame] > [class*="sidebarCol"]{
  -webkit-backdrop-filter:url(#cyrene-theme-change-liquid) blur(var(--cyre-glass-blur,10px)) saturate(175%);
  backdrop-filter:url(#cyrene-theme-change-liquid) blur(var(--cyre-glass-blur,10px)) saturate(175%);
}

body[data-dsh-cyrene][data-cyrene-skin="on"] [data-dockkit-pane],
body[data-dsh-cyrene][data-cyrene-skin="on"] [data-dockkit-float],
body[data-dsh-cyrene][data-cyrene-skin="on"] [role="dialog"],
body[data-dsh-cyrene][data-cyrene-skin="on"] [data-radix-popper-content-wrapper],
body[data-dsh-cyrene][data-cyrene-skin="on"] [data-shell-overlay] > *{
  -webkit-backdrop-filter:blur(16px) saturate(160%);
  backdrop-filter:blur(16px) saturate(160%);
}

/* ---- 输入框卡片的毛玻璃：画在静态伪元素上，不画在卡片自己身上 ----
   发送键外面套着一个 Tooltip（primitives 的），它没开 portal，气泡是
   position:fixed 且靠在 ResizeObserver 里反复"适应"视口换边。给卡片本身加
   backdrop-filter 会让卡片成为 fixed 后代的包含块、并立起层叠上下文，气泡的
   视口定位就被破坏 → 鼠标停在发送键上时界面抖/闪（delayMs 500ms 触发）。
   挪到 ::before 上：观感不变，定位不再被劫持。isolation:isolate 让 z-index:-1
   的伪元素只压在这张卡片自己下面，不会钻到别的内容后面去。 */
body[data-dsh-cyrene][data-cyrene-skin="on"] [data-composer-card]{
  isolation:isolate;
  border-radius:20px;
  box-shadow:0 12px 34px rgba(214,96,160,.16);
}
body[data-dsh-cyrene][data-cyrene-skin="on"] [data-composer-card]::before{
  content:"";
  position:absolute;
  inset:0;
  z-index:-1;
  border-radius:inherit;
  pointer-events:none;
  -webkit-backdrop-filter:blur(16px) saturate(160%);
  backdrop-filter:blur(16px) saturate(160%);
}

/* ---- 聊天里贴图的大小 ----
   贴图就是 Markdown 图片（alt 是「昔涟·…」、地址是绝对路径），alt 原样保留，认 alt 比认 src
   稳（src 会被宿主按工作区重写）。宿主自己那条 ._imageButton_1ypvv_446
   ._image_1ypvv_287{max-height:360px} 特异度是 (0,2,0)，我们这条更高，不用 !important。
   故意不带 data-cyrene-skin：贴图大小是插件自己的设定，关了主题也该照样起作用。 */
body[data-dsh-cyrene]{
  --cyre-sticker-size:96px;
  --cyre-bg-dim:.6;
}
body[data-dsh-cyrene] img[alt^="昔涟·"]{
  max-width:var(--cyre-sticker-size);
  max-height:var(--cyre-sticker-size);
  width:auto;
  height:auto;
}
body[data-dsh-cyrene][data-cyrene-skin="on"] ::selection{
  background:rgba(255,190,220,.55);
  color:var(--cy-ink);
}
body[data-dsh-cyrene][data-cyrene-skin="on"] ::-webkit-scrollbar{width:10px;height:10px}
body[data-dsh-cyrene][data-cyrene-skin="on"] ::-webkit-scrollbar-track{background:transparent}
body[data-dsh-cyrene][data-cyrene-skin="on"] ::-webkit-scrollbar-thumb{
  background:linear-gradient(180deg, rgba(249,148,196,.75), rgba(201,168,255,.65));
  border-radius:999px;
  border:2px solid transparent;
  background-clip:padding-box;
}
body[data-dsh-cyrene][data-cyrene-skin="on"] ::-webkit-scrollbar-thumb:hover{
  background:linear-gradient(180deg, #ef6ba8, #c9a8ff);
  background-clip:padding-box;
}
body[data-dsh-cyrene][data-cyrene-skin="on"] *:focus-visible{
  outline:2px solid rgba(239,107,168,.55);
  outline-offset:2px;
}

/* =====================================================================
   插件自带 UI（侧边栏入口 / 浮动面板 / 设置页）：不依赖主题开关
   ===================================================================== */
body[data-dsh-cyrene]{
  --cy-ui-face:rgba(255,253,254,.9);
  --cy-ui-face2:rgba(255,240,248,.96);
  --cy-ui-line:rgba(233,138,181,.45);
  --cy-ui-text:#4a2b3f;
  --cy-ui-soft:#8a6076;
  --cy-ui-accent:#ef6ba8;
}
body[data-dsh-cyrene][data-ds-dark-theme]{
  --cy-ui-face:rgba(46,30,44,.92);
  --cy-ui-face2:rgba(62,38,58,.96);
  --cy-ui-line:rgba(247,166,205,.3);
  --cy-ui-text:#f9eef4;
  --cy-ui-soft:#cfa8bd;
  --cy-ui-accent:#f7a6cd;
}

.cyre-mark{color:var(--cy-ui-accent)}

.cyre-navbtn{
  display:inline-flex;
  align-items:center;
  gap:6px;
  width:100%;
  padding:6px 10px;
  border:1px solid var(--cy-ui-line);
  border-radius:12px;
  background:linear-gradient(135deg, rgba(255,214,233,.55), rgba(233,214,255,.45));
  color:var(--cy-ui-text);
  font:inherit;
  font-size:13px;
  cursor:pointer;
}
.cyre-navbtn:hover{background:linear-gradient(135deg, rgba(255,190,220,.8), rgba(214,190,255,.62))}

.cyre-overlay{
  position:fixed;
  right:24px;
  bottom:24px;
  z-index:2147483000;
  width:min(460px, calc(100vw - 48px));
  max-height:min(74vh, 760px);
  display:flex;
  flex-direction:column;
  overflow:hidden;
  padding:14px;
  border:1px solid var(--cy-ui-line);
  border-radius:20px;
  background:var(--cy-ui-face);
  -webkit-backdrop-filter:blur(22px) saturate(170%);
  backdrop-filter:blur(22px) saturate(170%);
  box-shadow:0 24px 64px rgba(180,80,140,.28);
  color:var(--cy-ui-text);
  font-family:inherit;
}
.cyre-overlay-head{display:flex;align-items:center;gap:8px;padding:0 2px 10px}
.cyre-overlay-title{font-size:14px;font-weight:600}
.cyre-close{
  margin-left:auto;
  width:26px;
  height:26px;
  border-radius:50%;
  border:1px solid var(--cy-ui-line);
  background:transparent;
  color:var(--cy-ui-soft);
  cursor:pointer;
  line-height:1;
}
.cyre-close:hover{background:rgba(239,107,168,.14)}

.cyre-editor{
  display:flex;
  flex-direction:column;
  gap:10px;
  min-height:0;
  /* 覆盖层是 max-height + overflow:hidden 的固定高度；编辑器必须自己滚，
     否则内容一多，最后几行（世界书入口）会被直接裁掉——看起来就像没做这个功能。 */
  flex:1 1 auto;
  overflow-y:auto;
  overflow-x:hidden;
  scrollbar-gutter:stable;
}
.cyre-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.cyre-switch{
  display:inline-flex;
  align-items:center;
  gap:6px;
  font-size:12.5px;
  color:var(--cy-ui-soft);
  cursor:pointer;
  user-select:none;
}
.cyre-switch input{accent-color:var(--cy-ui-accent)}
/* 玻璃不透明度滑块：给个明确的轨道和拇指，默认外观在部分 WebView 上是细线，很难拖 */
/* 折射档的底光：几团彩色径向渐变铺满整页，给位移滤镜提供纹理。
   pointer-events:none 且 z-index:-1，不挡任何交互。 */
#cyrene-theme-change-glow{
  position:fixed;inset:-10%;z-index:-1;pointer-events:none;
  background:
    radial-gradient(46% 38% at 18% 12%, rgba(255,150,205,.85), transparent 70%),
    radial-gradient(42% 34% at 84% 8%, rgba(150,190,255,.80), transparent 72%),
    radial-gradient(50% 40% at 72% 88%, rgba(255,205,160,.78), transparent 72%),
    radial-gradient(44% 36% at 8% 82%, rgba(190,160,255,.72), transparent 74%);
  filter:saturate(1.15);
}
body[data-dsh-cyrene][data-dsh-cyrene][data-theme="dark"] #cyrene-theme-change-glow{
  background:
    radial-gradient(46% 38% at 18% 12%, rgba(120,60,110,.85), transparent 70%),
    radial-gradient(42% 34% at 84% 8%, rgba(50,80,140,.80), transparent 72%),
    radial-gradient(50% 40% at 72% 88%, rgba(140,90,60,.75), transparent 72%);
  filter:saturate(1.05) brightness(.85);
}
.cyre-range{
  width:120px;height:18px;margin:0 2px;cursor:pointer;
  accent-color:var(--cy-ui-accent,#e8699f);
}
.cyre-range::-webkit-slider-runnable-track{
  height:4px;border-radius:999px;
  background:linear-gradient(90deg,var(--cy-ui-accent,#e8699f),rgba(160,120,150,.28));
}
.cyre-range::-webkit-slider-thumb{
  -webkit-appearance:none;appearance:none;
  width:14px;height:14px;margin-top:-5px;border-radius:50%;
  background:#fff;border:1.5px solid var(--cy-ui-accent,#e8699f);
  box-shadow:0 1px 4px rgba(160,90,130,.35);
}
.cyre-status{margin-left:auto;font-size:12px;color:var(--cy-ui-soft)}
.cyre-status[data-tone="ok"]{color:#3f9d76}
.cyre-status[data-tone="error"]{color:#d4518f}
.cyre-text{
  min-height:220px;
  max-height:46vh;
  resize:vertical;
  padding:12px 14px;
  border:1px solid var(--cy-ui-line);
  border-radius:14px;
  background:var(--cy-ui-face2);
  color:var(--cy-ui-text);
  font-family:ui-monospace, "Cascadia Code", Consolas, "Microsoft YaHei", monospace;
  font-size:12.5px;
  line-height:1.75;
  outline:none;
}
.cyre-text:focus{border-color:var(--cy-ui-accent);box-shadow:0 0 0 3px rgba(239,107,168,.16)}
.cyre-input{
  width:100%;min-width:0;
  padding:7px 11px;
  border:1px solid var(--cy-ui-line);
  border-radius:10px;
  background:var(--cy-ui-face2);
  color:var(--cy-ui-text);
  font:inherit;font-size:12.5px;
  outline:none;
}
.cyre-input:focus{border-color:var(--cy-ui-accent);box-shadow:0 0 0 3px rgba(239,107,168,.16)}
.cyre-text--mail{min-height:160px;max-height:32vh;font-family:inherit;font-size:13px;line-height:1.6}
.cyre-search-btn{
  padding:4px 12px;border-radius:999px;border:1px dashed var(--cy-ui-line);
  background:transparent;color:var(--cy-ui-soft);font-size:12px;cursor:pointer;
}
.cyre-search-btn:hover,.cyre-search-btn[data-active="true"]{color:var(--cy-ui-accent);border-color:var(--cy-ui-accent)}
.cyre-search{flex:1 1 100%;display:flex;flex-direction:column;gap:6px;margin-top:2px}
.cyre-search[hidden]{display:none}
.cyre-search-list{display:flex;flex-direction:column;gap:2px;max-height:200px;overflow:auto}
.cyre-search-row{
  display:flex;align-items:center;gap:8px;padding:6px 9px;border-radius:9px;
  border:1px solid transparent;background:transparent;color:var(--cy-ui-text);
  font:inherit;font-size:12.5px;text-align:left;cursor:pointer;
}
.cyre-search-row:hover{background:var(--cy-ui-face2);border-color:var(--cy-ui-line)}
.cyre-search-row-label{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cyre-search-row-tab{flex:0 0 auto;font-size:11px;color:var(--cy-ui-soft)}
.cyre-flash{animation:cyre-flash .9s ease}
@keyframes cyre-flash{0%{background:rgba(239,107,168,.24)}100%{background:transparent}}
.cyre-btn{
  padding:6px 14px;
  border-radius:999px;
  border:1px solid var(--cy-ui-line);
  background:transparent;
  color:var(--cy-ui-text);
  font:inherit;
  font-size:12.5px;
  cursor:pointer;
}
.cyre-btn:hover{background:rgba(239,107,168,.12)}
.cyre-primary{
  border-color:transparent;
  background:linear-gradient(135deg, #f994c4, #c9a8ff);
  color:#3a1f30;
  font-weight:600;
}
.cyre-primary:hover{filter:brightness(1.06)}
.cyre-hint{margin:0;font-size:11.5px;line-height:1.7;color:var(--cy-ui-soft)}

.cyre-page{display:flex;flex-direction:column;gap:12px;max-width:820px;padding:4px 2px 16px}
.cyre-page-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap}
.cyre-page-title{margin:0;font-size:16px}
/* 版本号只是"装的是哪一份"的标记，安静一点，别抢标题。 */
.cyre-ver{
  font-size:11px;line-height:1;letter-spacing:.02em;padding:4px 9px;border-radius:999px;
  color:var(--cy-ui-soft);border:1px solid var(--cy-ui-line);background:rgba(255,255,255,.45);
  white-space:nowrap;font-variant-numeric:tabular-nums;
}
[data-ds-dark-theme] .cyre-ver{background:rgba(255,255,255,.06)}
.cyre-page-lead{margin:0;font-size:12.5px;line-height:1.75;color:var(--cy-ui-soft)}
.cyre-page .cyre-text{min-height:42vh}

.cyre-stickers{margin-top:6px;padding-top:12px;border-top:1px dashed var(--cy-ui-line)}
.cyre-stickers-head{display:flex;align-items:baseline;gap:8px;margin-bottom:8px;font-size:12.5px;color:var(--cy-ui-text)}
.cyre-stickers-head span{font-size:11.5px;color:var(--cy-ui-soft)}
.cyre-sticker-grid{
  display:grid;
  grid-template-columns:repeat(auto-fill, minmax(80px, 1fr));
  gap:8px;
  padding-right:2px;
}
.cyre-sticker{
  display:flex;
  flex-direction:column;
  align-items:center;
  gap:4px;
  min-width:0;
  max-width:100%;
  overflow:hidden;
  padding:6px;
  border:1px solid var(--cy-ui-line);
  border-radius:12px;
  background:var(--cy-ui-face2);
}
.cyre-sticker img{max-width:100%;width:min(72px, var(--cyre-sticker-size, 96px));height:min(72px, var(--cyre-sticker-size, 96px));object-fit:contain;border-radius:8px;background:rgba(255,255,255,.62)}
.cyre-sticker b{max-width:100%;font-size:11.5px;font-weight:600;color:var(--cy-ui-text);word-break:break-word;text-align:center}
.cyre-sticker em{max-width:100%;font-size:10.5px;font-style:normal;line-height:1.45;text-align:center;color:var(--cy-ui-soft);word-break:break-word}
.cyre-empty{margin:0;font-size:11.5px;line-height:1.7;color:var(--cy-ui-soft)}

/* ---- 背景：设置页一行入口 + 管理器里的缩略图卡片 ---- */
.cyre-bg-strip{
  display:grid;
  grid-template-columns:repeat(auto-fill, minmax(112px, 1fr));
  gap:8px;
  min-width:0;
  max-width:100%;
}
.cyre-bg-card{display:flex;flex-direction:column;gap:4px;min-width:0;max-width:100%}
.cyre-bg-actions{display:flex;gap:4px;justify-content:center;flex-wrap:wrap}
.cyre-bg-actions button{
  flex:0 0 auto;
  padding:3px 8px;
  border:1px solid var(--cy-ui-line);
  border-radius:999px;
  background:transparent;
  color:var(--cy-ui-soft);
  font:inherit;
  font-size:10.5px;
  line-height:1.2;
  cursor:pointer;
}
.cyre-bg-actions button:hover{background:rgba(239,107,168,.12);color:var(--cy-ui-text)}
.cyre-bg-actions button[data-on="1"]{
  border-color:var(--cy-ui-accent);
  background:rgba(239,107,168,.14);
  color:var(--cy-ui-text);
}
.cyre-bg-thumb{
  flex:0 0 auto;
  width:100%;
  max-width:100%;
  padding:4px;
  overflow:hidden;
  border:1px solid var(--cy-ui-line);
  border-radius:10px;
  background:var(--cy-ui-face2);
  color:var(--cy-ui-soft);
  font:inherit;
  font-size:10.5px;
  line-height:1.5;
  cursor:pointer;
  text-align:center;
}
.cyre-bg-thumb img{
  display:block;
  width:100%;
  height:58px;
  object-fit:cover;
  border-radius:6px;
  background:rgba(255,255,255,.5);
}
.cyre-bg-thumb span{display:block;margin-top:3px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cyre-bg-thumb[data-on="1"]{
  border-color:var(--cy-ui-accent);
  box-shadow:0 0 0 2px rgba(239,107,168,.22);
  color:var(--cy-ui-text);
}
/* 风格二选一：背景图 / 简约（无图）。简约那档就是"没加背景之前"的样子。 */
.cyre-mode{
  display:inline-flex;
  flex:none;
  padding:2px;
  border:1px solid var(--cy-ui-line);
  border-radius:999px;
  background:var(--cy-ui-face2);
}
.cyre-mode-btn{
  padding:4px 12px;
  border:none;
  border-radius:999px;
  background:transparent;
  color:var(--cy-ui-soft);
  font:inherit;
  font-size:12px;
  line-height:1.5;
  cursor:pointer;
}
.cyre-mode-btn[data-on="1"]{
  background:var(--cy-ui-face);
  box-shadow:0 2px 8px rgba(214,96,160,.18);
  color:var(--cy-ui-text);
  font-weight:600;
}
/* 简约档下，跟图片有关的那些控件（轮换 / 间隔 / 淡化 / 下一张 / 缩略图）淡下去。 */
[data-bg-mode="plain"] .cyre-bg-only{opacity:.4}
.cyre-mode-note{font-size:11.5px;line-height:1.5;color:var(--cy-ui-soft)}

/* ---- 表情包管理：大小滑杆 / 上传 / 删除 ---- */
.cyre-stickers-tools{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;margin-bottom:10px}
.cyre-size{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--cy-ui-text)}
.cyre-size input[type="range"]{width:150px;accent-color:var(--cy-ui-accent)}
.cyre-size b{min-width:46px;font-weight:600;color:var(--cy-ui-accent)}
.cyre-add{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:10px}
.cyre-add input[type="text"]{
  min-width:0;
  flex:1 1 118px;
  max-width:100%;
  width:118px;
  padding:5px 8px;
  font:inherit;
  font-size:11.5px;
  color:var(--cy-ui-text);
  border:1px solid var(--cy-ui-line);
  border-radius:9px;
  background:var(--cy-ui-face);
}
.cyre-add input[type="file"]{
  min-width:0;
  max-width:100%;
  font-size:11px;
  color:var(--cy-ui-soft);
}
.cyre-del{
  align-self:flex-end;
  margin-top:2px;
  padding:1px 7px;
  font:inherit;
  font-size:10.5px;
  line-height:1.6;
  color:var(--cy-ui-soft);
  cursor:pointer;
  border:1px solid var(--cy-ui-line);
  border-radius:999px;
  background:transparent;
}
.cyre-del:hover{color:#fff;border-color:transparent;background:var(--cy-ui-accent)}

/* ---- 表情包管理器：单独一页，入口只有一行 ----
   管理器是一个覆盖层（.cyre-overlay--wide），高度由覆盖层自己封顶，里面的
   .cyre-manager-scroll 才负责滚动 —— 网格再长也只会在这块区域里滚，
   不会把卡片顶出面板外。卡片和文字都锁了 max-width/min-width:0 + 断词，
   窄面板下长名字也不会把格子撑破。 */
.cyre-overlay--wide{width:min(560px, calc(100vw - 48px))}
.cyre-manager{display:flex;flex-direction:column;gap:10px;min-height:0;flex:1 1 auto}
.cyre-settings{display:grid;grid-template-columns:132px minmax(0,1fr);gap:14px;width:100%}
.cyre-nav{display:flex;flex-direction:column;gap:6px;min-width:0;align-self:stretch;border-right:1px solid var(--cy-ui-line);padding-right:10px}
.cyre-tabs{display:flex;flex-direction:column;align-items:stretch;gap:4px;margin-bottom:0;flex-wrap:nowrap;width:100%}
.cyre-tab{display:flex;align-items:center;justify-content:flex-start;width:100%;white-space:nowrap;padding:6px 10px;border-radius:8px;border:1px solid transparent;background:transparent;color:var(--cy-ui-text);font-size:12px;text-align:left;cursor:pointer}
.cyre-tab:hover{background:var(--cy-ui-face)}
.cyre-panels{display:flex;flex-direction:column;gap:8px;min-width:0}
@media (max-width:560px){.cyre-settings{grid-template-columns:1fr}.cyre-nav{flex-direction:row;border-right:0;border-bottom:1px solid var(--cy-ui-line);padding:0 0 8px;overflow-x:auto}.cyre-tabs{flex-direction:row;flex-wrap:wrap}}
.cyre-tab[data-active="true"]{background:var(--cy-ui-accent);color:#fff;border-color:transparent}
.cyre-tabpanel{display:flex;flex-direction:column;gap:8px}
.cyre-tabpanel[hidden]{display:none}
.cyre-characters-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;margin-top:8px}
.cyre-delegate-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(132px,1fr));gap:8px;margin-top:8px}
.cyre-delegate-item{display:flex;align-items:center;gap:6px;padding:6px 9px;border-radius:10px;background:var(--cy-ui-face);border:1px solid var(--cy-ui-line);font-size:12px;color:var(--cy-ui-text);cursor:pointer}
.cyre-delegate-item input{margin:0;accent-color:#d94b86}
.cyre-character{display:flex;flex-direction:column;gap:6px;padding:10px;border-radius:14px;background:var(--cy-ui-face);border:1px solid var(--cy-ui-line)}
.cyre-character img{width:64px;height:64px;border-radius:50%;object-fit:cover;align-self:center;background:rgba(255,255,255,.5)}
.cyre-character-name{font-weight:600;color:var(--cy-ui-text);font-size:13px;text-align:center}
.cyre-character-brief{font-size:12px;line-height:1.5;color:var(--cy-ui-soft)}
.cyre-character-memory{margin-top:4px;padding-top:6px;border-top:1px dashed var(--cy-ui-line);display:flex;flex-direction:column;gap:4px}
.cyre-character-memory-line{font-size:12px;line-height:1.5;color:var(--cy-ui-soft);margin:0}
.cyre-character-actions{display:flex;gap:6px;margin-top:6px}
.cyre-character-list{display:flex;flex-direction:column;gap:8px;margin-top:8px}
.cyre-character-item{border-radius:14px;background:var(--cy-ui-face);border:1px solid var(--cy-ui-line);overflow:hidden}
.cyre-character-row{display:flex;align-items:center;gap:10px;padding:10px;cursor:pointer}
.cyre-character-row img{width:40px;height:40px;border-radius:50%;object-fit:cover;flex:none}
.cyre-character-info{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}
.cyre-character-chev{color:var(--cy-ui-soft);font-size:12px;flex:none}
.cyre-character-detail{padding:0 12px 12px;display:flex;flex-direction:column;gap:6px}
.cyre-graph-host{flex:1 1 auto;min-height:0;display:flex;flex-direction:column}
.cyre-graph-host .cyre-graph{flex:1 1 auto;min-height:0}
.cyre-mem-item{padding:8px 10px;border-radius:12px;background:var(--cy-ui-face);border:1px solid var(--cy-ui-line);margin-bottom:6px}
.cyre-mem-text{margin:0;font-size:13px;line-height:1.5;color:var(--cy-ui-text)}
.cyre-mem-meta{margin:2px 0 0;font-size:11px;color:var(--cy-ui-soft)}
.cyre-mem-actions{display:flex;gap:6px;margin-top:6px}
.cyre-btn--mini{padding:2px 8px;font-size:11px}
.cyre-delegation{display:flex;flex-direction:column;gap:6px;margin:8px 0;padding:10px;border-radius:14px;background:var(--cy-ui-face2);border:1px solid var(--cy-ui-line)}
.cyre-delegation-row{display:flex;align-items:center;gap:8px}
.cyre-delegation-avatar{width:28px;height:28px;border-radius:50%;object-fit:cover}
.cyre-delegation-text{font-size:12px;color:var(--cy-ui-text)}
.cyre-delegation-badge{display:flex;gap:6px;align-items:center;max-width:100%;overflow:hidden}
.cyre-mode-switch{display:inline-flex;gap:2px;padding:2px;border-radius:999px;border:1px solid var(--cy-ui-line);background:var(--cy-ui-face)}
.cyre-mode-btn{padding:2px 8px;border-radius:999px;border:0;background:transparent;color:var(--cy-ui-soft);font-size:11px;cursor:pointer;white-space:nowrap}
.cyre-mode-btn.is-active{background:var(--cy-ui-accent);color:#fff}
.cyre-delegation-chip{display:inline-flex;align-items:center;gap:4px;padding:2px 8px 2px 2px;border-radius:999px;background:var(--cy-ui-face);border:1px solid var(--cy-ui-line);font-size:11px;color:var(--cy-ui-text);white-space:nowrap;max-width:180px}
.cyre-delegation-chip-img{width:20px;height:20px;border-radius:50%;object-fit:cover}
.cyre-delegation-chip-text{overflow:hidden;text-overflow:ellipsis}
.cyre-manager-scroll{
  flex:1 1 auto;
  min-height:0;
  overflow-y:auto;
  overflow-x:hidden;
  padding-right:2px;
  display:flex;
  flex-direction:column;
  gap:10px;
}
/* 滚动容器是 flex 列，子项默认会「缩」而不是「滚」：条目一多，列表先被压扁，
   卡片就画到下面的说明文字上（世界书 279 条时一眼就看见文字叠在一起）。
   把直接子项钉成不缩放，让内容真的把容器撑高、由 overflow-y 接管。 */
.cyre-manager-scroll > *{flex:0 0 auto}
.cyre-manager-status{margin-left:auto;font-size:12px;color:var(--cy-ui-soft)}
.cyre-manager-status[data-tone="ok"]{color:#3f9d76}
.cyre-manager-status[data-tone="error"]{color:#d4518f}
/* 「看原文」的内联预览：桌面壳会把 target=_blank 的新窗口拦下来（点了像没反应），
   所以默认在这里就地展开；长文本自己滚，不把管理器撑爆。 */
.cyre-raw{display:flex;flex-direction:column;gap:6px;padding:8px 10px;border-radius:12px;border:1px solid var(--cy-ui-line);background:var(--cy-ui-face2)}
.cyre-raw[hidden]{display:none}
.cyre-raw-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.cyre-raw-title{font-size:11.5px;color:var(--cy-ui-soft)}
.cyre-raw-actions{display:flex;gap:6px;flex-wrap:wrap}
.cyre-raw-actions .cyre-btn{font-size:11.5px;padding:3px 9px;margin:0}
.cyre-raw-body{
  margin:0;max-height:260px;overflow:auto;
  white-space:pre-wrap;word-break:break-word;
  font-size:11.5px;line-height:1.6;color:var(--cy-ui-text);
  font-family:ui-monospace,SFMono-Regular,Menlo,monospace;
}
/* 「在浏览器打开」被壳拦下时，地址直接摆在点击的地方（可选中、可复制）。 */
.cyre-raw-url{
  display:block;padding:6px 8px;border-radius:8px;
  border:1px dashed var(--cy-ui-line);background:rgba(255,255,255,.5);
  font-size:11.5px;line-height:1.5;color:var(--cy-ui-text);word-break:break-all;
  user-select:text;-webkit-user-select:text;cursor:text;
  font-family:ui-monospace,SFMono-Regular,Menlo,monospace;
}
.cyre-raw-url[hidden]{display:none}
.cyre-entry{
  display:flex;
  flex-wrap:wrap;
  align-items:center;
  gap:8px;
  margin-top:6px;
  padding-top:12px;
  border-top:1px dashed var(--cy-ui-line);
}
.cyre-entry-info{display:flex;align-items:baseline;gap:8px;font-size:12.5px;color:var(--cy-ui-text)}
.cyre-entry-info span{font-size:11.5px;color:var(--cy-ui-soft)}
.cyre-entry .cyre-btn{margin-left:auto}
.cyre-mem-list{display:flex;flex-direction:column;gap:8px;min-height:0}
.cyre-mem-item{
  display:flex;flex-direction:column;gap:4px;
  padding:9px 11px;border-radius:12px;
  border:1px solid var(--cy-ui-line);
  background:var(--cy-ui-face2);
}
.cyre-mem-text{margin:0;font-size:12.5px;line-height:1.6;color:var(--cy-ui-text);word-break:break-word}
.cyre-mem-meta{font-size:11px;line-height:1.4;color:var(--cy-ui-soft);font-variant-numeric:tabular-nums}
.cyre-mem-item > .cyre-btn{align-self:flex-end;margin-top:2px;font-size:11.5px;padding:3px 9px}
.cyre-mem-file{flex-wrap:wrap;align-items:center;gap:6px 8px;padding-top:2px}
.cyre-mem-path{
  flex:1 1 100%;min-width:0;font-size:11px;line-height:1.5;
  color:var(--cy-ui-soft);word-break:break-all;
  font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
}

/* ---- 面板里的两块新卡片：画像与关系 / 记忆管理增强 ----
   复用 .cyre-* 的变量与圆角，不引入新依赖；长内容由 .cyre-editor 自己滚。 */
.cyre-card{
  display:flex;flex-direction:column;gap:8px;margin-top:10px;
  padding:10px 12px;border-radius:14px;
  border:1px solid var(--cy-ui-line);background:var(--cy-ui-face2);
  /* 液态玻璃：底色仍走主题变量，只是叠一层半透明渐变 + 内高光 + 外投影。
     真正的"玻璃感"来自那两道 inset 高光（上沿亮、下沿收），不是模糊；
     模糊只负责把背后的内容推开，给文字让出可读的底。 */
  background-image:linear-gradient(135deg,
    color-mix(in srgb, var(--cy-ui-face2) 78%, white 22%) 0%,
    color-mix(in srgb, var(--cy-ui-face2) 92%, black 8%) 46%,
    color-mix(in srgb, var(--cy-ui-face2) 84%, white 16%) 100%);
  border-color:color-mix(in srgb, var(--cy-ui-line) 70%, white 30%);
  box-shadow:
    inset 0 1px 0 rgba(255,255,255,.55),
    inset 0 -1px 0 rgba(255,255,255,.16),
    0 6px 22px rgba(180,120,160,.10);
  backdrop-filter:blur(18px) saturate(165%);
  -webkit-backdrop-filter:blur(18px) saturate(165%);
}
@supports not (backdrop-filter:blur(1px)){
  .cyre-card{background-image:none}
}
/* 深色皮肤下内高光要收敛，否则整块发白发灰。 */
/* ── 液态玻璃：只做透明度，不用 backdrop-filter ──────────────────
   参考 dsh-liquid-glass 的实测结论：backdrop-filter 会创建 containing block，
   把设置弹窗和浮层搞坏（他们踩过，我们之前给 shell.overlay 加模糊也糊过整窗）。
   所以这里的"玻璃"靠两件事：
     1. 把 DSH 的面色 token 换成半透明——本文件里那组 --dsw-* 覆盖，
     2. 结构层只加内高光和细白边，让边缘有"玻璃厚度"，不加任何模糊。 */
body[data-dsh-cyrene][data-cyrene-skin="on"] [data-chat-flow] [class*="bubble"]{
  box-shadow:
    inset 0 1px 0 rgba(255,255,255,.55),
    0 4px 16px rgba(176,120,156,.10);
  border:1px solid rgba(255,255,255,.42);
}
body[data-dsh-cyrene][data-cyrene-skin="on"] [data-composer-card]{
  box-shadow:
    inset 0 1px 0 rgba(255,255,255,.8),
    inset 0 -1px 0 rgba(255,255,255,.24),
    0 8px 26px rgba(176,120,156,.13);
  border:1px solid rgba(255,255,255,.55);
}
body[data-dsh-cyrene][data-cyrene-skin="on"] [data-code-block-content]{
  /* 代码块也做成液态玻璃：底色 token 本是半透明，补上真模糊与上下高光。
     对比度靠"底色够深 + 模糊"守住，不会因为透明而看不清字。 */
  -webkit-backdrop-filter:blur(16px) saturate(160%);
  backdrop-filter:blur(16px) saturate(160%);
  box-shadow:
    inset 0 1px 0 rgba(255,255,255,.22),
    inset 0 -1px 0 rgba(255,255,255,.07),
    0 8px 24px rgba(20,10,20,.20);
  border:1px solid rgba(255,255,255,.16);
}
/* ── 真·液态玻璃（可选，默认关） ──────────────────────────────────
   做法：给本插件自己的每一块面加一个 ::before，让它只承载
   的 backdrop-filter，再用 SVG 位移滤镜把「背后的像素」扭出折射起伏。
   两条硬约束，都是踩出来的：
     1. 滤镜挂在 ::before 上，不挂在元素本身 —— 否则文字会跟着扭；
     2. 只作用于 .cyre-* 自己的界面，绝不碰 [data-slot] 槽位 ——
        那会创建 containing block，把设置弹窗和浮层搞坏。
   开销：feTurbulence + feDisplacementMap 是逐像素算的，手机上明显吃 GPU，
   所以做成开关，默认 off。 */
/* 折射要铺在**大面积**上才看得出来。只给小卡片加滤镜，视觉上仍然像塑料。 */
body[data-dsh-cyrene][data-cyrene-glass="heavy"] [data-dockkit-pane],
body[data-dsh-cyrene][data-cyrene-glass="heavy"] [data-dockkit-float],
body[data-dsh-cyrene][data-cyrene-glass="heavy"] [role="dialog"],
body[data-dsh-cyrene][data-cyrene-glass="heavy"] [data-code-block-content]{
  backdrop-filter:url(#cyrene-theme-change-liquid) blur(10px) saturate(170%);
  -webkit-backdrop-filter:url(#cyrene-theme-change-liquid) blur(10px) saturate(170%);
}
body[data-dsh-cyrene][data-cyrene-glass="heavy"] .cyre-page,
body[data-dsh-cyrene][data-cyrene-glass="heavy"] .cyre-editor,
body[data-dsh-cyrene][data-cyrene-glass="heavy"] .cyre-panel{
  background-color:transparent;
  background-image:none;
}
/* 宿主的插件面板/设置面板容器：折射档下也让它透明，
   否则我们的页面透明、它自己的白底还在，交界处就是一条硬边（截图里的"分层"）。 */
body[data-dsh-cyrene][data-cyrene-glass="heavy"] [data-cordis-panel],
body[data-dsh-cyrene][data-cyrene-glass="heavy"] [data-plugin-panel]{
  background-color:transparent;
  background-image:none;
}
body[data-dsh-cyrene][data-cyrene-glass="heavy"] .cyre-card{
  position:relative;
  isolation:isolate;
  background-color:transparent;
}
body[data-dsh-cyrene][data-cyrene-glass="heavy"] .cyre-card::before{
  content:"";
  position:absolute;
  inset:0;
  border-radius:inherit;
  z-index:-1;
  background:linear-gradient(135deg,rgba(255,255,255,.34),rgba(255,255,255,.10) 52%,rgba(255,255,255,.28));
  backdrop-filter:url(#cyrene-theme-change-liquid) blur(6px) saturate(150%);
  -webkit-backdrop-filter:url(#cyrene-theme-change-liquid) blur(6px) saturate(150%);
  box-shadow:
    inset 0 1px 0 rgba(255,255,255,.85),
    inset 0 -1px 0 rgba(255,255,255,.30),
    0 10px 30px rgba(176,120,156,.16);
}
body[data-dsh-cyrene][data-cyrene-glass="heavy"][data-theme="dark"] .cyre-card::before{
  background:linear-gradient(135deg,rgba(64,46,62,.42),rgba(38,30,42,.20) 52%,rgba(58,42,56,.36));
  box-shadow:
    inset 0 1px 0 rgba(255,255,255,.22),
    inset 0 -1px 0 rgba(255,255,255,.06),
    0 10px 30px rgba(0,0,0,.34);
}
@supports not (backdrop-filter:url(#x)){
  body[data-dsh-cyrene][data-cyrene-glass="heavy"] .cyre-card::before{
    backdrop-filter:blur(10px) saturate(175%);
  }
}
body[data-dsh-cyrene][data-cyrene-skin="on"] [data-slot="sidebar"]{
  box-shadow:inset -1px 0 0 rgba(255,255,255,.45);
}
body[data-dsh-cyrene][data-cyrene-skin="on"][data-theme="dark"] [data-slot="sidebar"]{
  box-shadow:inset -1px 0 0 rgba(255,255,255,.12);
}
body[data-dsh-cyrene][data-cyrene-skin="on"] .cyre-card{
  box-shadow:
    inset 0 1px 0 rgba(255,255,255,.14),
    inset 0 -1px 0 rgba(255,255,255,.05),
    0 6px 22px rgba(0,0,0,.28);
}
.cyre-ring{display:inline-flex;align-items:center;color:var(--cy-ui-accent,#e8699f);transition:color .2s ease}
.cyre-ring.warm{color:#e8a33d}
.cyre-ring.alert{color:#e0575b}
.cyre-ring-label{font-size:11.5px;color:var(--cy-ui-soft);font-variant-numeric:tabular-nums}
.cyre-card-head{
  display:flex;align-items:center;gap:8px;
  font-size:12.5px;font-weight:600;color:var(--cy-ui-text);
}
.cyre-kv{
  margin:0;font-size:11.5px;line-height:1.65;color:var(--cy-ui-text);
  white-space:pre-line;word-break:break-word;
}
.cyre-select{
  min-width:0;padding:5px 8px;font:inherit;font-size:11.5px;
  color:var(--cy-ui-text);border:1px solid var(--cy-ui-line);
  border-radius:9px;background:var(--cy-ui-face);
}
/* ── 表单行：左标签右控件 ────────────────────────────────────────
   之前把 select 塞进 .cyre-switch（那是给复选框用的），行高和间距都不对，
   原生下拉箭头在深色皮肤下还看不见。改成独立一行 + 自绘箭头。 */
/* ── 自绘下拉 ────────────────────────────────────────────────────
   原生 select 在部分 WebView 里点了不弹、optgroup 也不渲染，所以自己画：
   按钮 + 绝对定位的菜单。菜单走玻璃底，和面板其他卡片一套语言。 */
.cyre-dd{position:relative;flex:1 1 auto;min-width:0}
.cyre-dd-btn{
  display:flex;align-items:center;gap:8px;width:100%;min-width:0;
  padding:7px 11px;font:inherit;font-size:12.5px;
  color:var(--cy-ui-text);text-align:left;cursor:pointer;
  border:1px solid var(--cy-ui-line);border-radius:11px;
  background-image:linear-gradient(135deg,
    rgba(255,255,255,.55), rgba(255,255,255,.22) 52%, rgba(255,255,255,.45));
  background-color:transparent;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.6);
}
.cyre-dd-btn:hover{border-color:rgba(232,105,159,.45)}
.cyre-dd-btn:focus-visible{
  outline:none;border-color:var(--cy-ui-accent,#e8699f);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.6),0 0 0 3px rgba(232,105,159,.18);
}
.cyre-dd-label{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cyre-dd-caret{
  flex:0 0 auto;width:7px;height:7px;margin-top:-3px;
  border-right:1.5px solid var(--cy-ui-soft);
  border-bottom:1.5px solid var(--cy-ui-soft);
  transform:rotate(45deg);opacity:.75;
}
.cyre-dd-menu{
  position:absolute;z-index:30;left:0;right:0;top:calc(100% + 6px);
  max-height:260px;overflow:auto;
  padding:6px;border-radius:13px;
  border:1px solid rgba(255,255,255,.5);
  background-color:rgba(255,252,254,.92);
  box-shadow:0 12px 32px rgba(150,90,130,.22);
  backdrop-filter:blur(18px) saturate(160%);
  -webkit-backdrop-filter:blur(18px) saturate(160%);
}
.cyre-dd-group{
  padding:6px 9px 3px;font-size:10.5px;letter-spacing:.4px;
  color:var(--cy-ui-soft);text-transform:none;
}
.cyre-dd-item{
  display:block;width:100%;text-align:left;
  padding:7px 10px;border:0;border-radius:9px;background:none;
  font:inherit;font-size:12.5px;color:var(--cy-ui-text);cursor:pointer;
}
.cyre-dd-item:hover{background:rgba(232,105,159,.12)}
.cyre-dd-item.is-on{background:rgba(232,105,159,.18);font-weight:600}
.cyre-field-control--start{justify-content:flex-start;gap:10px}
body[data-dsh-cyrene][data-cyrene-skin="on"][data-ds-dark-theme] .cyre-dd-btn{
  background-image:linear-gradient(135deg,
    rgba(74,52,70,.62), rgba(52,38,52,.42) 52%, rgba(70,50,68,.56));
  box-shadow:inset 0 1px 0 rgba(255,255,255,.14);
}
body[data-dsh-cyrene][data-cyrene-skin="on"][data-ds-dark-theme] .cyre-dd-menu{
  background-color:rgba(40,30,38,.94);
  border-color:rgba(255,255,255,.14);
  box-shadow:0 12px 32px rgba(0,0,0,.45);
}
.cyre-field{
  display:flex;align-items:center;gap:10px;
  padding:6px 2px;border-radius:12px;
}
.cyre-field-label{
  flex:0 0 auto;font-size:12.5px;color:var(--cy-ui-soft);
}
.cyre-field-control{
  position:relative;flex:1 1 auto;display:flex;align-items:center;
  min-width:0;
}
.cyre-select--field{
  appearance:none;-webkit-appearance:none;
  width:100%;min-width:0;
  padding:7px 28px 7px 11px;
  font:inherit;font-size:12.5px;
  color:var(--cy-ui-text);
  border:1px solid var(--cy-ui-line);
  border-radius:11px;
  /* 玻璃底：比面板底色再透一点，和周围一体的感觉 */
  background-image:linear-gradient(135deg,
    rgba(255,255,255,.55), rgba(255,255,255,.22) 52%, rgba(255,255,255,.45));
  background-color:transparent;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.6);
  text-overflow:ellipsis;
  cursor:pointer;
}
.cyre-select--field:focus-visible{
  outline:none;
  border-color:var(--cy-ui-accent,#e8699f);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.6), 0 0 0 3px rgba(232,105,159,.18);
}
/* 自绘箭头：原生箭头在深色皮肤里几乎看不见 */
.cyre-field-chevron{
  position:absolute;right:10px;top:50%;width:7px;height:7px;
  margin-top:-5px;pointer-events:none;
  border-right:1.5px solid var(--cy-ui-soft);
  border-bottom:1.5px solid var(--cy-ui-soft);
  transform:rotate(45deg);
  opacity:.75;
}
body[data-dsh-cyrene][data-cyrene-skin="on"][data-ds-dark-theme] .cyre-select--field{
  background-image:linear-gradient(135deg,
    rgba(74,52,70,.62), rgba(52,38,52,.42) 52%, rgba(70,50,68,.56));
  box-shadow:inset 0 1px 0 rgba(255,255,255,.14);
}
/* 选项列表：部分 WebView 会忽略，但能生效的地方尽量跟主题一致 */
.cyre-select--field option,
.cyre-select--field optgroup{
  color:var(--cy-ui-text);
  background:var(--cy-ui-face);
}
.cyre-memx-list{display:flex;flex-direction:column;gap:8px;min-height:0}
.cyre-memx-item{
  display:flex;flex-direction:column;gap:5px;
  padding:8px 10px;border-radius:12px;
  border:1px solid var(--cy-ui-line);background:var(--cy-ui-face);
}
/* 状态灰显：archived 只留轮廓，仍然可读（面板里不是删除）。 */
.cyre-memx-item[data-status="archived"]{opacity:.55}
.cyre-memx-item[data-status="aging"]{opacity:.8}
.cyre-memx-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.cyre-memx-badge{
  padding:1px 6px;border-radius:999px;font-size:10.5px;line-height:1.5;
  color:var(--cy-ui-text);border:1px solid var(--cy-ui-line);
  background:rgba(255,255,255,.5);
}
.cyre-memx-badge--summary{color:#a24a78;border-color:rgba(210,110,160,.45)}
.cyre-memx-status{font-size:10.5px;color:var(--cy-ui-soft)}
.cyre-memx-pin{margin-left:auto;padding:2px 8px;font-size:10.5px}
.cyre-memx-text{margin:0;font-size:12px;line-height:1.6;color:var(--cy-ui-text);word-break:break-word}
.cyre-memx-bar{
  height:4px;border-radius:999px;overflow:hidden;
  background:rgba(190,120,155,.18);
}
.cyre-memx-fill{display:block;height:100%;border-radius:inherit;background:linear-gradient(90deg,#f08bb8,#d9558f)}
.cyre-emobars{display:flex;flex-direction:column;gap:4px;margin-top:6px}
.cyre-emobar{display:grid;grid-template-columns:44px 1fr 36px;align-items:center;gap:8px;font-size:11px;color:var(--cy-ui-soft)}
.cyre-emobar-label{white-space:nowrap}
.cyre-emobar-track{display:block;height:6px;border-radius:999px;background:var(--cy-ui-face2);overflow:hidden}
.cyre-emobar-fill{display:block;height:100%;border-radius:inherit;background:linear-gradient(90deg,#f08bb8,#d9558f)}
.cyre-emobar-num{text-align:right;font-variant-numeric:tabular-nums}

/* =====================================================================
   对话界面微调（不跟主题开关走：换掉新会话欢迎页的内置鱼 + 自带艺术字欢迎语，
   并把输入框的默认占位提示换成昔涟的招呼语）
   ===================================================================== */

/* ---- 新会话欢迎页：形象 + 艺术字欢迎语 ---- */
/* 内置文案（「探索未至之境」）和我们的形象同在一行 [class*="_headline"] 里，
   有我们的形象时把它藏掉。藏哪个 span 要按运行版来：运行版把它放在 [class*="_titleGroup"]
   里、是个没有 class 的 span（带 class 的同级是「预览版」badge）；早一些的构建则给它
   _headlineText。两种都写上；顺带把 grid 那版的首列从 34px 放开，72px 的头像才不被压扁。 */
[class*="_headline"]:has(.cyre-hero){grid-template-columns:auto}
[class*="_headline"]:has(.cyre-hero) [class*="_headlineText"],
[class*="_headline"]:has(.cyre-hero) [class*="_titleGroup"] > span:not([class]){display:none}
/* 官方那枚「预览版」徽标也一起收掉：有昔涟的形象和欢迎语时，这一行只留它们俩。 */
[class*="_headline"]:has(.cyre-hero) [class*="_previewBadge"]{display:none}
/* 整行都不接指针：这一行只剩昔涟的形象和欢迎语，点哪都不该有反应。
   写在行上（而不是只写在自己的容器上），免得宿主那层槽位外壳把点击接走。 */
[class*="_headline"]:has(.cyre-hero){pointer-events:none;user-select:none;-webkit-user-select:none}
.cyre-hero{
  display:inline-flex;
  align-items:center;
  justify-content:center;
  gap:12px;
  /* 这一行是纯装饰：形象点不响、文字选不中、图也拖不动。
     pointer-events / user-select 都会被继承，所以写在容器上就够；
     cursor:default 是给"手型光标"兜底（万一哪层宿主元素带了 cursor:pointer）。 */
  pointer-events:none;
  user-select:none;
  -webkit-user-select:none;
  cursor:default;
}
.cyre-hero-mark{
  display:block;
  height:72px;
  width:auto;
  max-width:96px;
  object-fit:contain;
  /* 素材本身就是带透明通道的贴纸（meme 里的 Q 版立绘），是"把图单独扣出来贴上去"的那种：
     所以这里**什么都不再画**——没有 border、没有底盘、没有 border-radius、没有遮罩，
     抠出来的轮廓自己就是边界，和背景之间没有任何过渡痕迹。
     这层投影是 drop-shadow，跟着 alpha 轮廓走（不是 box-shadow 那种方框影），
     只是让她像贴纸一样落在页面上；不想要的话删掉这一行即可。 */
  filter:drop-shadow(0 5px 12px rgba(198,110,158,.26));
  /* 不许拖拽：Chromium 里图片默认可以被拖出一个影子，这里关掉。 */
  -webkit-user-drag:none;
}
.cyre-hero-mark[data-cyre-missing="1"]{display:none}
.cyre-hero-title{
  display:inline-flex;
  align-items:baseline;
  gap:2px;
  /* 方正舒体打头（笔画细、有手写味），其次幼圆、华文琥珀；最后一定收在无衬线，
     免得哪个字重的字体没命中时掉回宋体那一类衬线字（「不要再像宋体」）。 */
  font-family:"FZShuTi","方正舒体","YouYuan","幼圆","STHupo","华文琥珀","Microsoft YaHei UI","微软雅黑",system-ui,sans-serif;
  font-size:32px;
  line-height:40px;
  font-weight:600;
  letter-spacing:1px;
}
.cyre-hero-title-text{
  /* 粉 → 白：上端是饱和的粉，越往下越浅，最后落到近白 */
  background:linear-gradient(168deg,#ff7cbb 0%,#ffa9d0 34%,#ffd8ea 68%,#fff7fc 100%);
  -webkit-background-clip:text;
  background-clip:text;
  -webkit-text-fill-color:transparent;
  color:transparent;
  /* 白尾部分在白底上会飘，所以描一圈粉边 + 一层很浅的粉影把它托住 */
  -webkit-text-stroke:1.1px #e8699f;
  filter:drop-shadow(0 1px 0 rgba(255,255,255,.85)) drop-shadow(0 3px 8px rgba(206,100,152,.34));
}
@supports not (background-clip:text){
  .cyre-hero-title-text{background:none;color:#d1538f;-webkit-text-fill-color:currentColor;text-shadow:0 1px 0 rgba(255,255,255,.8)}
}
.cyre-hero-note{
  font-family:inherit;
  font-size:.86em;
  color:#e0629f;
  -webkit-text-fill-color:currentColor;
  animation:cyre-note-float 2.8s ease-in-out infinite;
}
@keyframes cyre-note-float{
  0%,100%{transform:translateY(0) rotate(-7deg)}
  50%{transform:translateY(-5px) rotate(7deg)}
}
@media (prefers-reduced-motion: reduce){
  .cyre-hero-note{animation:none}
}
/* 手动「减少动效」：和系统偏好同一条路子，但由设置页开关控制。
   只关装饰性动画（欢迎语浮动 / 闪烁高亮 / 背景淡入 / 圆环变色），
   不动宿主自己的动效，也不影响任何功能。 */
body[data-dsh-cyrene][data-cyrene-motion="reduced"] .cyre-hero-note,
body[data-dsh-cyrene][data-cyrene-motion="reduced"] .cyre-flash{
  animation:none;
}
body[data-dsh-cyrene][data-cyrene-motion="reduced"] .cyre-bg-img{
  transition:none;
}
body[data-dsh-cyrene][data-cyrene-motion="reduced"] .cyre-ring{
  transition:none;
}
/* ---- 窄屏（手机 / 分屏 / 桌面小窗）----
   欢迎页那一行是「头像 + 32px 艺术字」，在 360px 宽的屏上会整行顶出去。
   窄屏时缩字号、允许换行、把形象收小；覆盖层也用满可用宽度。 */
/* ---- 记忆星图：整页覆盖层 + 原生 canvas 2D 力导向 ----
   星图用深色底：星点要靠对比度才亮得起来。开合方式和背景管理器一样
   （挂在 body 上的覆盖层，Esc / ✕ 关闭），但铺满视口而不是右下角一页。 */
.cyre-overlay--graph{
  top:10px;
  left:10px;
  right:10px;
  bottom:10px;
  width:auto;
  max-width:none;
  max-height:none;
  padding:12px;
  border-color:rgba(214,184,255,.2);
  background:radial-gradient(140% 110% at 50% 0%, #251a36 0%, #140e20 52%, #090612 100%);
  box-shadow:0 30px 90px rgba(0,0,0,.6);
  color:#efe7ff;
}
.cyre-overlay--graph .cyre-overlay-title{color:#f4ecff}
.cyre-overlay--graph .cyre-close{color:#cbb9ee;border-color:rgba(214,184,255,.24)}
.cyre-overlay--graph .cyre-close:hover{background:rgba(214,184,255,.14)}
.cyre-graph{display:flex;flex-direction:column;gap:8px;flex:1 1 auto;min-height:0}
.cyre-graph-bar{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.cyre-graph-search{
  flex:1 1 180px;min-width:120px;
  padding:5px 10px;border-radius:9px;
  border:1px solid rgba(214,184,255,.26);
  background:rgba(255,255,255,.06);
  color:#f4ecff;font:inherit;font-size:12px;
}
.cyre-graph-search::placeholder{color:rgba(203,185,238,.6)}
.cyre-graph-btn{
  padding:4px 10px;border-radius:9px;cursor:pointer;
  border:1px solid rgba(214,184,255,.26);
  background:rgba(255,255,255,.05);
  color:#e7dcff;font:inherit;font-size:11.5px;
}
.cyre-graph-btn:hover{background:rgba(214,184,255,.14)}
.cyre-graph-btn[data-on="1"]{border-color:rgba(120,230,214,.55);color:#a9f2e8;background:rgba(95,224,212,.12)}
.cyre-graph-status{margin-left:auto;font-size:11.5px;color:#b9a9d9;font-variant-numeric:tabular-nums}
.cyre-graph-legend{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:11px;color:#b9a9d9}
.cyre-graph-legend span{display:inline-flex;align-items:center;gap:4px}
.cyre-graph-swatch{display:inline-block;width:8px;height:8px;border-radius:50%;box-shadow:0 0 8px currentColor}
.cyre-graph-swatch--gray{background:#a7b6d8;box-shadow:0 0 8px #8296c8}
.cyre-graph-swatch--purple{background:#c9a6ff;box-shadow:0 0 8px #a274ff}
.cyre-graph-stage{
  position:relative;flex:1 1 auto;min-height:0;
  border-radius:14px;overflow:hidden;
  border:1px solid rgba(214,184,255,.14);
  background:#090612;
  touch-action:none;
}
.cyre-graph-canvas{display:block;width:100%;height:100%;cursor:grab}
.cyre-graph-canvas[data-dragging="1"]{cursor:grabbing}
.cyre-graph-card{
  position:absolute;right:10px;bottom:10px;z-index:2;
  width:min(320px, calc(100% - 20px));max-height:62%;
  overflow:auto;padding:10px 12px;border-radius:12px;
  border:1px solid rgba(214,184,255,.28);
  background:rgba(20,14,32,.92);
  -webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);
  box-shadow:0 12px 32px rgba(0,0,0,.5);
  font-size:12px;line-height:1.6;color:#e9e0fb;
}
.cyre-graph-card[hidden],.cyre-graph-empty[hidden]{display:none}
.cyre-graph-card-head{display:flex;align-items:flex-start;gap:8px}
.cyre-graph-card-title{flex:1 1 auto;font-size:12.5px;color:#fff}
.cyre-graph-card-close{
  flex:0 0 auto;width:20px;height:20px;border-radius:50%;cursor:pointer;
  border:1px solid rgba(214,184,255,.3);background:transparent;color:#cbb9ee;
  line-height:1;font-size:10px;padding:0;
}
.cyre-graph-card-meta{margin-top:4px;font-size:11px;color:#b9a9d9;font-variant-numeric:tabular-nums}
.cyre-graph-card-text{margin:6px 0 0;white-space:pre-wrap;word-break:break-word;color:#e9e0fb}
.cyre-graph-card-tags{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}
.cyre-graph-tag{padding:1px 7px;border-radius:999px;background:rgba(214,184,255,.14);color:#d9c9ff;font-size:10.5px}
.cyre-graph-card-time{margin-top:6px;font-size:10.5px;color:#9c8ebd}
.cyre-graph-empty{
  position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);
  max-width:80%;text-align:center;font-size:12.5px;line-height:1.7;color:#b9a9d9;
}
.cyre-graph-hint{margin:0;font-size:10.5px;color:#9c8ebd}

@media (max-width: 620px){
  body[data-dsh-cyrene][data-cyrene-skin="on"] .cyre-hero{
    flex-wrap:wrap;
    gap:6px 8px;
    max-width:calc(100vw - 28px);
    padding:0 4px;
  }
  body[data-dsh-cyrene][data-cyrene-skin="on"] .cyre-hero-mark{height:52px;max-width:64px}
  body[data-dsh-cyrene][data-cyrene-skin="on"] .cyre-hero-title{
    flex-wrap:wrap;
    justify-content:center;
    max-width:100%;
    font-size:clamp(19px, 6.2vw, 26px);
    line-height:1.32;
    letter-spacing:.5px;
  }
  body[data-dsh-cyrene][data-cyrene-skin="on"] .cyre-hero-title-text{
    -webkit-text-stroke:.8px #e8699f;
    overflow-wrap:anywhere;
  }
  body[data-dsh-cyrene][data-cyrene-skin="on"] .cyre-hero-note{font-size:.8em}
  .cyre-overlay{
    width:calc(100vw - 20px);
    max-width:calc(100vw - 20px);
    max-height:calc(100vh - 28px);
    padding:14px 12px;
  }
  .cyre-overlay--wide{width:calc(100vw - 20px)}
  .cyre-overlay--graph{
    top:6px;left:6px;right:6px;bottom:6px;
    width:auto;max-width:none;max-height:none;
    padding:10px 8px;border-radius:14px;
  }
  .cyre-graph-status{margin-left:0}
}
/* 横屏手机 / 很矮的窗口：欢迎页只留一句能看的话，不再和输入框抢高度。 */
@media (max-height: 480px){
  body[data-dsh-cyrene][data-cyrene-skin="on"] .cyre-hero-mark{height:44px;max-width:56px}
  body[data-dsh-cyrene][data-cyrene-skin="on"] .cyre-hero-title{font-size:clamp(17px, 4.6vw, 22px);line-height:1.2}
}

/* ---- 输入框占位提示 ---- */
/* 可见的那句占位提示是 [data-composer-input] 的紧邻兄弟 [data-composer-placeholder]
   （宿主把同一段文案既写到 contenteditable 的 data-placeholder 上，也写进它自己的
   文本节点），没有 i18n 覆盖的口子；把原字染成透明，再用自己的 ::after 写一句。
   闸门开在兄弟节点的 data-placeholder 前缀上：只有「默认」与「欢迎页默认」这两种
   文案会被换掉，「会话不可用 / 父会话已离线 / 排队插话 / 计划模式 / 选择工作区」
   这些状态提示原样保留。纯 CSS：不动 DOM、不碰宿主词典。 */
body[data-dsh-cyrene] [data-composer-input][data-placeholder^="发消息或创建任务"] + [data-composer-placeholder],
body[data-dsh-cyrene] [data-composer-input][data-placeholder^="描述你想要构建的内容"] + [data-composer-placeholder],
body[data-dsh-cyrene] [data-composer-input][data-placeholder^="Message or run a task"] + [data-composer-placeholder],
body[data-dsh-cyrene] [data-composer-input][data-placeholder^="Describe what you want to build"] + [data-composer-placeholder]{color:transparent}
/* 透明的那串原字仍然占着宽度：直接往后接一句会被它顶到右边去（欢迎页那版容器是
   -webkit-box + 两行 clamp，还会把新文案挤到第二行）。所以把新文案绝对定位钉回
   容器左上角——那正是原字的起点，也就和输入的文字同一个左边距。 */
body[data-dsh-cyrene] [data-composer-input][data-placeholder^="发消息或创建任务"] + [data-composer-placeholder]::after,
body[data-dsh-cyrene] [data-composer-input][data-placeholder^="描述你想要构建的内容"] + [data-composer-placeholder]::after,
body[data-dsh-cyrene] [data-composer-input][data-placeholder^="Message or run a task"] + [data-composer-placeholder]::after,
body[data-dsh-cyrene] [data-composer-input][data-placeholder^="Describe what you want to build"] + [data-composer-placeholder]::after{
  content:"${PLACEHOLDER_TEXT}";
  position:absolute;
  left:0;
  top:0;
  text-align:left;
  white-space:nowrap;
  /* 明写一套无衬线：这句是中文，掉进衬线字库里就会像宋体 */
  font-family:"Microsoft YaHei UI","微软雅黑","PingFang SC","Hiragino Sans GB","Noto Sans SC",system-ui,sans-serif;
  font-size:inherit;
  line-height:inherit;
  color:var(--dsw-alias-label-caption, rgba(120,90,110,.78));
}
/* ---- 桌宠（Live2D） ---- */
/* 只用本包自己的 cyre-pet-* 类名：dsh-cyrene 也有一套 .cyrene-pet-*，
   两边同时装的时候样式和 querySelector 都不会互相串。 */
.cyre-pet{
  position:fixed;
  right:18px;
  bottom:16px;
  width:220px;
  height:280px;
  z-index:2147483000;
  pointer-events:none;
  user-select:none;
}
.cyre-pet-canvas{
  display:block;
  width:100%;
  height:100%;
  pointer-events:auto;
  cursor:grab;
  filter:drop-shadow(0 10px 22px rgba(180,70,130,.22));
  touch-action:none;
}
.cyre-pet[data-dragging="1"] .cyre-pet-canvas{cursor:grabbing}
.cyre-pet[data-dragging="1"]{will-change:left,top}
.cyre-pet-loading,
.cyre-pet-error{
  position:absolute;
  left:0;
  right:0;
  bottom:14px;
  text-align:center;
  font-size:12px;
  line-height:1.4;
  pointer-events:none;
}
.cyre-pet-loading{color:rgba(190,90,140,.78)}
.cyre-pet-error{color:#c0446c;padding:0 10px;overflow-wrap:anywhere}
@media (max-width:720px){
  .cyre-pet{right:8px;bottom:8px;width:150px;height:191px}
}
@media (max-height:520px){
  .cyre-pet{width:140px;height:178px}
}

/* =====================================================================
   丝滑动效（Dove-smooth）
   只动 transform / opacity / background-color / box-shadow，避免触发布局；
   全部尊重「减少动效」开关与系统 prefers-reduced-motion。
   ===================================================================== */
body[data-dsh-cyrene]{
  --cy-ease-silk:cubic-bezier(.22,1,.36,1);
  --cy-ease-soft:cubic-bezier(.16,1,.3,1);
  --cy-dur-fast:140ms;
  --cy-dur:260ms;
  --cy-dur-slow:460ms;
}
@keyframes cyre-rise-in{
  from{opacity:0;transform:translateY(14px)}
  to{opacity:1;transform:translateY(0)}
}
@keyframes cyre-fade-up{
  from{opacity:0;transform:translateY(7px)}
  to{opacity:1;transform:translateY(0)}
}
/* 覆盖层打开：从右下轻轻浮起 */
body[data-dsh-cyrene] .cyre-overlay{
  animation:cyre-rise-in var(--cy-dur-slow) var(--cy-ease-silk) both;
  transform-origin:bottom right;
}
/* 分区切换：新面板淡入上浮（display:none → flex 会重新触发动画） */
body[data-dsh-cyrene] .cyre-tabpanel:not([hidden]){
  animation:cyre-fade-up var(--cy-dur) var(--cy-ease-silk) both;
}
/* 所有可点的东西共用一条缓动，手感才一致 */
body[data-dsh-cyrene] .cyre-btn,
body[data-dsh-cyrene] .cyre-tab,
body[data-dsh-cyrene] .cyre-mode-btn,
body[data-dsh-cyrene] .cyre-dd-btn,
body[data-dsh-cyrene] .cyre-search-row,
body[data-dsh-cyrene] .cyre-delegate-item,
body[data-dsh-cyrene] .cyre-character-row,
body[data-dsh-cyrene] .cyre-close,
body[data-dsh-cyrene] .cyre-bg-thumb,
body[data-dsh-cyrene] .cyre-bg-card,
body[data-dsh-cyrene] .cyre-mem-item,
body[data-dsh-cyrene] .cyre-card,
body[data-dsh-cyrene] .cyre-entry{
  transition:
    background-color var(--cy-dur-fast) ease,
    border-color var(--cy-dur-fast) ease,
    color var(--cy-dur-fast) ease,
    box-shadow var(--cy-dur) var(--cy-ease-soft),
    transform var(--cy-dur) var(--cy-ease-silk);
}
/* 按钮悬停上浮、按下回弹（80ms 的短促回馈，像按在软胶上） */
body[data-dsh-cyrene] .cyre-btn:not(:disabled):hover,
body[data-dsh-cyrene] .cyre-mode-btn:not(:disabled):hover,
body[data-dsh-cyrene] .cyre-close:hover{transform:translateY(-1px)}
body[data-dsh-cyrene] .cyre-btn:not(:disabled):active,
body[data-dsh-cyrene] .cyre-mode-btn:not(:disabled):active,
body[data-dsh-cyrene] .cyre-close:active{
  transform:translateY(0) scale(.97);
  transition-duration:80ms;
}
body[data-dsh-cyrene] .cyre-tab:hover{transform:translateX(2px)}
body[data-dsh-cyrene] .cyre-tab[data-active="true"]{box-shadow:0 4px 14px rgba(217,75,134,.28)}
/* 卡片 / 条目：悬停只提一点阴影与描边，不挪位置（长列表不晃眼） */
body[data-dsh-cyrene] .cyre-character-row:hover,
body[data-dsh-cyrene] .cyre-delegate-item:hover,
body[data-dsh-cyrene] .cyre-bg-thumb:hover,
body[data-dsh-cyrene] .cyre-card:hover{box-shadow:0 8px 22px rgba(190,110,160,.16)}
body[data-dsh-cyrene] .cyre-mem-item:hover{border-color:color-mix(in srgb,var(--cy-ui-accent) 35%,var(--cy-ui-line))}
/* 输入框聚焦：光圈柔和地长出来 */
body[data-dsh-cyrene] .cyre-input,
body[data-dsh-cyrene] .cyre-text{
  transition:
    border-color var(--cy-dur-fast) ease,
    background-color var(--cy-dur-fast) ease,
    box-shadow var(--cy-dur) var(--cy-ease-soft);
}
/* 滚动容器：顺滑滚动 + 边界不连带整页 */
body[data-dsh-cyrene] .cyre-editor,
body[data-dsh-cyrene] .cyre-manager-scroll,
body[data-dsh-cyrene] .cyre-mem-list,
body[data-dsh-cyrene] .cyre-search-list,
body[data-dsh-cyrene] .cyre-raw-body{
  scroll-behavior:smooth;
  overscroll-behavior:contain;
}
/* 背景换图与桌宠出入也走同一条缓动 */
body[data-dsh-cyrene][data-cyrene-skin="on"] .cyre-bg-img{transition:opacity 700ms var(--cy-ease-silk)}
body[data-dsh-cyrene] .cyre-pet{
  transition:
    opacity var(--cy-dur-slow) var(--cy-ease-soft),
    transform var(--cy-dur-slow) var(--cy-ease-silk);
}
/* 助手消息旁的朗读按钮：跟宿主 IconActions 行里的小按钮同高 */
.cyre-speak-btn{
  appearance:none;
  border:0;
  background:transparent;
  color:inherit;
  font:inherit;
  font-size:12px;
  line-height:1;
  padding:2px 6px;
  border-radius:8px;
  opacity:.55;
  cursor:pointer;
  transition:
    opacity var(--cy-dur-fast) ease,
    background-color var(--cy-dur-fast) ease,
    transform var(--cy-dur) var(--cy-ease-silk);
}
.cyre-speak-btn:hover{opacity:1;background:rgba(239,107,168,.12)}
.cyre-speak-btn:active{transform:scale(.94)}
.cyre-speak-btn:disabled{opacity:.35;cursor:progress}
/* 减少动效：手动开关与系统偏好都收口到「不播动画、不拖过渡」 */
@media (prefers-reduced-motion: reduce){
  body[data-dsh-cyrene] .cyre-overlay,
  body[data-dsh-cyrene] .cyre-tabpanel:not([hidden]){animation:none}
  body[data-dsh-cyrene] [class*="cyre-"]{
    animation-duration:1ms !important;
    animation-iteration-count:1 !important;
    transition-duration:1ms !important;
    scroll-behavior:auto !important;
  }
}
body[data-dsh-cyrene][data-cyrene-motion="reduced"] .cyre-overlay,
body[data-dsh-cyrene][data-cyrene-motion="reduced"] .cyre-tabpanel:not([hidden]){animation:none}
body[data-dsh-cyrene][data-cyrene-motion="reduced"] [class*="cyre-"]{
  animation-duration:1ms !important;
  animation-iteration-count:1 !important;
  transition-duration:1ms !important;
  scroll-behavior:auto !important;
}
`;

    // ---------------------------------------------------------------------
    // 状态：客户端只缓存一份，真正的真相在宿主半
    // ---------------------------------------------------------------------
    const state = {
      persona: "", enabled: true, theme: true, stickers: true, rev: 0,
      /** 桌宠（Live2D）开关；默认关，避免和 dsh-cyrene 的桌宠叠在一起。 */
      pet: false,
      /** 液态玻璃不透明度（0.25–0.95）。 */
      glassAlpha: 0.55,
      /** 真·液态玻璃（SVG 位移折射）：视觉最像，开销也最大，默认关。 */
      glassHeavy: false,
      /** 减少动效：关装饰性动画，和系统 prefers-reduced-motion 互相独立。 */
      reduceMotion: false,
      /** 记忆整理用哪个模型（空 = 自动）。 */
      memoryLlm: { provider: "", model: "" },
      /** 朗读（TTS）配置：引擎与密钥都由宿主保存，客户端只读快照。 */
      tts: { engine: "off", enabled: false, speed: 1, format: "mp3" },
      /** 聊天里贴图的最大边长（px）：落到 body 上的 --cyre-sticker-size。 */
      stickerSize: 96,
      defaultPersona: "", statePath: "",
      /** 插件自己的版本号（宿主半从 package.json 读出来带过来的，只用于显示）。 */
      pluginVersion: "",
      /** 新会话欢迎语（空串表示用 HERO_TITLE_FALLBACK）；形象字节由宿主半发。 */
      heroTitle: "", heroReady: true,
      /**
       * 整页背景图。current 是"锚点图"的文件名（空串＝按目录顺序第一张），
       * dim 是色纱浓度（越大越淡），rotate/interval 决定要不要自己换下一张。
       * 深浅色与背景图不绑定：外观走宿主主题服务，背景只看 current。
       * 轮换只发生在页面里，不会每次换图都回写宿主（省得写盘写不停）。
       */
      background: { enabled: true, current: "", rotate: false, interval: 90, dim: 0.6 },
    };
    /** 背景图清单（宿主半扫 Background/ 得来的快照）。 */
    let backgroundItems = [];
    let backgroundNote = "";
    /** 当前铺在页面上的那张在清单里的下标（轮换会推着它走）。 */
    let backgroundIndex = 0;
    /** 背景层与轮换定时器（都是模块级：刷新与轮换只动这一份）。 */
    let backgroundLayer = null;
    let rotationTimer = null;
    /** 上一次"按锚点铺图"的凭据：锚点或清单变了才重铺，免得把轮换进度拽回去。 */
    let backgroundAnchor = null;
    /** 表情包清单（宿主半读包内 stickers.json 得来的快照）。 */
    let stickerItems = [];
    let stickerNote = "";
    let ready = false;
    let failure = null;
    const watchers = new Set();
    /** 有未保存编辑的编辑器：外部同步要避开它们，免得盖掉正在写的东西。 */
    const pendingEdits = new Set();

    function log(level, message, error) {
      const emit = console[level] || console.log;
      if (error === undefined) emit("[" + PACKAGE_ID + "] " + message);
      else emit("[" + PACKAGE_ID + "] " + message, error);
    }

    function notify() {
      watchers.forEach((fn) => {
        try {
          fn();
        } catch (error) {
          log("error", "界面刷新失败", error);
        }
      });
    }

    function endpoint() {
      return new URL(API_PATH, document.baseURI).href;
    }

    /**
     * 读写宿主半的 fenced 路由；非 {ok:true,value} 的信封一律当失败。
     * POST 一律带上"我读到的是哪一版"（rev），宿主据此拒绝过期写入；
     * 失败时把宿主的错误码挂在 error.code 上，交给调用方决定要不要重新载入。
     */
    async function request(method, patch) {
      const response = await fetch(endpoint(), method === "POST"
        ? {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(Object.assign({ rev: state.rev }, patch || {})),
        }
        : { method: "GET" });
      const payload = await response.json().catch(() => null);
      if (!response.ok || payload === null || payload.ok !== true || !payload.value) {
        const message = payload && payload.error && payload.error.message
          ? payload.error.message
          : "HTTP " + response.status;
        const error = new Error(message);
        if (payload && payload.error && payload.error.code) error.code = payload.error.code;
        throw error;
      }
      return payload.value;
    }

    /** 通用 GET：走 <base>/cyrene/<path>，同样认 {ok,value} 信封。 */
    async function requestPath(path) {
      const response = await fetch(new URL("cyrene/" + path, document.baseURI).href, { method: "GET" });
      const payload = await response.json().catch(() => null);
      if (!response.ok || payload === null || payload.ok !== true || !payload.value) {
        throw new Error(payload?.error?.message ?? ("HTTP " + response.status));
      }
      return payload.value;
    }

    /** 保存「整理用哪个模型」；空串 = 自动。 */
    async function saveMemoryLlm(patch) {
      const body = Object.assign({}, state.memoryLlm, patch);
      const response = await fetch(new URL("cyrene/memory/llm", document.baseURI).href, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ memoryLlm: body }),
      });
      const payload = await response.json().catch(() => null);
      if (payload === null || payload.ok !== true) throw new Error("保存模型选择失败");
      memoryLlmBook = payload.value ?? memoryLlmBook;
      state.memoryLlm = { provider: body.provider ?? "", model: body.model ?? "" };
      return payload.value;
    }

    /** 最小的 HTML 转义：模型名来自外部配置，不能直接拼进 innerHTML。 */
    function esc(value) {
      return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    }

    function absorb(value) {
      if (typeof value.persona === "string") state.persona = value.persona;
      if (typeof value.enabled === "boolean") state.enabled = value.enabled;
      if (typeof value.theme === "boolean") state.theme = value.theme;
      if (typeof value.stickers === "boolean") state.stickers = value.stickers;
      if (typeof value.pet === "boolean") state.pet = value.pet;
      if (Number.isFinite(value.glassAlpha)) state.glassAlpha = value.glassAlpha;
      if (typeof value.glassHeavy === "boolean") state.glassHeavy = value.glassHeavy;
      if (typeof value.reduceMotion === "boolean") state.reduceMotion = value.reduceMotion;
      if (value.memoryLlm !== null && typeof value.memoryLlm === "object") {
        state.memoryLlm = { provider: value.memoryLlm.provider ?? "", model: value.memoryLlm.model ?? "" };
      }
      if (value.tts !== null && typeof value.tts === "object") {
        const next = { ...state.tts, ...value.tts };
        for (const group of ["mossland", "minimax", "mimo", "gptsovits", "customCloud"]) {
          next[group] = { ...(state.tts[group] ?? {}), ...(value.tts[group] ?? {}) };
        }
        state.tts = next;
      }
      if (Number.isFinite(value.stickerSize)) state.stickerSize = value.stickerSize;
      if (value.hero !== null && typeof value.hero === "object") {
        if (typeof value.hero.title === "string") state.heroTitle = value.hero.title;
        if (typeof value.hero.ready === "boolean") state.heroReady = value.hero.ready;
      }
      if (value.background !== null && typeof value.background === "object") {
        const bg = value.background;
        if (typeof bg.enabled === "boolean") state.background.enabled = bg.enabled;
        if (typeof bg.current === "string") state.background.current = bg.current;
        if (typeof bg.rotate === "boolean") state.background.rotate = bg.rotate;
        if (Number.isFinite(bg.interval)) state.background.interval = bg.interval;
        if (Number.isFinite(bg.dim)) state.background.dim = bg.dim;
      }
      if (Number.isInteger(value.rev) && value.rev >= 0) state.rev = value.rev;
      if (typeof value.defaultPersona === "string") state.defaultPersona = value.defaultPersona;
      if (typeof value.statePath === "string") state.statePath = value.statePath;
      if (typeof value.version === "string") state.pluginVersion = value.version;
      ready = true;
      failure = null;
    }

    /** 主题开关落到 body 属性上；样式表只认 on。贴图大小与色纱浓度落到 CSS 变量上。 */
    // ⚠️ 曾经试过用 ctx.theme.overrideTokens 做玻璃（dsh-liquid-glass 的路子），
    // 但本插件早有一套写死在本文件里的 --dsw-* 覆盖，选择器在 body[...] 上，
    // 优先级高于主题服务在 :root 写的值——结果服务覆写根本没生效。
    // 现在统一成本文件里的 CSS 变量 + --cyre-glass-a 滑块，只保留一条路。
    /**
     * 真·液态玻璃的折射滤镜。
     *
     * 技术点全部来自 dsh-plugin-liquid-glass（神猫君，MIT）的实测参数：
     *  · feTurbulence baseFrequency 0.006 / 0.010、numOctaves 2 —— 频率再高就变成"水波抖"；
     *  · feDisplacementMap scale 26，R/G 通道取位移；
     *  · 滤镜区域放到 124%，否则边缘会被裁掉一圈；
     *  · 每 120ms 微微漂移一次噪声频率，让折射"活着"，慢到不抢注意力。
     *
     * 用法上和它一致：SVG 滤镜塞进 `backdrop-filter: url(#id)`，**不是**给元素加 filter
     * （那样文字会一起扭）。只作用于本插件自己的 .cyre-* 面，不碰 shell 槽位。
     *
     * 尊重 prefers-reduced-motion：会晕的人不该被强制看动效。
     */
    /**
     * 折射光晕层。
     *
     * 为什么必须有它：feDisplacementMap 扭的是「背后的像素」。背后要是纯白，
     * 扭完还是纯白——看起来就是一块塑料。所以折射档下要先铺一层彩色渐变当"底光"，
     * 折射才有东西可弯。（dsh-plugin-liquid-glass 里的 GLOW / STRIPES 就是这个作用，
     * 它注释写的是「demo backlight，有壁纸就关掉」。）
     */
    const GLOW_ID = PACKAGE_ID + "-glow"
    function ensureGlow() {
      if (typeof document.getElementById !== "function") return
      if (document.getElementById(GLOW_ID) !== null) return
      if (typeof document.createElement !== "function") return
      const layer = document.createElement("div")
      layer.id = GLOW_ID
      document.body.prepend(layer)
    }
    function removeGlow() {
      if (typeof document.getElementById !== "function") return
      const layer = document.getElementById(GLOW_ID)
      if (layer !== null) layer.remove()
    }
    const LIQUID_ID = PACKAGE_ID + "-liquid"
    const LIQUID_HOLDER_ID = LIQUID_ID + "-holder"
    let liquidDrift = null
    function stopLiquidDrift() {
      if (liquidDrift !== null) {
        clearInterval(liquidDrift)
        liquidDrift = null
      }
    }
    function ensureLiquidFilter() {
      if (typeof document.createElementNS !== "function") return
      let svg = typeof document.getElementById === "function" ? document.getElementById(LIQUID_HOLDER_ID) : null
      if (svg === null) {
        svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
        svg.setAttribute("id", LIQUID_HOLDER_ID)
        svg.setAttribute("width", "0")
        svg.setAttribute("height", "0")
        svg.setAttribute("aria-hidden", "true")
        svg.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;pointer-events:none"
        svg.innerHTML = '<filter id="' + LIQUID_ID + '" x="-12%" y="-12%" width="124%" height="124%"'
          + ' color-interpolation-filters="sRGB">'
          + '<feTurbulence type="fractalNoise" baseFrequency="0.006 0.010" numOctaves="2" seed="7" result="noise"></feTurbulence>'
          + '<feDisplacementMap in="SourceGraphic" in2="noise" scale="26"'
          + ' xChannelSelector="R" yChannelSelector="G"></feDisplacementMap>'
          + "</filter>"
        document.body.appendChild(svg)
      }
      // 手动「减少动效」优先于系统偏好：滤镜保留（静态折射也好看），只是不再漂移。
      if (state.reduceMotion === true) {
        stopLiquidDrift()
        return
      }
      let reduced = false
      try { reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches } catch { reduced = false }
      if (reduced || liquidDrift !== null) return
      const turb = typeof svg.querySelector === "function" ? svg.querySelector("feTurbulence") : null
      if (turb === null) return
      let phase = 0
      liquidDrift = setInterval(() => {
        phase += 0.006
        try {
          turb.setAttribute("baseFrequency",
            (0.006 + Math.sin(phase) * 0.0012).toFixed(5) + " "
            + (0.010 + Math.cos(phase * 0.8) * 0.0016).toFixed(5))
        } catch { /* 元素已被回收 */ }
      }, 120)
    }

    function applySkin() {
      if (!document.body) return;
      document.body.setAttribute(SKIN_ATTR, state.theme ? "on" : "off");
      document.body.setAttribute("data-cyrene-glass", state.glassHeavy === true ? "heavy" : "off");
      document.body.setAttribute("data-cyrene-motion", state.reduceMotion === true ? "reduced" : "full");
      if (state.theme === true && state.glassHeavy === true) {
        ensureLiquidFilter();
        ensureGlow();
      } else {
        removeGlow();
        stopLiquidDrift();
      }
      const size = Number.isFinite(state.stickerSize) ? Math.round(state.stickerSize) : 96;
      document.body.style.setProperty("--cyre-sticker-size", size + "px");
      // 液态玻璃的不透明度：0.25（很透）→ 0.95（几乎不透明）
      const alpha = Number.isFinite(state.glassAlpha) ? Math.min(0.95, Math.max(0.25, state.glassAlpha)) : 0.55;
      document.body.style.setProperty("--cyre-glass-a", String(alpha));
      applyBackground();
    }

    /** 把设置页里点选的文件读成 data URL（FileReader 在渲染进程里是同步可用的）。 */
    function readAsDataUrl(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(reader.error || new Error("读取文件失败"));
        reader.readAsDataURL(file);
      });
    }

    /**
     * 上传 / 删除自定义表情包：都走宿主半的 fenced 路由，成功回一份新快照。
     * 返回前顺手把新状态吸进 state（rev 也跟着 +1），调用方直接重画即可。
     */
    async function postStickers(action, payload) {
      const url = new URL(STICKERS_PATH + action, document.baseURI).href;
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(Object.assign({ rev: state.rev }, payload || {})),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || body === null || body.ok !== true || !body.value) {
        const message = body && body.error && body.error.message
          ? body.error.message
          : "HTTP " + response.status;
        const error = new Error(message);
        if (body && body.error && body.error.code) error.code = body.error.code;
        throw error;
      }
      if (body.value.state) absorb(body.value.state);
      if (body.value.stickers) applyStickers(body.value.stickers);
      notify();
      return body.value;
    }

    /**
     * 背景图的上传 / 删除：和 /stickers 那两条一样，写操作必须带 rev；
     * 宿主回一份新状态 + 新清单，客户端整体吸收后重铺。
     */
    async function postBackgrounds(action, payload) {
      const url = new URL(BACKGROUNDS_PATH + action, document.baseURI).href;
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(Object.assign({ rev: state.rev }, payload || {})),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || body === null || body.ok !== true || !body.value) {
        const message = body && body.error && body.error.message
          ? body.error.message
          : "HTTP " + response.status;
        const error = new Error(message);
        if (body && body.error && body.error.code) error.code = body.error.code;
        throw error;
      }
      if (body.value.state) absorb(body.value.state);
      if (body.value.backgrounds) applyBackgrounds(body.value.backgrounds);
      applySkin();
      notify();
      return body.value;
    }

    // ---------------------------------------------------------------------
    // 活页面取证（诊断旁路）
    // 桌面外壳的活页面在受限沙箱里既截不了图、也没有 DOM 读取通道，皮肤出现
    // 视觉问题时只能让页面自己把「谁带了 backdrop-filter、谁是大面积半透明」
    // 报给宿主（POST /cyrene/report，只存宿主内存）。任何一步失败都只是少一份
    // 诊断，绝不打扰主题与人格。
    // ---------------------------------------------------------------------
    const REPORT_ATTRS = [
      "data-slot", "data-dockkit-pane", "data-dockkit-float", "data-dockkit-host",
      "data-sidebar-right-panel", "data-sidebar-right-open", "data-shell-overlay", "role",
    ];

    /** 把元素描述成一行可读的标签（tag + 关键属性 + class/id）。 */
    function describeElement(el) {
      const parts = [];
      for (const name of REPORT_ATTRS) {
        const value = el.getAttribute ? el.getAttribute(name) : null;
        // 空字符串是布尔属性的常态（data-shell-overlay=""），照样要报出来。
        if (value === null || value === undefined) continue;
        parts.push(value === "" ? name : name + "=" + String(value).slice(0, 60));
      }
      const cls = el.getAttribute ? el.getAttribute("class") : null;
      if (cls) parts.push("class=" + String(cls).slice(0, 90));
      const id = el.getAttribute ? el.getAttribute("id") : null;
      if (id) parts.push("id=" + String(id).slice(0, 40));
      return el.tagName.toLowerCase() + (parts.length ? "[" + parts.join(" ") + "]" : "");
    }

    /** 从 CSS 颜色里抠出 alpha（不认识就当 1：宁可漏报，也不误报）。 */
    function alphaOf(color) {
      if (typeof color !== "string") return 1;
      const trimmed = color.trim();
      if (/^transparent$/i.test(trimmed)) return 0;
      const match = trimmed.match(/rgba?\(([^)]+)\)/);
      if (match === null) return 1;
      const parts = match[1].split(",").map((piece) => piece.trim());
      if (parts.length < 4) return 1;
      const alpha = Number(parts[3]);
      return Number.isFinite(alpha) ? alpha : 1;
    }

    /**
     * 扫一遍 body 下的元素，挑出「可能造成发糊」的：
     * 带 backdrop-filter 的，以及面积占视口 ≥15% 且背景半透明的。
     */
    function collectReport() {
      const body = document.body;
      if (!body) return null;
      const view = typeof window !== "undefined" ? window : null;
      const width = view && Number.isFinite(view.innerWidth) ? view.innerWidth : 0;
      const height = view && Number.isFinite(view.innerHeight) ? view.innerHeight : 0;
      const viewport = Math.max(1, width * height);
      const read = view && typeof view.getComputedStyle === "function" ? view.getComputedStyle.bind(view) : null;
      const entries = [];
      const queue = [body];
      while (queue.length > 0 && queue.length < 4000) {
        const el = queue.shift();
        if (el.children) for (const child of Array.from(el.children)) queue.push(child);
        if (read === null || typeof el.getBoundingClientRect !== "function") continue;
        const style = read(el);
        if (!style) continue;
        const blur = String(style.backdropFilter || style.webkitBackdropFilter || "none");
        const background = String(style.backgroundColor || "");
        const rect = el.getBoundingClientRect();
        const area = Math.max(0, Math.round(rect.width * rect.height));
        const share = Math.round((area / viewport) * 100);
        const alpha = alphaOf(background);
        const blurred = blur !== "" && blur !== "none";
        if (!blurred && !(alpha < 1 && share >= 15)) continue;
        entries.push({
          el: describeElement(el),
          blur: blurred ? blur : null,
          bg: background,
          alpha: Math.round(alpha * 100) / 100,
          share,
          rect: [Math.round(rect.left), Math.round(rect.top), Math.round(rect.width), Math.round(rect.height)],
          position: style.position,
          visibility: style.visibility,
          zIndex: style.zIndex,
          opacity: style.opacity,
        });
      }
      entries.sort((a, b) => b.share - a.share);
      // 注意：这里刻意不带时间戳 —— 时间戳由 pushReport 在真正上报时加上，
      // 好让「内容没变就不重复上报」的去重真的成立。
      return {
        kind: "cyrene-dom-report",
        theme: state.theme === true,
        viewport: [width, height],
        blurCount: entries.filter((entry) => entry.blur !== null).length,
        entries: entries.slice(0, 60),
      };
    }

    let lastReportJson = "";
    let reportTimer = null;

    /** 上报一份取证；内容与上次相同就不重复发（force 用来抓开机快照）。 */
    async function pushReport(force) {
      const report = collectReport();
      if (report === null) return;
      const text = JSON.stringify(report);
      if (force !== true && text === lastReportJson) return;
      lastReportJson = text;
      const body = JSON.stringify({ ...report, at: new Date().toISOString() });
      try {
        const response = await fetch(new URL(REPORT_PATH, document.baseURI).href, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body,
        });
        // 宿主半还是旧构建时这条路由不存在（404）：清掉去重标记，
        // 这样插件行重载之后无需再刷新页面也能把报告补上。
        if (response !== undefined && response !== null && response.ok === false) lastReportJson = "";
      } catch (error) {
        lastReportJson = "";
        log("warn", "取证上报失败（不影响主题）", error);
      }
    }

    async function load(force) {
      if (ready && force !== true) return;
      try {
        absorb(await request("GET"));
      } catch (error) {
        failure = error;
        log("warn", "读不到宿主设置（" + endpoint() + "），先用本地默认值", error);
      }
      applySkin();
      notify();
    }

    /** 把宿主半给的清单快照吸进本地缓存（含缺失 / 解析失败的提示）。 */
    function applyStickers(value) {
      stickerItems = Array.isArray(value.items) ? value.items : [];
      const missing = Array.isArray(value.missing) ? value.missing.length : 0;
      if (missing > 0) stickerNote = "，另有 " + missing + " 个文件没找到";
      else if (value.error) stickerNote = "（清单解析失败）";
      else stickerNote = "";
    }

    /**
     * 读宿主半的表情包清单（包内 stickers.json + 用户自添加的那些）。
     * 失败只影响这块预览，不影响人格与主题。
     */
    async function loadStickers() {
      try {
        const response = await fetch(new URL(STICKERS_PATH, document.baseURI).href, { method: "GET" });
        const payload = await response.json().catch(() => null);
        if (!response.ok || payload === null || payload.ok !== true || !payload.value) {
          throw new Error("HTTP " + response.status);
        }
        applyStickers(payload.value);
      } catch (error) {
        stickerItems = [];
        stickerNote = "（宿主未响应）";
        log("warn", "读不到表情包清单（不影响主题与人格）", error);
      }
      notify();
    }

    /**
     * 背景层：整页固定在最底层的一层，里面两张 .cyre-bg-img 轮流当"当前图"
     * （换图时新的淡入、旧的淡出，所以不用重建 DOM）+ 一层色纱。
     * 只在 body 上挂一个元素（z-index:-1、pointer-events:none），卸载时整块摘掉。
     */
    function ensureBackgroundLayer() {
      if (backgroundLayer !== null) return backgroundLayer;
      const el = document.createElement("div");
      el.className = "cyre-bg";
      el.setAttribute("aria-hidden", "true");
      const first = document.createElement("div");
      first.className = "cyre-bg-img";
      const second = document.createElement("div");
      second.className = "cyre-bg-img";
      const veil = document.createElement("div");
      veil.className = "cyre-bg-veil";
      el.append(first, second, veil);
      document.body.appendChild(el);
      backgroundLayer = { el, imgs: [first, second], active: 0 };
      return backgroundLayer;
    }

    /**
     * 现在该铺哪一张：只看 `state.background.current`（用户点的那张起点）。
     * 深浅色与背景图**不绑定**——外观归外观、背景归背景，各按各的喜好选。
     */
    function effectiveAnchor() {
      return typeof state.background.current === "string" ? state.background.current : "";
    }

    /** 锚点图在清单里的下标：找不到（被删了 / 还没读过清单）就用第一张。 */
    function anchoredIndex() {
      if (backgroundItems.length === 0) return -1;
      const anchor = effectiveAnchor();
      if (anchor !== "") {
        const found = backgroundItems.findIndex((item) => item.id === anchor);
        if (found >= 0) return found;
      }
      return 0;
    }

    /**
     * 把第 index 张铺上去（下标越界就绕回来）。fade 为 false 时不叠旧图，
     * 首屏直接亮起、不闪一下渐变。
     */
    function showBackground(index, fade) {
      if (backgroundItems.length === 0) return;
      const count = backgroundItems.length;
      const item = backgroundItems[((index % count) + count) % count];
      const layer = ensureBackgroundLayer();
      backgroundIndex = backgroundItems.indexOf(item);
      const next = 1 - layer.active;
      const img = layer.imgs[next];
      const src = backgroundSrc(item);
      img.style.backgroundImage = 'url("' + src + '")';
      // 手机外壳（dsh-mobile-apk）上出现过"图不出"的报告：这里探一次字节能不能取到。
      // CSS 背景的加载失败不会冒到 JS，只能靠这个 <img> 探针把失败记进日志。
      if (typeof Image === "function") {
        const probe = new Image();
        probe.onerror = () => log("warn", "背景图取不到：" + src);
        probe.src = src;
      }
      if (fade === true) layer.imgs[layer.active].removeAttribute("data-active");
      else for (const one of layer.imgs) one.removeAttribute("data-active");
      img.setAttribute("data-active", "1");
      layer.active = next;
    }

    function stopRotation() {
      if (rotationTimer !== null) clearInterval(rotationTimer);
      rotationTimer = null;
    }

    /** 轮换：只换页面上的图，不回写宿主（current 是用户手选的锚点，别被轮换推着走）。 */
    function startRotation() {
      stopRotation();
      if (backgroundItems.length < 2 || typeof setInterval !== "function") return;
      const seconds = Number.isFinite(state.background.interval) ? state.background.interval : BG_INTERVAL_FALLBACK;
      rotationTimer = setInterval(() => {
        showBackground(backgroundIndex + 1, true);
        notify();
      }, Math.max(BG_INTERVAL_MIN, seconds) * 1000);
      if (rotationTimer && typeof rotationTimer.unref === "function") rotationTimer.unref();
    }

    /**
     * 背景的总开关：跟着主题开关走（关掉主题就回到原生外观，图片也没地方透出来）。
     * 图还没读回来（清单为空）时整层不显示，页面上就是原来的粉白渐变。
     * 只有"锚点变了 / 清单变了"才重铺——否则会把轮换走的进度拽回去。
     */
    function applyBackground() {
      if (!document.body) return;
      const bg = state.background;
      const dim = Number.isFinite(bg.dim) ? bg.dim : BG_DIM_FALLBACK;
      document.body.style.setProperty("--cyre-bg-dim", String(dim));
      const on = state.theme === true && bg.enabled === true && backgroundItems.length > 0;
      document.body.setAttribute("data-cyre-bg", on ? "on" : "off");
      if (!on) {
        stopRotation();
        return;
      }
      const anchor = effectiveAnchor();
      const listKey = backgroundItems.map((item) => item.id).join("|") + "#" + anchor;
      if (backgroundAnchor === null
        || backgroundAnchor.listKey !== listKey
        || backgroundAnchor.anchorId !== anchor) {
        showBackground(anchoredIndex(), false);
        backgroundAnchor = { listKey, anchorId: anchor };
      }
      if (bg.rotate === true) startRotation();
      else stopRotation();
    }

    /** 把宿主半给的背景清单吸进本地缓存（含目录读不到 / 空的提示）。 */
    function applyBackgrounds(value) {
      backgroundItems = Array.isArray(value.items) ? value.items : [];
      if (value.error) backgroundNote = "（Background/ 读不出来）";
      else if (backgroundItems.length === 0) backgroundNote = "（Background/ 里还没有图）";
      else backgroundNote = "";
    }

    /**
     * 读背景清单（Background/ 的扫描结果）。每次都带 reload=1：
     * 这一份真相在磁盘上（用户随时往文件夹里丢图），宿主进程活得比页面久，
     * 不强制重扫的话刷新页面也看不到新图。
     * 失败或为空只影响这块：页面照旧是渐变底，主题与人格不受影响。
     */
    async function loadBackgrounds() {
      try {
        const url = new URL(BACKGROUNDS_PATH, document.baseURI);
        url.searchParams.set("reload", "1");
        const response = await fetch(url.href, { method: "GET" });
        const payload = await response.json().catch(() => null);
        if (!response.ok || payload === null || payload.ok !== true || !payload.value) {
          throw new Error("HTTP " + response.status);
        }
        applyBackgrounds(payload.value);
      } catch (error) {
        backgroundItems = [];
        backgroundNote = "（宿主未响应）";
        log("warn", "读不到背景清单（不影响主题与人格）", error);
      }
      applyBackground();
      notify();
    }

    // ---------------------------------------------------------------------
    // 桌宠（Live2D）
    //
    // 只移植「一只会呼吸、会眨眼、会自己动两下」的桌宠，不搬 dsh-cyrene
    // 的主题 CSS。三条硬规矩：
    //   1. 类名全部用 cyre-pet-*（dsh-cyrene 用的是 cyrene-pet-*，互不干扰）；
    //   2. 只有 state.pet === true 才挂 canvas，关掉立刻销毁 PIXI 上下文；
    //   3. 阶段动作 > 情绪表情 > idle：情绪只换表情，只有「平静 → 明显情绪」
    //      才抢一次动作；阶段动作用 FORCE 优先级。
    // ---------------------------------------------------------------------
    /** 当前情绪（只读；面板的「当前情绪」行直接读它）。 */
    let petEmotion = { dimension: null, label: "平静", intensity: 0, presentation: null };
    /** 当前挂着的桌宠运行时；null 表示没挂。 */
    let petRuntime = null;
    let petEngine = null;

    function petUrl(path) {
      return new URL(path, document.baseURI).href;
    }

    /** 按顺序加载一个外部脚本；同一个 src 只加一次。 */
    function loadPetScript(src) {
      return new Promise((resolve, reject) => {
        const existing = document.querySelector('script[data-cyre-pet-src="' + src + '"]');
        if (existing !== null && existing !== undefined) {
          if (existing.dataset && existing.dataset.loaded === "1") {
            resolve();
            return;
          }
          existing.addEventListener("load", () => resolve());
          existing.addEventListener("error", () => reject(new Error("failed to load " + src)));
          return;
        }
        const script = document.createElement("script");
        script.src = src;
        script.setAttribute("data-cyre-pet-src", src);
        script.onload = () => {
          if (script.dataset) script.dataset.loaded = "1";
          resolve();
        };
        script.onerror = () => reject(new Error("failed to load " + src));
        document.head.appendChild(script);
      });
    }

    /** PIXI + Cubism Core + pixi-live2d-display，只初始化一次。 */
    async function initPetEngine() {
      if (petEngine !== null) return petEngine;
      await loadPetScript(PET_PIXI_URL);
      await loadPetScript(petUrl(PET_CORE_URL));
      await loadPetScript(PET_LIVE2D_URL);
      const pixi = typeof window !== "undefined" ? window.PIXI : null;
      if (pixi === null || pixi === undefined) throw new Error("PIXI 没有加载出来");
      if (!pixi.live2d || !pixi.live2d.Live2DModel) throw new Error("pixi-live2d-display 不可用");
      petEngine = { pixi, live2d: pixi.live2d };
      return petEngine;
    }

    /** 把当前情绪的表情补到模型上（模型刚就绪 / 点击临时表情恢复时用）。 */
    function applyEmotionExpression() {
      if (petRuntime === null || petRuntime.model === null) return;
      const expression = petEmotion.presentation && typeof petEmotion.presentation.expression === "string"
        ? petEmotion.presentation.expression
        : "表情回正";
      try {
        petRuntime.model.expression(expression);
      } catch (error) {
        // 单次表情失败不影响呼吸/眨眼这些物理
      }
    }

    /** 情绪变了才调用；expression 总是换，motion 只在「平静 → 明显情绪」时抢一次。 */
    function applyPetEmotion(dominant) {
      const dimension = dominant !== null && dominant !== undefined && typeof dominant.dimension === "string"
        ? dominant.dimension
        : null;
      const previous = petEmotion.dimension;
      const intensity = Number(dominant && dominant.intensity);
      const next = {
        dimension,
        label: dominant !== null && dominant !== undefined && typeof dominant.label === "string" && dominant.label !== ""
          ? dominant.label
          : "平静",
        intensity: Number.isFinite(intensity) ? intensity : 0,
        presentation: dominant !== null && dominant !== undefined && dominant.presentation !== null
          && typeof dominant.presentation === "object"
          ? dominant.presentation
          : null,
      };
      if (next.dimension === previous) {
        // 只更新强度与展示建议，不重播表情——每轮都播会打断思考动作。
        petEmotion = { ...petEmotion, intensity: next.intensity, presentation: next.presentation };
        return;
      }
      petEmotion = next;
      if (petRuntime !== null && petRuntime.model !== null) {
        applyEmotionExpression();
        // 实施单：只有「平静 → 强烈情绪」才播一次对应动作；情绪之间互切只换表情。
        const motion = next.presentation && next.presentation.motion;
        const fromCalm = previous === null || previous === undefined;
        if (fromCalm && motion && typeof motion.group === "string" && Number.isInteger(motion.index)) {
          if (next.intensity >= 0.4) {
            try {
              petRuntime.model.motion(motion.group, motion.index, 2);
            } catch (error) {
              // 动作资源缺失时退回纯表情
            }
          }
        }
      }
      // 面板的「当前情绪」只读行跟着刷新。
      notify();
    }

    /** 阶段动作：优先级最高，用 FORCE(3) 打断正在播的动作。 */
    function applyPetPhase(phase, force) {
      if (petRuntime === null) return;
      if (typeof phase !== "string") return;
      if (force !== true && phase === petRuntime.phase) return;
      petRuntime.phase = phase;
      if (petRuntime.model === null) return;
      const motion = PET_PHASE_MOTION[phase];
      if (motion === undefined) return;
      try {
        petRuntime.model.motion(motion.group, motion.index, 3);
      } catch (error) {
        // 动作文件缺失时静默；呼吸/眨眼仍由 PIXI 物理照常跑
      }
    }

    /** idle 轮播：只在阶段确实空闲时动，10–15 秒一次。 */
    function schedulePetIdle(runtime) {
      if (runtime.idleTimer !== null) clearTimeout(runtime.idleTimer);
      runtime.idleTimer = setTimeout(() => {
        runtime.idleTimer = null;
        if (petRuntime !== runtime) return;
        // 页面隐藏时不播也不续定时器；重新可见时 onPetVisibility 会再挂上。
        if (document.visibilityState !== "visible") return;
        if (runtime.phase === "idle" && runtime.model !== null && state.reduceMotion !== true) {
          const motion = PET_IDLE_MOTIONS[Math.floor(Math.random() * PET_IDLE_MOTIONS.length)];
          try {
            runtime.model.motion(motion.group, motion.index, 1);
          } catch (error) {
            // 忽略：下一轮还会试
          }
        }
        schedulePetIdle(runtime);
      }, PET_IDLE_MS + Math.random() * PET_IDLE_JITTER_MS);
      if (runtime.idleTimer && typeof runtime.idleTimer.unref === "function") runtime.idleTimer.unref();
    }

    /** 点击：随机换一个表情，4 秒后回正到当前情绪。 */
    function onPetClick() {
      const runtime = petRuntime;
      if (runtime === null || runtime.model === null) return;
      // 刚拖完的那一下会跟一个 click，别让它顺手把表情换掉。
      if (Date.now() < (runtime.dragSuppressUntil ?? 0)) return;
      const expression = PET_RANDOM_EXPRESSIONS[Math.floor(Math.random() * PET_RANDOM_EXPRESSIONS.length)];
      try {
        runtime.model.expression(expression);
      } catch (error) {
        return;
      }
      if (runtime.expressionTimer !== null) clearTimeout(runtime.expressionTimer);
      runtime.expressionTimer = setTimeout(() => {
        runtime.expressionTimer = null;
        if (petRuntime === runtime) applyEmotionExpression();
      }, PET_CLICK_REVERT_MS);
      if (runtime.expressionTimer && typeof runtime.expressionTimer.unref === "function") runtime.expressionTimer.unref();
    }

    /** 按 CSS 的 220×280 建画布；加载失败就把一句人话写在画布下面。 */
    async function setupPetModel(runtime) {
      try {
        const engine = await initPetEngine();
        if (petRuntime !== runtime) return;
        const width = Number(runtime.canvas.clientWidth) > 0 ? runtime.canvas.clientWidth : 220;
        const height = Number(runtime.canvas.clientHeight) > 0 ? runtime.canvas.clientHeight : 280;
        const app = new engine.pixi.Application({
          view: runtime.canvas,
          width,
          height,
          transparent: true,
          backgroundAlpha: 0,
          antialias: true,
          resolution: Math.min(window.devicePixelRatio || 1, 2),
          autoDensity: true,
        });
        const model = await engine.live2d.Live2DModel.from(petUrl(PET_MODEL_URL), {
          ticker: app.ticker,
          autoHitTest: false,
          autoFocus: false,
        });
        if (petRuntime !== runtime) {
          try { app.destroy(true, { children: true, texture: true }); } catch (error) { /* 已卸载 */ }
          return;
        }
        app.stage.addChild(model);
        model.anchor.set(0.5, 0.5);
        const scale = Math.min(
          width / (Number(model.width) > 0 ? model.width : width),
          height / (Number(model.height) > 0 ? model.height : height),
          1,
        );
        model.scale.set(scale);
        model.x = width / 2;
        model.y = height / 2;
        runtime.app = app;
        runtime.model = model;
        if (runtime.loading !== null) {
          runtime.loading.remove();
          runtime.loading = null;
        }
        applyEmotionExpression();
        if (runtime.phase !== "idle") applyPetPhase(runtime.phase, true);
        schedulePetIdle(runtime);
      } catch (error) {
        if (petRuntime !== runtime) return;
        if (runtime.loading !== null) runtime.loading.textContent = "Live2D 加载失败：" + (error && error.message ? error.message : String(error));
        runtime.loading.className = "cyre-pet-error";
        runtime.error = error;
        log("warn", "桌宠模型加载失败（不影响主题与人格）", error);
      }
    }

    /** 轮询一次：关系（情绪）+ 桌宠（阶段）。任一失败都只是这一轮不更新。 */
    async function pollPet(runtime) {
      try {
        const [relationship, pet] = await Promise.all([
          fetch(petUrl(RELATIONSHIP_PATH), { method: "GET" }).then((response) => response.json()).catch(() => null),
          fetch(petUrl(PET_STATE_PATH), { method: "GET" }).then((response) => response.json()).catch(() => null),
        ]);
        if (petRuntime !== runtime) return;
        if (relationship !== null && relationship.ok === true && relationship.value) {
          applyPetEmotion(relationship.value.dominant);
        }
        if (pet !== null && pet.ok === true && pet.value) applyPetPhase(pet.value.phase);
      } catch (error) {
        // 轮询失败不打扰用户，下一轮继续
      }
    }

    function schedulePetPoll(runtime) {
      if (runtime.pollTimer !== null) clearTimeout(runtime.pollTimer);
      runtime.pollTimer = setTimeout(() => {
        runtime.pollTimer = null;
        if (petRuntime !== runtime) return;
        if (document.visibilityState !== "visible") return;
        void pollPet(runtime).finally(() => {
          if (petRuntime === runtime) schedulePetPoll(runtime);
        });
      }, PET_POLL_MS);
      if (runtime.pollTimer && typeof runtime.pollTimer.unref === "function") runtime.pollTimer.unref();
    }

    function onPetVisibility() {
      const runtime = petRuntime;
      if (runtime === null) return;
      if (document.visibilityState === "visible") {
        void pollPet(runtime);
        schedulePetPoll(runtime);
        schedulePetIdle(runtime);
      } else {
        if (runtime.pollTimer !== null) clearTimeout(runtime.pollTimer);
        runtime.pollTimer = null;
        if (runtime.idleTimer !== null) clearTimeout(runtime.idleTimer);
        runtime.idleTimer = null;
      }
    }

    /**
     * 桌宠位置：相对视口右下角（和 CSS 的 right/bottom 一致），
     * 只存 localStorage——这是纯页面偏好，不进人格状态。
     * 参照 dsh-cyrene 的拖动实现：拖动改 right/bottom，松手才落盘。
     */
    const PET_POS_KEY = "cyrene-pet-position";
    function clampPetPos(pos, container) {
      const width = container.offsetWidth || 220;
      const height = container.offsetHeight || 280;
      const maxRight = Math.max(0, (window.innerWidth || width) - width);
      const maxBottom = Math.max(0, (window.innerHeight || height) - height);
      return {
        right: Math.min(Math.max(0, Number(pos.right) || 0), maxRight),
        bottom: Math.min(Math.max(0, Number(pos.bottom) || 0), maxBottom),
      };
    }
    function applyPetPos(container, pos) {
      const next = clampPetPos(pos, container);
      container.style.right = next.right + "px";
      container.style.bottom = next.bottom + "px";
      return next;
    }
    function readPetPos(container) {
      try {
        const raw = window.localStorage?.getItem(PET_POS_KEY);
        if (typeof raw !== "string") return null;
        const parsed = JSON.parse(raw);
        if (parsed === null || typeof parsed !== "object") return null;
        if (typeof parsed.right !== "number" || typeof parsed.bottom !== "number") return null;
        return applyPetPos(container, parsed);
      } catch {
        return null;
      }
    }
    function savePetPos(pos) {
      try {
        window.localStorage?.setItem(PET_POS_KEY, JSON.stringify({
          right: Math.round(pos.right),
          bottom: Math.round(pos.bottom),
        }));
      } catch { /* 隐私模式/存储满：位置只在本次生效 */ }
    }

    /** 桌宠拖动：按住画布移动，4px 以内仍算点击（随机表情）。 */
    function bindPetDrag(runtime) {
      const { container, canvas } = runtime;
      let drag = null;
      const onDown = (event) => {
        if (event.button !== undefined && event.button !== 0) return;
        const rect = container.getBoundingClientRect();
        drag = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          right: (window.innerWidth || 0) - rect.right,
          bottom: (window.innerHeight || 0) - rect.bottom,
          moved: false,
          current: null,
        };
        container.setAttribute("data-dragging", "1");
        try { canvas.setPointerCapture?.(event.pointerId); } catch { /* 捕获失败也不影响鼠标拖动 */ }
      };
      const onMove = (event) => {
        if (drag === null || event.pointerId !== drag.pointerId) return;
        const dx = event.clientX - drag.startX;
        const dy = event.clientY - drag.startY;
        if (!drag.moved) {
          if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
          drag.moved = true;
        }
        drag.current = applyPetPos(container, {
          right: drag.right - dx,
          bottom: drag.bottom - dy,
        });
      };
      const onUp = (event) => {
        if (drag === null || event.pointerId !== drag.pointerId) return;
        const moved = drag.moved;
        const pos = drag.current;
        drag = null;
        container.removeAttribute("data-dragging");
        try { canvas.releasePointerCapture?.(event.pointerId); } catch { /* 已释放 */ }
        if (moved) {
          savePetPos(pos ?? {
            right: Number.parseFloat(container.style.right) || 0,
            bottom: Number.parseFloat(container.style.bottom) || 0,
          });
          // 拖动结束后浏览器还会补一发 click，别让它顺手换表情。
          runtime.dragSuppressUntil = Date.now() + 300;
        }
      };
      canvas.addEventListener("pointerdown", onDown);
      canvas.addEventListener("pointermove", onMove);
      canvas.addEventListener("pointerup", onUp);
      canvas.addEventListener("pointercancel", onUp);
      runtime.unbindDrag = () => {
        canvas.removeEventListener("pointerdown", onDown);
        canvas.removeEventListener("pointermove", onMove);
        canvas.removeEventListener("pointerup", onUp);
        canvas.removeEventListener("pointercancel", onUp);
      };
    }

    function mountPet() {
      if (petRuntime !== null || !document.body) return;
      const container = document.createElement("div");
      container.className = "cyre-pet";
      container.setAttribute("data-role", "cyre-pet");
      const canvas = document.createElement("canvas");
      canvas.className = "cyre-pet-canvas";
      canvas.setAttribute("aria-label", "昔涟桌宠");
      const loading = document.createElement("div");
      loading.className = "cyre-pet-loading";
      loading.textContent = "加载昔涟中…";
      container.append(canvas, loading);
      document.body.appendChild(container);

      const runtime = {
        container,
        canvas,
        loading,
        app: null,
        model: null,
        phase: "idle",
        pollTimer: null,
        idleTimer: null,
        expressionTimer: null,
        error: null,
        onClick: onPetClick,
        onVisibility: onPetVisibility,
        unbindDrag: null,
        onResize: null,
        dragSuppressUntil: 0,
      };
      readPetPos(container);
      bindPetDrag(runtime);
      runtime.onResize = () => {
        if (container.style.right === "" && container.style.bottom === "") return;
        applyPetPos(container, {
          right: Number.parseFloat(container.style.right) || 0,
          bottom: Number.parseFloat(container.style.bottom) || 0,
        });
      };
      window.addEventListener("resize", runtime.onResize);
      petRuntime = runtime;
      canvas.addEventListener("click", runtime.onClick);
      document.addEventListener("visibilitychange", runtime.onVisibility);
      void setupPetModel(runtime);
      if (document.visibilityState === "visible") {
        void pollPet(runtime);
        schedulePetPoll(runtime);
      }
    }

    function destroyPet() {
      const runtime = petRuntime;
      if (runtime === null) return;
      petRuntime = null;
      if (runtime.pollTimer !== null) clearTimeout(runtime.pollTimer);
      if (runtime.idleTimer !== null) clearTimeout(runtime.idleTimer);
      if (runtime.expressionTimer !== null) clearTimeout(runtime.expressionTimer);
      runtime.canvas.removeEventListener("click", runtime.onClick);
      document.removeEventListener("visibilitychange", runtime.onVisibility);
      if (typeof runtime.unbindDrag === "function") runtime.unbindDrag();
      if (typeof runtime.onResize === "function") window.removeEventListener("resize", runtime.onResize);
      if (runtime.app !== null) {
        try { runtime.app.destroy(true, { children: true, texture: true }); } catch (error) { /* 上下文已丢 */ }
      }
      runtime.container.remove();
    }

    /** 开关落地的唯一入口：开就挂、关就卸（幂等，watchers / save 都会调）。 */
    function syncPet() {
      if (state.pet === true) {
        if (petRuntime === null) mountPet();
      } else {
        destroyPet();
      }
    }

    // ---------------------------------------------------------------------
    // 长期记忆：真相在宿主半的 cyrene-memory.json，这里只负责读写与展示。
    // 记忆不进 state（它有自己的 rev），所以单独一份缓存、单独一条 POST。
    // ---------------------------------------------------------------------
    let memoryBook = { error: null, enabled: true, rev: 0, count: 0, limit: 300, items: [] };

    /**
     * 画像与关系（面板第一张卡）。数据来自 GET /cyrene/memory/profile：
     * 宿主半回 { l0, l1, relationship }，老宿主没有 relationship 时也能照常渲染。
     */
    let profileBook = { l0: {}, l1: {}, relationship: {} };

    /** L0 / L1 字段的中文标签与展示顺序（和宿主半的 L0_FIELDS / L1_FIELDS 对齐）。 */
    const L0_ORDER = ["preferredName", "occupation", "longTermInterests", "language", "permanentNote"];
    const L1_ORDER = ["recentGoals", "recentPreferences", "currentProject"];
    const PROFILE_LABELS = {
      preferredName: "称呼",
      occupation: "职业",
      longTermInterests: "长期爱好",
      language: "语言/地区",
      permanentNote: "其他固定信息",
      recentGoals: "近期目标",
      recentPreferences: "近期偏好",
      currentProject: "在忙的事",
    };

    /** 把宿主给的快照吸进本地缓存（字段一律兜底，老宿主少给字段也不崩）。 */
    function applyMemories(value) {
      memoryBook = {
        error: typeof value.error === "string" ? value.error : null,
        enabled: value.enabled !== false,
        rev: Number.isInteger(value.rev) ? value.rev : 0,
        count: Number.isInteger(value.count) ? value.count : (Array.isArray(value.items) ? value.items.length : 0),
        limit: Number.isInteger(value.limit) ? value.limit : 300,
        path: typeof value.path === "string" ? value.path : "",
        items: Array.isArray(value.items) ? value.items : [],
      };
    }

    async function loadMemories() {
      try {
        const url = new URL(MEMORY_PATH, document.baseURI);
        const response = await fetch(url.href, { method: "GET" });
        const payload = await response.json().catch(() => null);
        if (!response.ok || payload === null || payload.ok !== true || !payload.value) {
          throw new Error("HTTP " + response.status);
        }
        applyMemories(payload.value);
      } catch (error) {
        memoryBook = { ...memoryBook, error: "（宿主未响应）", items: [], count: 0 };
        log("warn", "读不到长期记忆（不影响主题与人格）", error);
      }
      notify();
    }

    /**
     * 记忆星图快照：{ nodes, edges, generatedAt }。和记忆列表分开缓存——
     * 星图是派生物，刷新它不需要动记忆本身的 rev。
     */
    let graphBook = { nodes: [], edges: [], generatedAt: "", error: null, loading: false };
    /** 数据版本号：管理器据此判断「要不要重建坐标」，不用比较整份数组。 */
    let graphStamp = 0;

    function applyGraph(value) {
      // 原地更新：管理器可能持有同一个 book 引用，换对象会让它看不到数据。
      graphBook.nodes = Array.isArray(value?.nodes) ? value.nodes : [];
      graphBook.edges = Array.isArray(value?.edges) ? value.edges : [];
      graphBook.generatedAt = typeof value?.generatedAt === "string" ? value.generatedAt : "";
      graphBook.error = null;
      graphBook.loading = false;
      graphStamp += 1;
    }

    /** 读星图；`reload` 为 true 时带 ?reload=1 让宿主强制重读磁盘。 */
    async function loadGraph(reload) {
      graphBook.loading = true;
      notify();
      try {
        const url = new URL(GRAPH_PATH, document.baseURI);
        if (reload === true) url.searchParams.set("reload", "1");
        const response = await fetch(url.href, { method: "GET" });
        const payload = await response.json().catch(() => null);
        if (!response.ok || payload === null || payload.ok !== true || !payload.value) {
          throw new Error("HTTP " + response.status);
        }
        applyGraph(payload.value);
      } catch (error) {
        graphBook.nodes = [];
        graphBook.edges = [];
        graphBook.generatedAt = "";
        graphBook.error = "（宿主未响应）";
        graphBook.loading = false;
        graphStamp += 1;
        log("warn", "读不到记忆星图（不影响记忆与主题）", error);
      }
      notify();
    }

    /**
     * 记忆整理状态（设置页那一行「记忆整理：…」）：
     * 宿主半回 { available, provider, model, lastError }。
     * 读不到不算错——老宿主 / 没装 LLM 服务都按「不可用，已回退规则」显示。
     */
    let memoryLlmBook = { available: false, provider: "", model: "", lastError: null };

    function applyMemoryLlm(value) {
      const source = value !== null && typeof value === "object" ? value : {};
      memoryLlmBook = {
        available: source.available === true,
        provider: typeof source.provider === "string" ? source.provider : "",
        model: typeof source.model === "string" ? source.model : "",
        lastError: typeof source.lastError === "string" && source.lastError !== "" ? source.lastError : null,
      };
    }

    /** 读记忆整理的可用性。失败只影响这一行，不影响记忆本身。 */
    async function loadMemoryLlm() {
      try {
        const url = new URL(MEMORY_LLM_PATH, document.baseURI);
        const response = await fetch(url.href, { method: "GET" });
        const payload = await response.json().catch(() => null);
        if (!response.ok || payload === null || payload.ok !== true || !payload.value) {
          throw new Error("HTTP " + response.status);
        }
        applyMemoryLlm(payload.value);
      } catch (error) {
        applyMemoryLlm({ available: false, lastError: "宿主未响应" });
        log("warn", "读不到记忆整理状态（不影响记忆与规则兜底）", error);
      }
      notify();
    }

    /** 把宿主给的画像快照吸进缓存：l0/l1 只留非空字符串，relationship 兜底成空对象。 */
    function applyProfile(value) {
      const source = value !== null && typeof value === "object" ? value : {};
      const fieldsOf = (raw, order) => {
        const out = {};
        if (raw !== null && typeof raw === "object") {
          for (const field of order) {
            const text = typeof raw[field] === "string" ? raw[field].trim() : "";
            if (text !== "") out[field] = text;
          }
        }
        return out;
      };
      profileBook = {
        l0: fieldsOf(source.l0, L0_ORDER),
        l1: fieldsOf(source.l1, L1_ORDER),
        relationship: source.relationship !== null && typeof source.relationship === "object"
          ? source.relationship
          : {},
      };
    }

    /**
     * 读画像与关系（面板「画像与关系」卡）。失败只影响这张卡：
     * 主题、人格、记忆列表都不受影响。
     */
    async function loadProfile() {
      try {
        const url = new URL(MEMORY_PROFILE_PATH, document.baseURI);
        const response = await fetch(url.href, { method: "GET" });
        const payload = await response.json().catch(() => null);
        if (!response.ok || payload === null || payload.ok !== true || !payload.value) {
          throw new Error("HTTP " + response.status);
        }
        applyProfile(payload.value);
      } catch (error) {
        profileBook = { ...profileBook, relationship: {} };
        log("warn", "读不到画像与关系（不影响主题与人格）", error);
      }
      notify();
    }

    /** 让宿主在文件管理器里定位记忆文件（不回快照，所以单独走一条）。 */
    async function revealMemoryFile() {      const url = new URL(MEMORY_PATH + "/reveal", document.baseURI);
      const response = await fetch(url.href, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      const body = await response.json().catch(() => null);
      if (body === null || body.ok !== true) {
        const code = body && body.error && body.error.code ? body.error.code : "HTTP " + response.status;
        const error = new Error(code);
        error.code = code;
        throw error;
      }
      return body.value ?? null;
    }

    /** 一个动作一条 POST；宿主回整份快照，直接顶掉本地缓存。 */
    async function postMemory(action, payload) {
      const url = new URL(MEMORY_PATH, document.baseURI);
      const response = await fetch(url.href, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(Object.assign({ rev: memoryBook.rev, action }, payload || {})),
      });
      const body = await response.json().catch(() => null);
      if (body !== null && body.ok === true && body.value) {
        applyMemories(body.value);
        notify();
        return body.value;
      }
      const code = body && body.error && body.error.code ? body.error.code : "HTTP " + response.status;
      const error = new Error(body && body.error && body.error.message ? body.error.message : code);
      error.code = code;
      throw error;
    }

    // ---------------------------------------------------------------------
    // 世界书：真相在宿主半的 cyrene-worldbook.json（几十万字，只在需要时取）。
    // 这一侧只拿「条目索引」，正文从不进浏览器内存——省内存也免得列表卡顿。
    // ---------------------------------------------------------------------
    let worldbookBook = {
      error: null,
      count: 0,
      version: "",
      fetchedAt: "",
      path: "",
      source: "",
      characters: [],
      categories: [],
      entries: [],
    };

    /** 吸一份宿主快照，字段一律兜底。 */
    function applyWorldbook(value) {
      worldbookBook = {
        error: typeof value.error === "string" ? value.error : null,
        count: Number.isInteger(value.count) ? value.count : (Array.isArray(value.entries) ? value.entries.length : 0),
        version: typeof value.version === "string" ? value.version : "",
        fetchedAt: typeof value.fetchedAt === "string" ? value.fetchedAt : "",
        path: typeof value.path === "string" ? value.path : "",
        source: typeof value.source === "string" ? value.source : "",
        characters: Array.isArray(value.characters) ? value.characters : [],
        categories: Array.isArray(value.categories) ? value.categories : [],
        entries: Array.isArray(value.entries) ? value.entries : [],
      };
    }

    async function loadWorldbook(reload) {
      try {
        const url = new URL(WORLDBOOK_PATH, document.baseURI);
        if (reload === true) url.searchParams.set("reload", "1");
        const response = await fetch(url.href, { method: "GET" });
        const payload = await response.json().catch(() => null);
        if (!response.ok || payload === null || payload.ok !== true || !payload.value) {
          throw new Error("HTTP " + response.status);
        }
        applyWorldbook(payload.value);
      } catch (error) {
        worldbookBook = { ...worldbookBook, error: "（宿主未响应）", count: 0, entries: [], characters: [] };
        log("warn", "读不到世界书（不影响主题与人格）", error);
      }
      notify();
    }

    /** 一个动作一条 POST：reload / clear / fetch。宿主回整份索引。 */
    async function postWorldbook(action) {
      const url = new URL(WORLDBOOK_PATH, document.baseURI);
      const response = await fetch(url.href, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const body = await response.json().catch(() => null);
      if (body !== null && body.ok === true && body.value) {
        applyWorldbook(body.value);
        notify();
        return body.value;
      }
      const code = body && body.error && body.error.code ? body.error.code : "HTTP " + response.status;
      const error = new Error(body && body.error && body.error.message ? body.error.message : code);
      error.code = code;
      throw error;
    }

    /**
     * 打开世界书文件所在位置（交给系统文件管理器）。
     * 这条回的是 `{ opened, path }` 而不是整份索引，所以不能走 postWorldbook
     * ——否则会把快照当成索引冲掉。
     */
    async function revealWorldbookFile() {
      const url = new URL(WORLDBOOK_PATH + "/reveal", document.baseURI);
      const response = await fetch(url.href, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      const body = await response.json().catch(() => null);
      if (body !== null && body.ok === true && body.value) return body.value;
      const code = body && body.error && body.error.code ? body.error.code : "HTTP " + response.status;
      const message = body && body.error && body.error.message ? body.error.message : "";
      const error = new Error(message || code);
      error.code = code;
      // 宿主的兜底 404 也是 `not-found`（「没有这个路由」），要和「文件还没抓」分清楚。
      if (code === "not-found" && message.includes("没有这个路由")) error.code = "no-route";
      throw error;
    }

    async function save(patch) {
      try {
        absorb(await request("POST", patch));
      } catch (error) {
        failure = error;
        log("error", "保存设定失败", error);
        // 版本对不上：宿主那份更新，拉回来让界面跟上（提示先显示，随后的同步会清掉它）。
        if (error.code === "stale" || error.code === "client-outdated") {
          // 重新载入成功会把 failure 清空（absorb 的通用逻辑），提示就一闪而过。
          // 冲突是用户需要知道的事，载入完再把这条错误放回状态位，等下一次操作再清。
          const keep = error;
          void load(true).then(() => {
            failure = keep;
            notify();
          });
        }
      }
      applySkin();
      notify();
      return failure === null;
    }

    // ---------------------------------------------------------------------
    // 编辑器（纯 DOM，浮动面板与设置页共用同一个）
    // ---------------------------------------------------------------------
    function createEditor() {
      const root = document.createElement("div");
      root.className = "cyre-editor";
      root.innerHTML = [
        '<div class="cyre-settings">',
        '<div class="cyre-nav">',
        '<div class="cyre-tabs" role="tablist" data-role="tabs" aria-label="昔涟设置分区">',
        '<button type="button" class="cyre-tab" data-cyre-tab="appearance" role="tab">外观</button>',
        '<button type="button" class="cyre-tab" data-cyre-tab="persona" role="tab">人格</button>',
        '<button type="button" class="cyre-tab" data-cyre-tab="memory" role="tab">记忆</button>',
        '<button type="button" class="cyre-tab" data-cyre-tab="worldbook" role="tab">世界书</button>',
        '<button type="button" class="cyre-tab" data-cyre-tab="characters" role="tab">角色</button>',
        '<button type="button" class="cyre-tab" data-cyre-tab="tools" role="tab">工具</button>',
        '<button type="button" class="cyre-tab" data-cyre-tab="voice" role="tab">语音</button>',
        '<button type="button" class="cyre-tab" data-cyre-tab="music" role="tab">音乐</button>',
        '<button type="button" class="cyre-tab" data-cyre-tab="browser" role="tab">浏览器</button>',
        '<button type="button" class="cyre-tab" data-cyre-tab="channels" role="tab">频道</button>',
        '<button type="button" class="cyre-tab" data-cyre-tab="stats" role="tab">统计</button>',
        "</div>",
        "</div>",
        '<div class="cyre-panels" data-role="panels"></div>',
        "</div>",
        '<div class="cyre-row">',
        '<label class="cyre-switch"><input type="checkbox" data-role="enabled"><span>启用昔涟人格</span></label>',
        '<label class="cyre-switch"><input type="checkbox" data-role="theme"><span>粉白毛玻璃主题</span></label>',
        '<label class="cyre-switch"><input type="checkbox" data-role="stickers"><span>允许发表情包</span></label>',
        '<label class="cyre-switch"><input type="checkbox" data-role="pet"><span>桌宠</span></label>',
        '<label class="cyre-switch"><input type="checkbox" data-role="glassHeavy"><span>液态玻璃 · 强烈折射（开销大）</span></label>',
        '<label class="cyre-switch"><input type="checkbox" data-role="reduceMotion"><span>减少动效（关装饰动画）</span></label>',
        '<label class="cyre-switch"><span>玻璃不透明度</span><input type="range" class="cyre-range" min="0.25" max="0.95" step="0.05" data-role="glassAlpha"><span data-role="glassAlphaVal">55%</span></label>',
        '<span class="cyre-status" data-role="status"></span>',
        "</div>",
        '<p class="cyre-hint" data-role="pet-line">当前情绪：<span data-role="pet-emotion">平静</span>（只读，来自关系与情绪）</p>',
        '<textarea class="cyre-text" data-role="persona" spellcheck="false" placeholder="在这里写下你希望昔涟遵循的人格设定……"></textarea>',
        '<div class="cyre-row">',
        '<button type="button" class="cyre-btn cyre-primary" data-role="save">保存设定</button>',
        '<button type="button" class="cyre-btn" data-role="reload">重新载入</button>',
        '<button type="button" class="cyre-btn" data-role="reset">恢复默认</button>',
        "</div>",
        '<p class="cyre-hint">保存后，之后每一次新对话都会以这段设定作为昔涟的人格。</p>',
        '<div class="cyre-entry">',
        '<span class="cyre-entry-info">✦ 表情包管理<span data-role="sticker-summary"></span></span>',
        '<button type="button" class="cyre-btn" data-role="open-stickers">打开管理器</button>',
        "</div>",
        '<div class="cyre-entry">',
        '<span class="cyre-entry-info">✦ 黄金裔</span>',
        '<button type="button" class="cyre-btn" data-role="open-characters">看看角色</button>',
        "</div>",
        '<div class="cyre-card" data-tab="characters" data-role="delegate-card">',
        '<div class="cyre-card-head"><span class="cyre-mark">✦</span><span>可委托的黄金裔</span></div>',
        '<p class="cyre-hint">勾选允许昔涟委托的子代理；全不选＝全部开放。只影响人格提示词里的角色清单，不限制 DSH 通用 subagent。</p>',
        '<div class="cyre-delegate-grid" data-role="delegate-grid">读取中…</div>',
        '<div class="cyre-row">',
        '<button type="button" class="cyre-btn" data-role="delegate-all">全选</button>',
        '<button type="button" class="cyre-btn" data-role="delegate-none">全部开放（清空白名单）</button>',
        '<span class="cyre-manager-status" data-role="delegate-note"></span>',
        "</div>",
        "</div>",
        '<div class="cyre-entry">',
        '<span class="cyre-entry-info">✦ 背景图管理<span data-role="bg-note"></span></span>',
        '<button type="button" class="cyre-btn" data-role="open-backgrounds">打开管理器</button>',
        "</div>",
        '<p class="cyre-hint">背景图在管理器里上传、切换「背景图 / 简约（无图）」（也可以直接丢进插件的 Background/ 文件夹）。</p>',
        '<div class="cyre-entry">',
        '<span class="cyre-entry-info">✦ 长期记忆<span data-role="memory-note"></span></span>',
        '<button type="button" class="cyre-btn" data-role="open-memory">打开管理器</button>',
        "</div>",
        '<p class="cyre-hint">记忆是昔涟自己攒下来的事实与约定：模型会用 cyrene_memory_add / search 读写，你也可以在这里手动加、删、清空。</p>',
        '<p class="cyre-hint" data-role="memory-llm-note">记忆整理：读取中…</p>',
        '<div class="cyre-field">',
        '<span class="cyre-field-label">整理用的模型</span>',
        '<span class="cyre-field-control">',
        '<div class="cyre-dd" data-role="memory-dd">',
        '<button type="button" class="cyre-dd-btn" data-role="memory-dd-btn" aria-haspopup="listbox" aria-expanded="false">',
        '<span class="cyre-dd-label" data-role="memory-dd-label">自动（宿主选一个）</span>',
        '<span class="cyre-dd-caret" aria-hidden="true"></span>',
        "</button>",
        '<div class="cyre-dd-menu" data-role="memory-dd-menu" role="listbox" hidden></div>',
        "</div>",
        "</span>",
        "</div>",
        '<div class="cyre-field">',
        '<span class="cyre-field-label">手动整理</span>',
        '<span class="cyre-field-control cyre-field-control--start">',
        '<button type="button" class="cyre-btn cyre-primary" data-role="memory-organize">立即整理</button>',
        '<span class="cyre-manager-status" data-role="memory-organize-note"></span>',
        "</span>",
        "</div>",
        '<div class="cyre-entry">',
        '<span class="cyre-entry-info">✦ 记忆星图<span>把长期记忆画成一张星图</span></span>',
        '<button type="button" class="cyre-btn" data-role="open-graph">打开星图</button>',
        "</div>",
        '<div class="cyre-entry">',
        '<span class="cyre-entry-info">✦ 世界书<span data-role="worldbook-note"></span></span>',
        '<button type="button" class="cyre-btn" data-role="open-worldbook">打开管理器</button>',
        "</div>",
        '<p class="cyre-hint">世界书是翁法罗斯的设定库（从官方 wiki 整理）：常驻只占一行索引，模型要用 cyrene_worldbook_search 才会取正文。</p>',
        '<div class="cyre-card" data-role="usage-card">',
        '<div class="cyre-card-head"><span class="cyre-mark">✦</span><span>Token 用量</span></div>',
        '<div class="cyre-row" data-role="usage-head">',
        '<span class="cyre-ring" data-role="usage-ring" aria-hidden="true"></span>',
        '<span class="cyre-ring-label" data-role="usage-hit">—</span>',
        "</div>",
        '<div class="cyre-kv" data-role="usage-kv">读取中…</div>',
        '<div class="cyre-row">',
        '<button type="button" class="cyre-btn" data-role="usage-refresh">刷新</button>',
        '<button type="button" class="cyre-btn cyre-primary" data-role="usage-open">打开用量窗口</button>',
        '<span class="cyre-manager-status" data-role="usage-note"></span>',
        "</div>",
        "</div>",
        '<div class="cyre-card" data-role="profile-card">',
        '<div class="cyre-card-head"><span class="cyre-mark">✦</span><span>画像与关系</span></div>',
        '<div class="cyre-kv" data-role="profile-kv"></div>',
        '<div class="cyre-kv" data-role="relation-kv"></div>',
        '<div class="cyre-emobars" data-role="emotion-bars"></div>',
        "</div>",
        '<div class="cyre-card" data-role="memory-card">',
        '<div class="cyre-card-head"><span class="cyre-mark">✦</span><span>记忆管理增强</span></div>',
        '<div class="cyre-row">',
        '<select class="cyre-select" data-role="memx-filter" aria-label="按状态筛选记忆">',
        '<option value="all">全部状态</option>',
        '<option value="active">active</option>',
        '<option value="aging">aging</option>',
        '<option value="archived">archived</option>',
        "</select>",
        '<span class="cyre-manager-status" data-role="memx-note"></span>',
        "</div>",
        '<div class="cyre-memx-list" data-role="memx-list"></div>',
        "</div>",
        // ── 语音：TTS 设置 + ASR 状态 ──
        '<div class="cyre-card" data-tab="voice" data-role="tts-card">',
        '<div class="cyre-card-head"><span class="cyre-mark">✦</span><span>朗读（TTS）</span></div>',
        '<p class="cyre-hint">与 Cyrene-Agent 同一套引擎：合成在宿主进程完成，密钥只留在本机，不经浏览器语音。</p>',
        '<div class="cyre-field"><span class="cyre-field-label">引擎</span><span class="cyre-field-control"><select class="cyre-input" data-role="tts-engine">',
        '<option value="off">关闭</option>',
        '<option value="mossland">Mossland</option>',
        '<option value="minimax">MiniMax</option>',
        '<option value="mimo">MiMo</option>',
        '<option value="gptsovits">GPT-SoVITS（本地）</option>',
        '<option value="custom-cloud">自定义云端</option>',
        "</select></span></div>",
        '<div class="cyre-row"><label class="cyre-switch"><input type="checkbox" data-role="tts-enabled"><span>在回复旁显示朗读按钮</span></label></div>',
        '<div class="cyre-field"><span class="cyre-field-label">语速</span><span class="cyre-field-control"><input type="range" min="0.5" max="2" step="0.1" data-role="tts-speed"></span></div>',
        '<div class="cyre-field"><span class="cyre-field-label">格式</span><span class="cyre-field-control"><select class="cyre-input" data-role="tts-format"><option value="mp3">MP3</option><option value="wav">WAV</option></select></span></div>',
        // Mossland
        '<div data-tts-engine="mossland" hidden>',
        '<div class="cyre-field"><span class="cyre-field-label">API Key</span><span class="cyre-field-control"><input class="cyre-input" type="password" autocomplete="off" data-role="tts-mossland-key" placeholder="Bearer token"></span></div>',
        '<div class="cyre-field"><span class="cyre-field-label">voice_id</span><span class="cyre-field-control"><input class="cyre-input" data-role="tts-mossland-voice" placeholder="克隆得到的 voice_id"></span></div>',
        '<div class="cyre-field"><span class="cyre-field-label">模型</span><span class="cyre-field-control"><input class="cyre-input" data-role="tts-mossland-model" placeholder="moss-tts-1.5-flash"></span></div>',
        "</div>",
        // MiniMax
        '<div data-tts-engine="minimax" hidden>',
        '<div class="cyre-field"><span class="cyre-field-label">API Key</span><span class="cyre-field-control"><input class="cyre-input" type="password" autocomplete="off" data-role="tts-minimax-key" placeholder="Bearer token"></span></div>',
        '<div class="cyre-field"><span class="cyre-field-label">模型</span><span class="cyre-field-control"><input class="cyre-input" data-role="tts-minimax-model" placeholder="speech-02-hd"></span></div>',
        '<div class="cyre-field"><span class="cyre-field-label">音色</span><span class="cyre-field-control"><input class="cyre-input" data-role="tts-minimax-voice" placeholder="female-shaonv"></span></div>',
        "</div>",
        // MiMo
        '<div data-tts-engine="mimo" hidden>',
        '<div class="cyre-field"><span class="cyre-field-label">API Key</span><span class="cyre-field-control"><input class="cyre-input" type="password" autocomplete="off" data-role="tts-mimo-key" placeholder="小米 MiMo API Key"></span></div>',
        '<div class="cyre-field"><span class="cyre-field-label">克隆音频</span><span class="cyre-field-control"><input class="cyre-input" data-role="tts-mimo-audio" placeholder="本机音频绝对路径"></span></div>',
        '<div class="cyre-field"><span class="cyre-field-label">风格提示</span><span class="cyre-field-control"><input class="cyre-input" data-role="tts-mimo-style" placeholder="可选，例如：温柔、轻快"></span></div>',
        "</div>",
        // GPT-SoVITS
        '<div data-tts-engine="gptsovits" hidden>',
        '<div class="cyre-field"><span class="cyre-field-label">服务地址</span><span class="cyre-field-control"><input class="cyre-input" data-role="tts-gptsovits-url" placeholder="http://127.0.0.1:9880"></span></div>',
        '<div class="cyre-field"><span class="cyre-field-label">参考音频</span><span class="cyre-field-control"><input class="cyre-input" data-role="tts-gptsovits-audio" placeholder="本机参考音频绝对路径"></span></div>',
        '<div class="cyre-field"><span class="cyre-field-label">参考文本</span><span class="cyre-field-control"><input class="cyre-input" data-role="tts-gptsovits-text" placeholder="参考音频对应的文字"></span></div>',
        "</div>",
        // 自定义云端
        '<div data-tts-engine="custom-cloud" hidden>',
        '<div class="cyre-field"><span class="cyre-field-label">接口地址</span><span class="cyre-field-control"><input class="cyre-input" data-role="tts-custom-url" placeholder="https://example.com/tts"></span></div>',
        '<div class="cyre-field"><span class="cyre-field-label">API Key</span><span class="cyre-field-control"><input class="cyre-input" type="password" autocomplete="off" data-role="tts-custom-key" placeholder="可选"></span></div>',
        '<div class="cyre-field"><span class="cyre-field-label">音色</span><span class="cyre-field-control"><input class="cyre-input" data-role="tts-custom-voice" placeholder="可选 voiceId"></span></div>',
        "</div>",
        '<div class="cyre-row"><button type="button" class="cyre-btn" data-role="tts-test">试听</button><span class="cyre-manager-status" data-role="tts-note"></span></div>',
        "</div>",
        '<div class="cyre-card" data-tab="voice" data-role="asr-card">',
        '<div class="cyre-card-head"><span class="cyre-mark">✦</span><span>语音输入（ASR）</span></div>',
        '<div class="cyre-kv" data-role="asr-status">读取中…</div>',
        '<p class="cyre-hint" data-role="asr-hint"></p>',
        "</div>",
        // ── 工具：邮件草稿（v1 不连邮箱，零凭据）──
        '<div class="cyre-card" data-tab="tools" data-role="mail-card">',
        '<div class="cyre-card-head"><span class="cyre-mark">✦</span><span>邮件草稿</span></div>',
        '<p class="cyre-hint">不连接邮箱：写好正文后用系统邮件客户端打开，或者直接复制走。</p>',
        '<div class="cyre-field">',
        '<span class="cyre-field-label">收件人</span>',
        '<span class="cyre-field-control"><input class="cyre-input" data-role="mail-to" placeholder="someone@example.com"></span>',
        "</div>",
        '<div class="cyre-field">',
        '<span class="cyre-field-label">主题</span>',
        '<span class="cyre-field-control"><input class="cyre-input" data-role="mail-subject" placeholder="主题"></span>',
        "</div>",
        '<textarea class="cyre-text cyre-text--mail" data-role="mail-body" spellcheck="false" placeholder="正文……"></textarea>',
        '<div class="cyre-row">',
        '<button type="button" class="cyre-btn cyre-primary" data-role="mail-open">用邮件客户端打开</button>',
        '<button type="button" class="cyre-btn" data-role="mail-copy">复制正文</button>',
        '<span class="cyre-manager-status" data-role="mail-note"></span>',
        "</div>",
        "</div>",
        // ── 音乐：预留 provider ──
        '<div class="cyre-card" data-tab="music" data-role="music-card">',
        '<div class="cyre-card-head"><span class="cyre-mark">✦</span><span>音乐</span></div>',
        '<div class="cyre-kv" data-role="music-status">状态：未接入（预留）</div>',
        '<p class="cyre-hint">预留 provider 接口：接入后会在这里显示登录、歌单与播放状态。现在的点歌请求会交给浏览器自己处理。</p>',
        '<div class="cyre-row"><button type="button" class="cyre-btn" data-role="music-config" disabled>配置（未接入）</button></div>',
        "</div>",
        // ── 浏览器：DSH 自带能力说明 ──
        '<div class="cyre-card" data-tab="browser" data-role="browser-card">',
        '<div class="cyre-card-head"><span class="cyre-mark">✦</span><span>浏览器</span></div>',
        '<div class="cyre-kv" data-role="browser-status">由 DSH 提供：侧边栏浏览器 + browser-use（chrome-devtools / playwright / stagehand）</div>',
        '<p class="cyre-hint">这里只做入口说明。页面视口、Cookie 与截图这类操作归 DSH 自己的浏览器面板管，插件不再重复实现。</p>',
        "</div>",
        // ── 频道：预留注册表 ──
        '<div class="cyre-card" data-tab="channels" data-role="channels-card">',
        '<div class="cyre-card-head"><span class="cyre-mark">✦</span><span>频道</span></div>',
        '<div class="cyre-kv" data-role="channels-status">状态：未配置（预留）</div>',
        '<p class="cyre-hint">预留渠道注册表：接入 IM / webhook 后会在这里显示连接状态、日志与上下文绑定。</p>',
        "</div>",
      ].join("");

      // ── 设置分页：把块按主题收进各自的 panel（对齐上游的分区结构）──
      const TAB_DEFS = [
        ['appearance', '外观'],
        ['persona', '人格'],
        ['memory', '记忆'],
        ['worldbook', '世界书'],
        ['characters', '角色'],
        ['tools', '工具'],
        ['voice', '语音'],
        ['music', '音乐'],
        ['browser', '浏览器'],
        ['channels', '频道'],
        ['stats', '统计'],
      ]
      const panels = new Map()
      for (const [id] of TAB_DEFS) {
        const panel = document.createElement("div")
        panel.className = "cyre-tabpanel"
        panel.dataset.panel = id
        panel.hidden = id !== "appearance"
        panels.set(id, panel)
      }
      const tabFor = (el) => {
        // 新分区用 data-tab 显式声明，不再靠文案猜（老块保持原规则）。
        if (el.dataset && el.dataset.tab) return el.dataset.tab
        const text = el.textContent || ""
        if (text.includes("Token 用量") || text.includes("画像与关系")) return "stats"
        if (text.includes("世界书")) return "worldbook"
        if (text.includes("长期记忆") || text.includes("记忆整理") || text.includes("整理用的模型")
          || text.includes("手动整理") || text.includes("记忆星图") || text.includes("记忆是昔涟")) return "memory"
        if (text.includes("黄金裔") || text.includes("表情包管理")) return "characters"
        if (text.includes("保存设定") || text.includes("保存后") || el.tagName === "TEXTAREA") return "persona"
        return "appearance"
      }
      const tabBar = root.querySelector('[data-role="tabs"]') || root.querySelector(".cyre-tabs")
      const tabHost = tabBar || root
      const settingsWrap = root.querySelector(".cyre-settings")
      // 找不到两栏容器时退回 root：宁可布局退化，也不能让面板整体空白。
      const panelsHost = root.querySelector('[data-role="panels"]') || root
      // 布局节点本身不能当内容块搬走：测试桩的 HTML 是平铺的，
      // 把 cyre-panels 搬进 panel 会形成父子环（descendants 无限递归）。
      const attrOf = (el, name) => (el.getAttribute ? el.getAttribute(name) : (el.attrs?.[name] ?? null))
      const isLayout = (el) => el === settingsWrap || el === tabBar || el === panelsHost
        || attrOf(el, "data-role") === "tabs" || attrOf(el, "data-role") === "panels"
        || /\bcyre-(nav|settings|tabs|panels)\b/.test(String(attrOf(el, "class") ?? ""))
      const blocks = [...root.children].filter((el) => !isLayout(el))
      for (const block of blocks) panels.get(tabFor(block)).append(block)
      // 先把面板挂进文档，后面的 pick() 才能在真实 DOM 里查到里面的 textarea。
      for (const [id] of TAB_DEFS) panelsHost.append(panels.get(id))

      const activate = (id) => {
        for (const [tid, panel] of panels) panel.hidden = tid !== id
        for (const btn of root.querySelectorAll("[data-cyre-tab]")) {
          btn.dataset.active = btn.dataset.cyreTab === id ? "true" : "false"
        }
      }
      for (const btn of root.querySelectorAll("[data-cyre-tab]")) {
        btn.addEventListener("click", () => activate(btn.dataset.cyreTab))
      }
      activate("appearance")

      const pick = (role) => root.querySelector('[data-role="' + role + '"]');
      const textarea = pick("persona");

      // ── 设置搜索（Ctrl+K）：分区 + 卡片标题 + 字段标签 ──
      const searchBtn = document.createElement("button");
      searchBtn.type = "button";
      searchBtn.className = "cyre-search-btn";
      searchBtn.textContent = "搜索设置（Ctrl+K）";
      const searchWrap = document.createElement("div");
      searchWrap.className = "cyre-search";
      searchWrap.hidden = true;
      searchWrap.innerHTML =
        '<input class="cyre-input" data-role="search-input" placeholder="搜索分区或设置项…">' +
        '<div class="cyre-search-list" data-role="search-list"></div>';
      tabHost.appendChild(searchBtn);
      // 搜索区放右侧面板顶部；测试桩没有 insertBefore，退回 append。
      if (typeof panelsHost.insertBefore === "function") {
        panelsHost.insertBefore(searchWrap, panelsHost.firstChild ?? null);
      } else {
        panelsHost.appendChild(searchWrap);
      }
      const searchInput = searchWrap.querySelector('[data-role="search-input"]');
      const searchList = searchWrap.querySelector('[data-role="search-list"]');
      const searchIndex = [];
      for (const [id, label] of TAB_DEFS) {
        searchIndex.push({ tab: id, label, el: null });
        for (const node of panels.get(id).querySelectorAll(".cyre-card-head, .cyre-entry-info, .cyre-field-label")) {
          const text = (node.textContent || "").trim();
          if (text !== "") searchIndex.push({ tab: id, label: text, el: node });
        }
      }
      const openSearch = (open) => {
        searchWrap.hidden = !open;
        searchBtn.dataset.active = open ? "true" : "false";
        if (open) {
          searchInput.value = "";
          renderSearch("");
          searchInput.focus();
        }
      };
      function renderSearch(query) {
        const q = query.trim().toLowerCase();
        const rows = q === ""
          ? searchIndex.slice(0, 12)
          : searchIndex.filter((item) => item.label.toLowerCase().includes(q)).slice(0, 12);
        searchList.innerHTML = "";
        for (const item of rows) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "cyre-search-row";
          btn.innerHTML =
            '<span class="cyre-search-row-label"></span>' +
            '<span class="cyre-search-row-tab"></span>';
          btn.querySelector(".cyre-search-row-label").textContent = item.label;
          btn.querySelector(".cyre-search-row-tab").textContent =
            (TAB_DEFS.find(([id]) => id === item.tab) || ["", ""])[1];
          btn.addEventListener("click", () => {
            activate(item.tab);
            openSearch(false);
            if (item.el) {
              item.el.scrollIntoView({ block: "center", behavior: "smooth" });
              item.el.classList.remove("cyre-flash");
              void item.el.offsetWidth;
              item.el.classList.add("cyre-flash");
              setTimeout(() => item.el.classList.remove("cyre-flash"), 900);
            }
          });
          searchList.append(btn);
        }
        if (rows.length === 0) {
          const empty = document.createElement("p");
          empty.className = "cyre-hint";
          empty.textContent = "没找到匹配的设置项。";
          searchList.append(empty);
        }
      }
      searchBtn.addEventListener("click", () => openSearch(searchWrap.hidden));
      searchInput.addEventListener("input", () => renderSearch(searchInput.value));
      searchInput.addEventListener("keydown", (event) => {
        if (event.key === "Escape") openSearch(false);
        if (event.key === "Enter") {
          const first = searchList.querySelector(".cyre-search-row");
          if (first) first.click();
        }
      });
      const onSearchHotkey = (event) => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k" && root.isConnected) {
          event.preventDefault();
          openSearch(searchWrap.hidden);
        }
      };
      document.addEventListener("keydown", onSearchHotkey);

      // ── 邮件草稿（v1：不连邮箱，零凭据）──
      const mailTo = pick("mail-to");
      const mailSubject = pick("mail-subject");
      const mailBody = pick("mail-body");
      const mailNote = pick("mail-note");
      const setMailNote = (text) => {
        mailNote.textContent = text;
      };
      pick("mail-open").addEventListener("click", () => {
        const to = (mailTo.value || "").trim();
        const subject = (mailSubject.value || "").trim();
        const body = mailBody.value || "";
        const query = [];
        if (subject !== "") query.push("subject=" + encodeURIComponent(subject));
        if (body !== "") query.push("body=" + encodeURIComponent(body));
        const href = "mailto:" + encodeURIComponent(to) + (query.length === 0 ? "" : "?" + query.join("&"));
        const link = document.createElement("a");
        link.href = href;
        link.click();
        setMailNote("已唤起邮件客户端；没反应说明系统没有默认邮件应用。");
      });
      pick("mail-copy").addEventListener("click", async () => {
        const text = mailBody.value || "";
        if (text === "") {
          setMailNote("正文是空的。");
          return;
        }
        try {
          await navigator.clipboard.writeText(text);
          setMailNote("正文已复制。");
        } catch (error) {
          const box = document.createElement("textarea");
          box.value = text;
          document.body.append(box);
          box.select();
          document.execCommand("copy");
          box.remove();
          setMailNote("正文已复制（降级方式）。");
        }
      });
      // ── 朗读（TTS）：与 Cyrene-Agent 同一套引擎，合成走宿主 /cyrene/tts ──
      const ttsEnabled = pick("tts-enabled");
      const ttsEngine = pick("tts-engine");
      const ttsSpeed = pick("tts-speed");
      const ttsFormat = pick("tts-format");
      const ttsNote = pick("tts-note");
      const ttsTest = pick("tts-test");
      const TTS_ENGINE_FIELDS = [
        ["tts-mossland-key", "mossland", "apiKey"],
        ["tts-mossland-voice", "mossland", "voiceId"],
        ["tts-mossland-model", "mossland", "model"],
        ["tts-minimax-key", "minimax", "apiKey"],
        ["tts-minimax-model", "minimax", "model"],
        ["tts-minimax-voice", "minimax", "voiceId"],
        ["tts-mimo-key", "mimo", "apiKey"],
        ["tts-mimo-audio", "mimo", "voiceAudioPath"],
        ["tts-mimo-style", "mimo", "stylePrompt"],
        ["tts-gptsovits-url", "gptsovits", "baseUrl"],
        ["tts-gptsovits-audio", "gptsovits", "refAudioPath"],
        ["tts-gptsovits-text", "gptsovits", "promptText"],
        ["tts-custom-url", "customCloud", "endpointUrl"],
        ["tts-custom-key", "customCloud", "apiKey"],
        ["tts-custom-voice", "customCloud", "voiceId"],
      ];
      const TTS_GROUPS = ["mossland", "minimax", "mimo", "gptsovits", "customCloud"];
      let ttsConfig = { engine: "off", enabled: false, speed: 1, format: "mp3" };
      for (const group of TTS_GROUPS) ttsConfig[group] = {};
      const paintTts = (value) => {
        if (value !== null && typeof value === "object") {
          const next = { ...ttsConfig, ...value };
          for (const group of TTS_GROUPS) {
            next[group] = { ...(ttsConfig[group] ?? {}), ...(value[group] ?? {}) };
          }
          ttsConfig = next;
        }
        ttsEngine.value = ttsConfig.engine || "off";
        ttsEnabled.checked = ttsConfig.enabled === true;
        ttsSpeed.value = String(ttsConfig.speed ?? 1);
        ttsFormat.value = ttsConfig.format === "wav" ? "wav" : "mp3";
        for (const [role, group, field] of TTS_ENGINE_FIELDS) {
          const element = pick(role);
          if (element !== null) element.value = ttsConfig[group]?.[field] ?? "";
        }
        for (const panel of root.querySelectorAll("[data-tts-engine]")) {
          panel.hidden = panel.getAttribute("data-tts-engine") !== ttsConfig.engine;
        }
      };
      const readTtsForm = () => {
        const next = {
          engine: ttsEngine.value || "off",
          enabled: ttsEnabled.checked === true,
          speed: Number(ttsSpeed.value) || 1,
          format: ttsFormat.value === "wav" ? "wav" : "mp3",
        };
        for (const group of TTS_GROUPS) next[group] = {};
        for (const [role, group, field] of TTS_ENGINE_FIELDS) {
          const element = pick(role);
          if (element !== null) next[group][field] = element.value.trim();
        }
        return next;
      };
      const saveTts = () => {
        ttsConfig = readTtsForm();
        paintTts(ttsConfig);
        void save({ tts: ttsConfig }).then((ok) => {
          ttsNote.textContent = ok ? "已保存。" : "保存失败。";
        });
      };
      for (const element of root.querySelectorAll('[data-role^="tts-"]')) {
        if (element === ttsTest || element === ttsNote) continue;
        element.addEventListener("change", saveTts);
      }
      let ttsAudio = null;
      let ttsAudioUrl = null;
      const stopTtsAudio = () => {
        if (ttsAudio !== null) {
          try { ttsAudio.pause(); } catch { /* 已停止 */ }
          ttsAudio = null;
        }
        if (ttsAudioUrl !== null) {
          try { URL.revokeObjectURL(ttsAudioUrl); } catch { /* 忽略 */ }
          ttsAudioUrl = null;
        }
      };
      ttsTest.addEventListener("click", async () => {
        ttsConfig = readTtsForm();
        paintTts(ttsConfig);
        if (ttsConfig.engine === "off") {
          ttsNote.textContent = "先选一个引擎。";
          return;
        }
        ttsNote.textContent = "正在合成…";
        const ok = await save({ tts: ttsConfig });
        if (!ok) {
          ttsNote.textContent = "保存失败，先检查宿主。";
          return;
        }
        ttsTest.disabled = true;
        try {
          const response = await fetch(new URL("cyrene/tts", document.baseURI), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text: "让你久等了，我在。" }),
          });
          if (!response.ok) {
            const body = await response.json().catch(() => null);
            throw new Error(body?.error?.message || ("HTTP " + response.status));
          }
          const blob = await response.blob();
          stopTtsAudio();
          ttsAudioUrl = URL.createObjectURL(blob);
          ttsAudio = new Audio(ttsAudioUrl);
          ttsAudio.onended = () => {
            ttsNote.textContent = "试听完成。";
            stopTtsAudio();
          };
          await ttsAudio.play();
          ttsNote.textContent = "正在试听…";
        } catch (error) {
          ttsNote.textContent = error?.message ?? "合成失败";
        } finally {
          ttsTest.disabled = false;
        }
      });
      paintTts();
      // ASR 归 DSH 官方 voice-input，这里只显示是否可用。
      if (typeof fetch === "function") {
        void fetch("/cyrene/speech")
          .then((response) => response.json())
          .then((body) => {
            const value = body !== null && body.ok === true ? body.value : null;
            pick("asr-status").textContent = value !== null && value?.available === true
              ? "可用：" + (value.provider || "官方语音输入")
              : "未启用";
            pick("asr-hint").textContent = value?.hint ?? "读取状态失败。";
          })
          .catch(() => {
            pick("asr-status").textContent = "未启用";
            pick("asr-hint").textContent = "读取状态失败；不影响其它设置。";
          });
      }
      // ── 子代理白名单：勾选允许委托的黄金裔（空＝全部开放）──
      const delegateGrid = pick("delegate-grid");
      const delegateNote = pick("delegate-note");
      let delegateRoster = [];
      let delegateAllowed = [];
      const paintDelegateNote = () => {
        if (delegateNote === null) return;
        delegateNote.textContent = delegateAllowed.length === 0
          ? "当前：全部开放"
          : "当前：允许 " + delegateAllowed.length + " 位";
      };
      const paintDelegation = (value) => {
        const allowed = value !== null && typeof value === "object" && Array.isArray(value.allowed) ? value.allowed : [];
        delegateAllowed = allowed.filter((slug) => typeof slug === "string");
        if (delegateGrid !== null && delegateRoster.length > 0) {
          for (const box of delegateGrid.querySelectorAll("[data-delegate-slug]")) {
            box.checked = delegateAllowed.includes(box.getAttribute("data-delegate-slug"));
          }
        }
        paintDelegateNote();
      };
      const saveDelegation = (next) => {
        delegateAllowed = [...next];
        paintDelegation({ allowed: delegateAllowed });
        void save({ delegation: { allowed: delegateAllowed } }).then((ok) => {
          if (delegateNote === null) return;
          delegateNote.textContent = ok
            ? (delegateAllowed.length === 0 ? "已保存：全部开放。" : "已保存：" + delegateAllowed.length + " 位。")
            : "保存失败。";
        });
      };
      const renderDelegationRoster = (characters) => {
        if (delegateGrid === null) return;
        delegateRoster = characters;
        delegateGrid.innerHTML = "";
        for (const item of characters) {
          if (!item || typeof item.slug !== "string" || item.slug === "") continue;
          const label = document.createElement("label");
          label.className = "cyre-delegate-item";
          const box = document.createElement("input");
          box.type = "checkbox";
          box.setAttribute("data-delegate-slug", item.slug);
          box.checked = delegateAllowed.includes(item.slug);
          box.addEventListener("change", () => {
            const next = delegateAllowed.filter((slug) => slug !== item.slug);
            if (box.checked) next.push(item.slug);
            saveDelegation(next);
          });
          const text = document.createElement("span");
          text.textContent = item.name || item.slug;
          label.append(box, text);
          delegateGrid.appendChild(label);
        }
        if (characters.length === 0) delegateGrid.textContent = "宿主没有返回角色清单。";
        paintDelegateNote();
      };
      if (typeof fetch === "function") {
        void fetch("/cyrene/characters", { cache: "no-store" })
          .then((response) => response.json())
          .then((body) => {
            const list = body !== null && body.ok === true && body.value && Array.isArray(body.value.characters)
              ? body.value.characters
              : [];
            renderDelegationRoster(list);
          })
          .catch(() => {
            if (delegateGrid !== null) delegateGrid.textContent = "读取角色清单失败。";
          });
      }
      const delegateAllBtn = pick("delegate-all");
      if (delegateAllBtn !== null) {
        delegateAllBtn.addEventListener("click", () => saveDelegation(delegateRoster.map((item) => item.slug)));
      }
      const delegateNoneBtn = pick("delegate-none");
      if (delegateNoneBtn !== null) {
        delegateNoneBtn.addEventListener("click", () => saveDelegation([]));
      }
      const enabledBox = pick("enabled");
      const themeBox = pick("theme");
      const stickersBox = pick("stickers");
      const petBox = pick("pet");
      const glassHeavyBox = pick("glassHeavy");
      const reduceMotionBox = pick("reduceMotion");
      let sliding = false;
      const glassAlphaRange = pick("glassAlpha");
      const glassAlphaVal = pick("glassAlphaVal");
      const petEmotionLine = pick("pet-emotion");
      // ── Token 用量 ────────────────────────────────────────────────
      // 数据来自宿主自己的 /api/session/list（每个会话的 tokenUsage 投影），
      // 我们只做展示：三段 token、缓存命中率、按 DeepSeek 公开价估算的花费。
      // 价格（元/百万 token，2026-11）：未缓存输入 1、缓存命中 0.02、输出 4（闲时）/8（峰值）。
      const usageKv = pick("usage-kv");
      const usageNote = pick("usage-note");
      const usageRefresh = pick("usage-refresh");
      const usageRing = pick("usage-ring");
      const usageHit = pick("usage-hit");
      /**
       * 环形指标：和 Cyrene-Agent 的 ContextUsageRing 同一个视觉语言（20px 圆环、
       * 三档变色），但指标换成**缓存命中率**——DSH 不向插件暴露上下文窗口大小，
       * 拿不到"占满度"；命中率是我们能算准的，而且对成本最直接。
       * 颜色语义反过来：命中率高是好事（主题色），低才暖/红。
       */
      const RING_R = 8.5;
      const RING_C = 2 * Math.PI * RING_R;
      function paintRing(hit) {
        if (usageRing === null) return;
        const ratio = Math.max(0, Math.min(1, (Number(hit) || 0) / 100));
        const tier = hit >= 95 ? "" : hit >= 80 ? " warm" : " alert";
        usageRing.className = "cyre-ring" + tier;
        usageRing.innerHTML = '<svg viewBox="0 0 20 20" width="20" height="20">'
          + '<circle cx="10" cy="10" r="' + RING_R + '" fill="none" stroke="currentColor"'
          + ' stroke-opacity=".18" stroke-width="3"></circle>'
          + '<circle cx="10" cy="10" r="' + RING_R + '" fill="none" stroke="currentColor"'
          + ' stroke-width="3" stroke-linecap="round"'
          + ' stroke-dasharray="' + RING_C.toFixed(2) + '"'
          + ' stroke-dashoffset="' + (RING_C * (1 - ratio)).toFixed(2) + '"'
          + ' transform="rotate(-90 10 10)"></circle></svg>';
        if (usageHit !== null) usageHit.textContent = (Number(hit) || 0).toFixed(1) + "% 命中";
      }
      const PRICE = { input: 1, cache: 0.02, output: 4, outputPeak: 8 };
      const fmt = (n) => {
        const v = Number(n ?? 0);
        if (v >= 1e6) return (v / 1e6).toFixed(2) + "M";
        if (v >= 1e3) return (v / 1e3).toFixed(1) + "k";
        return String(Math.round(v));
      };
      const money = (n) => "¥" + (n < 0.01 ? n.toFixed(4) : n.toFixed(2));
      const isPeak = () => {
        const now = new Date();
        const day = now.getDay();
        if (day === 0 || day === 6) return false;
        const hour = now.getHours();
        return (hour >= 9 && hour < 12) || (hour >= 14 && hour < 18);
      };
      async function readUsage() {
        if (typeof fetch !== "function") throw new Error("宿主没有 fetch");
        const response = await fetch(new URL("/api/session/list", document.baseURI).href, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            type: "client-request",
            rpcId: "cyrene-usage-" + String(Date.now()),
            method: "session/list",
            payload: { args: { _request: {} } },
          }),
        });
        const payload = await response.json().catch(() => null);
        const items = payload?.result?.value?.items ?? [];
        return items.map((item) => ({
          id: item.sessionId,
          usage: item?.projections?.values?.tokenUsage ?? null,
        }));
      }
      async function renderUsage() {
        if (usageKv === null) return;
        usageKv.textContent = "读取中…";
        if (usageNote !== null) usageNote.textContent = "";
        let rows = [];
        try {
          rows = await readUsage();
        } catch (error) {
          usageKv.textContent = "读取失败：" + (error?.message ?? String(error));
          return;
        }
        const sum = { unc: 0, cache: 0, out: 0 };
        for (const row of rows) {
          if (row.usage === null) continue;
          sum.unc += Number(row.usage.uncachedInputTokens ?? 0);
          sum.cache += Number(row.usage.cacheReadTokens ?? 0);
          sum.out += Number(row.usage.outputTokens ?? 0);
        }
        // 测试用的 DOM 桩不一定有 querySelector，取不到就当"没有当前会话"，不影响总量展示。
        let currentId = "";
        try {
          const holder = typeof document.querySelector === "function"
            ? document.querySelector("[data-conversation-session]")
            : null;
          currentId = holder === null ? "" : String(holder.getAttribute("data-conversation-session") ?? "");
        } catch {
          currentId = "";
        }
        const current = rows.find((row) => row.id === currentId && row.usage !== null);
        const one = (usage) => {
          const unc = Number(usage.uncachedInputTokens ?? 0);
          const cache = Number(usage.cacheReadTokens ?? 0);
          const out = Number(usage.outputTokens ?? 0);
          const total = unc + cache;
          const hit = total === 0 ? 0 : (cache / total) * 100;
          const peak = isPeak();
          const cost = (unc / 1e6) * PRICE.input + (cache / 1e6) * PRICE.cache
            + (out / 1e6) * (peak ? PRICE.outputPeak : PRICE.output);
          return { unc, cache, out, hit, cost, peak };
        };
        const lines = [];
        if (current !== undefined) {
          const m = one(current.usage);
          lines.push("本次会话　输入 " + fmt(m.unc) + " · 缓存 " + fmt(m.cache) + " · 输出 " + fmt(m.out));
          lines.push("缓存命中　" + m.hit.toFixed(1) + "%");
          lines.push("估算花费　" + money(m.cost) + (m.peak ? "（峰值价）" : "（闲时价）"));
          lines.push("");
        }
        const all = one(sum);
        lines.push("全部会话　输入 " + fmt(all.unc) + " · 缓存 " + fmt(all.cache) + " · 输出 " + fmt(all.out));
        lines.push("缓存命中　" + all.hit.toFixed(1) + "%");
        lines.push("估算花费　" + money(all.cost) + "（" + rows.filter((r) => r.usage !== null).length + " 个会话）");
        usageKv.textContent = lines.join("\n");
        paintRing(all.hit);
        if (usageNote !== null) {
          usageNote.textContent = "按 DeepSeek 公开价估算，含缓存折扣";
        }
      }
      if (usageRefresh !== null) {
        usageRefresh.addEventListener("click", () => { void renderUsage(); });
      }
      // 独立窗口：和 Cyrene-Agent 的用量查看器一样是单独一扇 GUI。
      // 液态玻璃也只有在那种自带背景的页面上才看得出来。
      const usageOpen = pick("usage-open");
      if (usageOpen !== null) {
        usageOpen.addEventListener("click", () => {
          try {
            window.open(new URL("cyrene/usage", document.baseURI).href, "cyrene-usage",
              "width=480,height=640,menubar=no,toolbar=no,location=no,status=no");
          } catch (error) {
            log("warn", "打开用量窗口失败", error);
          }
        });
      }
      if (typeof fetch === "function") {
        void renderUsage();
      } else if (usageKv !== null) {
        usageKv.textContent = "这个宿主没有 fetch，读不到用量。";
      }
      const stickerSummary = pick("sticker-summary");
      const status = pick("status");
      const bgNote = pick("bg-note");
      const memoryNote = pick("memory-note");
      const memoryLlmNote = pick("memory-llm-note");
      // ── 自绘下拉（原生 select 在部分 WebView 里不弹、optgroup 也不生效）──
      const ddRoot = pick("memory-dd");
      const ddBtn = pick("memory-dd-btn");
      const ddLabel = pick("memory-dd-label");
      const ddMenu = pick("memory-dd-menu");
      const organizeBtn = pick("memory-organize");
      const organizeNote = pick("memory-organize-note");
      let memoryModels = [];
      let organizeRunning = false;

      function currentModelLabel() {
        const picked = state.memoryLlm ?? { provider: "", model: "" };
        if (picked.provider === "" || picked.model === "") return "自动（宿主选一个）";
        const hit = memoryModels.find((item) => item.provider === picked.provider && item.id === picked.model);
        return hit === undefined ? picked.provider + " / " + picked.model : (hit.name || hit.id);
      }

      function closeMenu() {
        if (ddMenu === null) return;
        ddMenu.hidden = true;
        if (ddBtn !== null) ddBtn.setAttribute("aria-expanded", "false");
      }

      function buildMenu() {
        if (ddMenu === null) return;
        const rows = [];
        const picked = state.memoryLlm ?? { provider: "", model: "" };
        const isAuto = picked.provider === "" || picked.model === "";
        rows.push('<button type="button" class="cyre-dd-item' + (isAuto ? " is-on" : "") + '"'
          + ' data-pick="" role="option">自动（宿主选一个）</button>');
        const groups = new Map();
        for (const item of memoryModels) {
          if (!groups.has(item.provider)) groups.set(item.provider, []);
          groups.get(item.provider).push(item);
        }
        for (const [provider, items] of groups) {
          rows.push('<div class="cyre-dd-group">' + esc(provider) + "</div>");
          for (const item of items) {
            const on = picked.provider === provider && picked.model === item.id;
            rows.push('<button type="button" class="cyre-dd-item' + (on ? " is-on" : "") + '"'
              + ' data-pick="' + esc(provider + "/" + item.id) + '" role="option">'
              + esc(item.name || item.id) + "</button>");
          }
        }
        ddMenu.innerHTML = rows.join("");
      }

      async function loadMemoryModels() {
        try {
          const value = await requestPath("memory/models");
          memoryModels = Array.isArray(value?.models) ? value.models : [];
        } catch (error) {
          log("warn", "读取模型列表失败", error);
          return;
        }
        buildMenu();
        if (ddLabel !== null) ddLabel.textContent = currentModelLabel();
      }

      if (ddBtn !== null && ddMenu !== null) {
        ddBtn.addEventListener("click", (event) => {
          event.stopPropagation();
          const open = ddMenu.hidden;
          if (open) { buildMenu(); ddMenu.hidden = false; ddBtn.setAttribute("aria-expanded", "true"); }
          else closeMenu();
        });
        ddMenu.addEventListener("click", (event) => {
          const item = event.target?.closest?.("[data-pick]");
          if (item === null || item === undefined) return;
          const raw = String(item.getAttribute("data-pick") || "");
          const cut = raw.indexOf("/");
          const provider = cut < 0 ? "" : raw.slice(0, cut);
          const model = cut < 0 ? "" : raw.slice(cut + 1);
          closeMenu();
          void saveMemoryLlm({ provider, model }).then(() => {
            if (ddLabel !== null) ddLabel.textContent = currentModelLabel();
            paint();
          });
        });
        // 点外面 / Esc 收起
        document.addEventListener("click", closeMenu);
        document.addEventListener("keydown", (event) => {
          if (event.key === "Escape") closeMenu();
        });
      }

      // ── 手动整理：点一下就跑一次 LLM 整理 ──
      if (organizeBtn !== null) {
        organizeBtn.addEventListener("click", async () => {
          if (organizeRunning) return;
          organizeRunning = true;
          organizeBtn.disabled = true;
          if (organizeNote !== null) organizeNote.textContent = "整理中…（限流会自动重试）";
          try {
            const response = await fetch(new URL("cyrene/memory/organize", document.baseURI).href, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ limit: 40 }),
            });
            const payload = await response.json().catch(() => null);
            if (payload !== null && payload.ok === true) {
              const value = payload.value ?? {};
              if (organizeNote !== null) {
                organizeNote.textContent = "完成：删除 " + (value.removed ?? 0)
                  + "、合并 " + (value.merged ?? 0) + "（扫描 " + (value.scanned ?? 0) + "）";
              }
              await loadMemories();
              paint();
            } else {
              const message = payload?.error?.message ?? ("HTTP " + response.status);
              if (organizeNote !== null) organizeNote.textContent = "失败：" + message;
            }
          } catch (error) {
            if (organizeNote !== null) organizeNote.textContent = "失败：" + (error?.message ?? String(error));
          } finally {
            organizeRunning = false;
            organizeBtn.disabled = false;
          }
        });
      }

      void loadMemoryModels();
      const worldbookNote = pick("worldbook-note");
      // 两块新卡片：画像与关系 / 记忆管理增强（不改动上面已有的入口行与结构）。
      const profileKv = pick("profile-kv");
      const relationKv = pick("relation-kv");
      const emotionBars = pick("emotion-bars");
      const memxList = pick("memx-list");
      const memxNote = pick("memx-note");
      const memxFilter = pick("memx-filter");
      let memFilter = "all";
      let memxKey = "";

      let dirty = false;
      /** 未保存标记同时登记到模块级，供"重新可见时同步"判断要不要让路。 */
      function markDirty(value) {
        dirty = value;
        if (value) pendingEdits.add(root);
        else pendingEdits.delete(root);
      }

      function setStatus(text, tone) {
        status.textContent = text || "";
        if (tone) status.setAttribute("data-tone", tone);
        else status.removeAttribute("data-tone");
      }

      /** 卡片里的操作失败时的一句人话（不把整段异常铺在面板上）。 */
      function failureText(error) {
        if (error && error.code === "stale") return "记忆在别处改过，已刷新，再点一次";
        if (error && error.code === "not-found") return "这条记忆已经不在了";
        return (error && error.message) ? error.message : "操作失败";
      }

      /** 「画像与关系」卡：L0 五个字段 + L1 三个字段 + 关系阶段/情绪/下一轮关心。 */
      function renderProfileCard() {
        const l0 = profileBook.l0 || {};
        const l1 = profileBook.l1 || {};
        const rows = (order, source) => order
          .filter((field) => typeof source[field] === "string" && source[field].trim() !== "")
          .map((field) => "  " + PROFILE_LABELS[field] + "：" + source[field].trim());
        const l0Rows = rows(L0_ORDER, l0);
        const l1Rows = rows(L1_ORDER, l1);
        profileKv.textContent = l0Rows.length === 0 && l1Rows.length === 0
          ? "还没记住你的画像：她只在你明确说过之后才写 L0 / L1。"
          : "L0 画像\n" + (l0Rows.length === 0 ? "  （空）" : l0Rows.join("\n")) +
            "\nL1 近况\n" + (l1Rows.length === 0 ? "  （空）" : l1Rows.join("\n"));
        const relationship = profileBook.relationship || {};
        const stage = relationship.stage && typeof relationship.stage.label === "string"
          ? relationship.stage.label
          : (typeof relationship.summary === "string" && relationship.summary !== ""
            ? String(relationship.summary).split(" · ")[0]
            : "刚认识");
        const mood = relationship.dominant && typeof relationship.dominant.label === "string"
          ? relationship.dominant.label
          : "平静";
        const cue = typeof relationship.nextCareCue === "string" && relationship.nextCareCue !== ""
          ? relationship.nextCareCue
          : "（还没有）";
        relationKv.textContent = "关系阶段：" + stage + "\n当前情绪：" + mood + "\n下一轮可以留意：" + cue;
        renderEmotionBars(relationship.emotions);
      }

      /** 六维情绪环：joy/sadness/anger/anxiety/fatigue/affection，0..1 画成条形。 */
      function renderEmotionBars(emotions) {
        const dims = [
          ["joy", "喜悦"],
          ["affection", "亲近"],
          ["anxiety", "焦虑"],
          ["sadness", "低落"],
          ["anger", "生气"],
          ["fatigue", "疲惫"],
        ];
        emotionBars.textContent = "";
        for (const [key, label] of dims) {
          const value = Math.max(0, Math.min(1, Number(emotions && emotions[key]) || 0));
          const row = document.createElement("div");
          row.className = "cyre-emobar";
          const name = document.createElement("span");
          name.className = "cyre-emobar-label";
          name.textContent = label;
          const track = document.createElement("span");
          track.className = "cyre-emobar-track";
          const fill = document.createElement("span");
          fill.className = "cyre-emobar-fill";
          fill.style.width = Math.round(value * 100) + "%";
          track.appendChild(fill);
          const num = document.createElement("span");
          num.className = "cyre-emobar-num";
          num.textContent = Math.round(value * 100) + "%";
          row.append(name, track, num);
          emotionBars.appendChild(row);
        }
      }

      /** 「记忆管理增强」卡：layer 徽章 + 成色条 + 状态灰显 + 钉住 / 筛选。 */
      function renderMemoryCard() {
        const items = memoryBook.items;
        const counts = { all: items.length, active: 0, aging: 0, archived: 0 };
        for (const item of items) {
          const status = item.status === "aging" || item.status === "archived" ? item.status : "active";
          counts[status] += 1;
        }
        memxNote.textContent = "active " + counts.active + " · aging " + counts.aging + " · archived " + counts.archived;
        const shown = memFilter === "all"
          ? items
          : items.filter((item) => (item.status || "active") === memFilter);
        const nextKey = memoryBook.rev + "|" + memFilter + "|" + shown.map((item) => [
          item.id,
          item.pinned === true ? 1 : 0,
          item.status,
          Math.round((Number(item.weight) || 0) * 100),
        ].join(":")).join(",");
        if (nextKey === memxKey) return;
        memxKey = nextKey;
        memxList.textContent = "";
        if (shown.length === 0) {
          const empty = document.createElement("p");
          empty.className = "cyre-hint";
          empty.textContent = memFilter === "all" ? "还没有记忆。" : "这个状态下没有记忆。";
          memxList.appendChild(empty);
          return;
        }
        for (const item of shown) {
          const card = document.createElement("div");
          card.className = "cyre-memx-item";
          card.setAttribute("data-status", String(item.status || "active"));
          if (item.isSummary === true) card.setAttribute("data-summary", "1");
          const head = document.createElement("div");
          head.className = "cyre-memx-head";
          const badge = document.createElement("span");
          badge.className = "cyre-memx-badge";
          badge.setAttribute("data-role", "memx-layer");
          badge.textContent = String(item.layer || "L2");
          head.appendChild(badge);
          if (item.isSummary === true) {
            const summaryBadge = document.createElement("span");
            summaryBadge.className = "cyre-memx-badge cyre-memx-badge--summary";
            summaryBadge.textContent = "摘要";
            head.appendChild(summaryBadge);
          }
          const status = document.createElement("span");
          status.className = "cyre-memx-status";
          status.textContent = String(item.status || "active");
          head.appendChild(status);
          const pin = document.createElement("button");
          pin.type = "button";
          pin.className = "cyre-btn cyre-memx-pin";
          pin.setAttribute("data-role", "memx-pin");
          pin.setAttribute("data-id", String(item.id || ""));
          pin.setAttribute("data-pinned", item.pinned === true ? "1" : "0");
          pin.textContent = item.pinned === true ? "取消钉住" : "钉住";
          pin.addEventListener("click", () => {
            pin.disabled = true;
            void postMemory("pin", { id: String(item.id || ""), pinned: item.pinned !== true })
              .then(() => {
                memxKey = "";
                setStatus(item.pinned === true ? "已取消钉住" : "已钉住（不再衰减）", "ok");
                renderMemoryCard();
              })
              .catch((error) => {
                pin.disabled = false;
                setStatus(failureText(error), "error");
              });
          });
          head.appendChild(pin);
          const text = document.createElement("p");
          text.className = "cyre-memx-text";
          text.textContent = String(item.text || "");
          const bar = document.createElement("div");
          bar.className = "cyre-memx-bar";
          bar.setAttribute("data-role", "memx-bar");
          const fill = document.createElement("i");
          fill.className = "cyre-memx-fill";
          const weight = Math.max(0, Math.min(1, Number(item.weight) || 0));
          fill.style.width = Math.round(weight * 100) + "%";
          fill.setAttribute("data-weight", String(weight));
          bar.appendChild(fill);
          card.append(head, text, bar);
          memxList.appendChild(card);
        }
      }

      function paint() {
        if (!dirty) textarea.value = state.persona;
        enabledBox.checked = state.enabled;
        themeBox.checked = state.theme;
        stickersBox.checked = state.stickers !== false;
        petBox.checked = state.pet === true;
        paintTts(state.tts ?? null);
        paintDelegation(state.delegation ?? null);
        if (glassHeavyBox !== null) glassHeavyBox.checked = state.glassHeavy === true;
        if (reduceMotionBox !== null) reduceMotionBox.checked = state.reduceMotion === true;
        // 正在拖的时候不要回写，否则每次状态刷新都会把滑块拽回去
        if (glassAlphaRange !== null && sliding !== true) {
          const alpha = Number.isFinite(state.glassAlpha) ? state.glassAlpha : 0.55;
          glassAlphaRange.value = String(alpha);
          if (glassAlphaVal !== null) glassAlphaVal.textContent = Math.round(alpha * 100) + "%";
        }
        // 只读行：显示关系管线算出来的主导情绪；桌宠关着也照样更新（方便先看再开）。
        petEmotionLine.textContent = petEmotion.dimension === null
          ? "平静"
          : petEmotion.label + "（" + Math.round(petEmotion.intensity * 100) + "%）";
        stickerSummary.textContent = stickerItems.length > 0
          ? "　" + stickerItems.length + " 张" + stickerNote
          : "　" + (stickerNote || "还没有素材");
        const bg = state.background;
        const bgOn = bg.enabled === true;
        // 入口行只报现状：外观二选一、开关与「背景图 / 简约（无图）」都搬进了管理器。
        bgNote.textContent = bgOn
          ? "　" + (backgroundItems.length > 0
            ? backgroundItems.length + " 张" + backgroundNote
            : (backgroundNote || "还没有图"))
          : "　简约（无图）";
        memoryNote.textContent = memoryBook.enabled !== true
          ? "　已关闭"
          : "　" + (memoryBook.count > 0 ? memoryBook.count + " 条" + (memoryBook.error ? "（读取有问题）" : "") : "还没记过");
        // 记忆整理走云端还是规则：一行说清楚，不把配置表单塞进设置页。
        if (memoryLlmNote !== null) {
          if (memoryLlmBook.available === true) {
            const provider = memoryLlmBook.provider !== "" ? memoryLlmBook.provider : "自动";
            const model = memoryLlmBook.model !== "" ? memoryLlmBook.model : "自动";
            memoryLlmNote.textContent = "记忆整理：云端 LLM 可用（" + provider + " / " + model + "）";
          } else {
            const reason = memoryLlmBook.lastError !== null
              ? "（" + String(memoryLlmBook.lastError).slice(0, 80) + "）"
              : "";
            memoryLlmNote.textContent = "记忆整理：不可用，已回退规则" + reason;
          }
        }
        worldbookNote.textContent = worldbookBook.count > 0
          ? "　" + worldbookBook.count + " 条" + (worldbookBook.version ? "（v" + worldbookBook.version + "）" : "")
          : (worldbookBook.error ? "　读取有问题" : "　还没建库");
        if (failure !== null) setStatus(failure.code ? failure.message : "宿主未响应：" + failure.message, "error");
        else if (ready) setStatus("", "");
        // 两块新卡片跟着同一份 paint 刷新：画像是单独一条 GET，记忆列表复用 memoryBook。
        renderProfileCard();
        renderMemoryCard();
      }

      textarea.addEventListener("input", () => {
        markDirty(true);
        setStatus("未保存", "");
      });

      enabledBox.addEventListener("change", () => {
        void save({ enabled: enabledBox.checked }).then(paint);
      });
      themeBox.addEventListener("change", () => {
        void save({ theme: themeBox.checked }).then(paint);
      });
      stickersBox.addEventListener("change", () => {
        void save({ stickers: stickersBox.checked }).then(paint);
      });
      petBox.addEventListener("change", () => {
        void save({ pet: petBox.checked }).then(paint);
      });
      // 玻璃的两个控件要挂在这一层——之前误放进桌宠的 change 回调里，
      // 结果只有勾过桌宠之后滑块才"活"，表现就是怎么拖都没反应。
      if (glassHeavyBox !== null) {
        glassHeavyBox.addEventListener("change", () => {
          void save({ glassHeavy: glassHeavyBox.checked }).then(paint);
        });
      }
      if (reduceMotionBox !== null) {
        reduceMotionBox.addEventListener("change", () => {
          void save({ reduceMotion: reduceMotionBox.checked }).then(paint);
        });
      }
      if (glassAlphaRange !== null) {
        glassAlphaRange.addEventListener("input", () => {
          sliding = true;
          if (glassAlphaVal !== null) {
            glassAlphaVal.textContent = Math.round(Number(glassAlphaRange.value) * 100) + "%";
          }
        });
        glassAlphaRange.addEventListener("change", () => {
          sliding = false;
          void save({ glassAlpha: Number(glassAlphaRange.value) }).then(paint);
        });
      }

      // 状态筛选只重画卡片，不发请求（筛选是纯本地的）。
      memxFilter.addEventListener("change", () => {
        const value = typeof memxFilter.value === "string" ? memxFilter.value : "";
        memFilter = value === "active" || value === "aging" || value === "archived" ? value : "all";
        memxKey = "";
        renderMemoryCard();
      });

      root.addEventListener("click", (event) => {
        const button = event.target && event.target.closest ? event.target.closest("button[data-role]") : null;
        if (button === null) return;
        const role = button.getAttribute("data-role");
        if (role === "save") {
          // 只提交真正改过的字段：开关本身是即时保存的，把它们的缓存值一起
          // 回传会让"页面加载得比宿主改动更早"的旧快照把新值盖回去。
          const patch = {};
          if (dirty) patch.persona = textarea.value;
          if (Object.keys(patch).length === 0) {
            setStatus("没有需要保存的改动", "");
            return;
          }
          setStatus("保存中…", "");
          void save(patch).then((ok) => {
            if (ok) {
              markDirty(false);
              paint();
              setStatus("已保存 ✓", "ok");
            }
          });
          return;
        }
        if (role === "open-stickers") {
          openStickerManager();
          return;
        }
        if (role === "open-characters") {
          openCharactersManager();
          return;
        }
        if (role === "open-backgrounds") {
          openBackgroundManager();
          return;
        }
        if (role === "open-memory") {
          openMemoryManager();
          return;
        }
        if (role === "open-graph") {
          openGraphPage();
          return;
        }
        if (role === "open-worldbook") {
          openWorldbookManager();
          return;
        }
        if (role === "reload") {
          markDirty(false);
          setStatus("载入中…", "");
          void Promise.all([load(true), loadStickers(), loadBackgrounds(), loadMemories(), loadMemoryLlm(), loadWorldbook(), loadProfile()]).then(() => {
            paint();
            setStatus("已重新载入", "ok");
          });
          return;
        }
        if (role === "reset") {
          if (!window.confirm("用默认的昔涟设定覆盖当前编辑框内容？")) return;
          textarea.value = state.defaultPersona;
          markDirty(true);
          setStatus("已填回默认设定，记得点保存", "");
        }
      });

      watchers.add(paint);
      paint();
      void load().then(paint);
      void loadStickers();
      void loadBackgrounds();
      void loadMemories();
      void loadMemoryLlm();
      void loadWorldbook();
      void loadProfile();

      return {
        el: root,
        paint,
        destroy() {
          watchers.delete(paint);
          pendingEdits.delete(root);
          root.remove();
        },
      };
    }

    // ---------------------------------------------------------------------
    // 表情包管理器（单独一页；编辑器里只有一行入口按钮）
    // ---------------------------------------------------------------------
    /**
     * 管理器本体：大小滑杆 + 添加行 + 网格，全部塞在一个 .cyre-manager-scroll 里。
     * 高度由外层覆盖层封顶（.cyre-overlay 有 max-height 且 overflow:hidden），
     * 所以素材再多也只是这块区域内部滚动，不会顶出页面范围。
     * 图片走宿主半 /cyrene/sticker/<id>：页面是 http 来源，本地 file:// 路径浏览器不给加载。
     */
    function createStickerManager() {
      const root = document.createElement("div");
      root.className = "cyre-manager";
      root.innerHTML = [
        '<div class="cyre-manager-scroll">',
        '<div class="cyre-stickers-tools">',
        '<label class="cyre-size">聊天里的贴图大小',
        '<input type="range" min="48" max="240" step="8" data-role="sticker-size">',
        '<b data-role="sticker-size-label"></b></label>',
        '<span class="cyre-manager-status" data-role="mstatus"></span>',
        "</div>",
        '<div class="cyre-add">',
        '<input type="text" data-role="new-label" maxlength="40" placeholder="名字（如：大笑）">',
        '<input type="text" data-role="new-when" maxlength="200" placeholder="什么时候贴（如：特别开心的时候）">',
        '<input type="file" data-role="new-file" accept="image/png,image/jpeg,image/gif,image/webp,image/avif">',
        '<button type="button" class="cyre-btn" data-role="add" disabled>添加</button>',
        "</div>",
        '<div class="cyre-sticker-grid" data-role="sticker-grid"></div>',
        '<p class="cyre-empty" data-role="manager-note"></p>',
        "</div>",
      ].join("");

      const pick = (role) => root.querySelector('[data-role="' + role + '"]');
      const stickerGrid = pick("sticker-grid");
      const noteEl = pick("manager-note");
      const sizeRange = pick("sticker-size");
      const sizeLabel = pick("sticker-size-label");
      const newLabel = pick("new-label");
      const newWhen = pick("new-when");
      const newFile = pick("new-file");
      const addButton = pick("add");
      const status = pick("mstatus");

      // 没挑到文件之前不给点（HTML 里也有 disabled，这里再显式写一次属性，
      // 免得别的路径把按钮重新点亮后没人管）。
      addButton.disabled = true;

      function setStatus(text, tone) {
        status.textContent = text || "";
        if (tone) status.setAttribute("data-tone", tone);
        else status.removeAttribute("data-tone");
      }

      function renderStickers() {
        stickerGrid.textContent = "";
        noteEl.textContent = stickerItems.length > 0
          ? "共 " + stickerItems.length + " 张" + stickerNote + "。包内的素材改 stickers.json，自己加的可以在这里删。"
          : (stickerNote || "还没有素材。");
        for (const item of stickerItems) {
          const card = document.createElement("div");
          card.className = "cyre-sticker";
          const img = document.createElement("img");
          img.src = new URL(STICKER_PATH + "/" + encodeURIComponent(item.id), document.baseURI).href;
          img.alt = item.label || item.id;
          img.loading = "lazy";
          const name = document.createElement("b");
          name.textContent = item.label || item.id;
          const when = document.createElement("em");
          when.textContent = item.when || "";
          card.append(img, name, when);
          // 只有自添加的能删：包内清单是仓库的一部分，删它该去改 stickers.json。
          if (item.custom === true) {
            const del = document.createElement("button");
            del.type = "button";
            del.className = "cyre-del";
            del.setAttribute("data-role", "del-sticker");
            del.setAttribute("data-id", item.id);
            del.textContent = "删除";
            card.appendChild(del);
          }
          stickerGrid.appendChild(card);
        }
      }

      function paint() {
        const size = Number.isFinite(state.stickerSize) ? Math.round(state.stickerSize) : 96;
        sizeRange.value = String(size);
        sizeLabel.textContent = size + "px";
        renderStickers();
        if (failure !== null) setStatus(failure.code ? failure.message : "宿主未响应：" + failure.message, "error");
        else if (ready) setStatus("", "");
      }

      // 拖动时先就地预览（直接改 CSS 变量），松手才落盘。
      sizeRange.addEventListener("input", () => {
        sizeLabel.textContent = sizeRange.value + "px";
        document.body.style.setProperty("--cyre-sticker-size", sizeRange.value + "px");
      });
      sizeRange.addEventListener("change", () => {
        void save({ stickerSize: Number(sizeRange.value) }).then(paint);
      });

      newFile.addEventListener("change", () => {
        addButton.disabled = !(newFile.files && newFile.files.length > 0);
      });
      addButton.addEventListener("click", () => {
        const file = newFile.files && newFile.files[0];
        if (!file) return;
        addButton.disabled = true;
        setStatus("上传中…", "");
        void readAsDataUrl(file)
          .then((data) => postStickers("", {
            name: file.name,
            label: newLabel.value.trim(),
            when: newWhen.value.trim(),
            data,
          }))
          .then(() => {
            newLabel.value = "";
            newWhen.value = "";
            newFile.value = "";
            paint();
            setStatus("已添加 ✓", "ok");
          })
          .catch((error) => {
            log("error", "添加表情包失败", error);
            setStatus(error.message || "添加失败", "error");
            addButton.disabled = false;
          });
      });

      root.addEventListener("click", (event) => {
        const button = event.target && event.target.closest ? event.target.closest("button[data-role]") : null;
        if (button === null || button.getAttribute("data-role") !== "del-sticker") return;
        const id = button.getAttribute("data-id") || "";
        if (!window.confirm("删除这张自定义表情包？")) return;
        setStatus("删除中…", "");
        void postStickers("/remove", { id })
          .then(() => {
            paint();
            setStatus("已删除 ✓", "ok");
          })
          .catch((error) => {
            log("error", "删除表情包失败", error);
            setStatus(error.message || "删除失败", "error");
          });
      });

      watchers.add(paint);
      paint();
      void loadStickers().then(paint);

      return {
        el: root,
        paint,
        destroy() {
          watchers.delete(paint);
          root.remove();
        },
      };
    }

    let stickerPage = null;
    let stickerKeyHandler = null;
    let charactersPage = null;
    let charactersKeyHandler = null;

    // ---------------------------------------------------------------------
    // 黄金裔角色卡（L3 静态版）：12 位可委托角色的头像 + 一句话人设
    // ---------------------------------------------------------------------
    function closeCharactersManager() {
      if (charactersPage === null) return;
      if (charactersKeyHandler !== null) document.removeEventListener("keydown", charactersKeyHandler);
      charactersKeyHandler = null;
      if (charactersPage.manager && typeof charactersPage.manager.dispose === "function") charactersPage.manager.dispose();
      charactersPage.el.remove();
      charactersPage = null;
    }

    function createCharactersManager() {
      const el = document.createElement("div");
      el.className = "cyre-manager-scroll";
      const status = document.createElement("p");
      status.className = "cyre-hint";
      status.textContent = "读取中…";
      const list = document.createElement("div");
      list.className = "cyre-character-list";
      list.setAttribute("data-role", "characters-grid");
      el.append(status, list);

      const bySlug = new Map();
      let timer = null;

      const loadDetail = async (item, box) => {
        box.textContent = "读取中…";
        try {
          const res = await fetch("/cyrene/character-memory?slug=" + encodeURIComponent(item.slug), { cache: "no-store" });
          const body = await res.json();
          const items = body && body.value && Array.isArray(body.value.items) ? body.value.items : [];
          box.textContent = "";
          const summary = document.createElement("p");
          summary.className = "cyre-character-memory-line";
          summary.textContent = items.length === 0
            ? "还没有记忆。"
            : "已记 " + items.length + " 条：打开管理器查看、整理或清空。";
          const actions = document.createElement("div");
          actions.className = "cyre-character-actions";
          const memoryBtn = document.createElement("button");
          memoryBtn.type = "button";
          memoryBtn.className = "cyre-btn";
          memoryBtn.textContent = "记忆管理器";
          memoryBtn.addEventListener("click", (event) => {
            event.stopPropagation();
            openCharacterMemoryPage(item);
          });
          const graphBtn = document.createElement("button");
          graphBtn.type = "button";
          graphBtn.className = "cyre-btn";
          graphBtn.textContent = "星图";
          graphBtn.addEventListener("click", (event) => {
            event.stopPropagation();
            openCharacterGraphPage(item);
          });
          actions.append(memoryBtn, graphBtn);
          box.append(summary, actions);
        } catch {
          box.textContent = "记忆读不出来。";
        }
      };

      if (typeof fetch !== "function") {
        status.textContent = "这个宿主没有 fetch，读不到角色清单。";
        return { el };
      }

      void (async () => {
        try {
          const res = await fetch("/cyrene/characters", { cache: "no-store" });
          const body = await res.json();
          const characters = body && body.value && Array.isArray(body.value.characters) ? body.value.characters : [];
          list.textContent = "";
          bySlug.clear();
          for (const item of characters) {
            if (item.slug) bySlug.set(item.slug, item);
            const holder = document.createElement("div");
            holder.className = "cyre-character-item";
            const row = document.createElement("div");
            row.className = "cyre-character-row";
            row.setAttribute("data-role", "character-row");
            const avatar = document.createElement("img");
            avatar.src = item.avatar;
            avatar.alt = "黄金裔·" + item.name;
            avatar.loading = "lazy";
            const info = document.createElement("div");
            info.className = "cyre-character-info";
            const name = document.createElement("span");
            name.className = "cyre-character-name";
            name.textContent = item.name;
            const brief = document.createElement("span");
            brief.className = "cyre-character-brief";
            brief.textContent = item.brief;
            info.append(name, brief);
            const chev = document.createElement("span");
            chev.className = "cyre-character-chev";
            chev.textContent = "▾";
            row.append(avatar, info, chev);
            const detail = document.createElement("div");
            detail.className = "cyre-character-detail";
            detail.hidden = true;
            holder.append(row, detail);
            row.addEventListener("click", () => {
              const open = detail.hidden;
              detail.hidden = !open;
              chev.textContent = open ? "▴" : "▾";
              if (open) void loadDetail(item, detail);
            });
            list.append(holder);
          }
          status.textContent = "可委托 " + characters.length + " 位黄金裔：点一行展开记忆与星图。";
        } catch (error) {
          status.textContent = "读不到角色清单（宿主半没回话）。";
        }
      })();

      return {
        el,
        dispose() {
          if (timer !== null) {
            clearInterval(timer);
            timer = null;
          }
        },
      };
    }

    // ── 角色记忆管理器（全屏覆盖层，结构对齐本体）────────────────────
    function createCharacterMemoryManager(item) {
      const root = document.createElement("div");
      root.className = "cyre-manager";
      root.innerHTML = [
        '<div class="cyre-manager-scroll">',
        '<div class="cyre-row">',
        '<input type="search" data-role="cmem-search" placeholder="在这位黄金裔的记忆里搜…">',
        '<button type="button" class="cyre-btn" data-role="cmem-organize">整理记忆</button>',
        '<button type="button" class="cyre-btn" data-role="cmem-clear">清空</button>',
        "</div>",
        '<div class="cyre-add">',
        '<input type="text" data-role="cmem-text" maxlength="600" placeholder="手动加一条（短、具体、能独立读懂）">',
        '<input type="text" data-role="cmem-tags" maxlength="80" placeholder="标签（可留空）">',
        '<button type="button" class="cyre-btn cyre-primary" data-role="cmem-add">记住</button>',
        "</div>",
        '<div class="cyre-row">',
        '<label class="cyre-switch"><input type="checkbox" data-role="cmem-enabled"><span>启用这位黄金裔的记忆</span></label>',
        "</div>",
        '<div class="cyre-row cyre-mem-file">',
        '<span class="cyre-mem-path" data-role="cmem-path"></span>',
        '<button type="button" class="cyre-btn" data-role="cmem-reveal">打开文件位置</button>',
        "</div>",
        '<p class="cyre-hint" data-role="cmem-llm">整理模型：读取中…</p>',
        '<p class="cyre-hint" data-role="cmem-status">读取中…</p>',
        '<div class="cyre-mem-list" data-role="cmem-list"></div>',
        "</div>",
      ].join("");

      const search = root.querySelector('[data-role="cmem-search"]');
      const status = root.querySelector('[data-role="cmem-status"]');
      const list = root.querySelector('[data-role="cmem-list"]');
      const organize = root.querySelector('[data-role="cmem-organize"]');
      let items = [];
      let shown = [];

      const render = () => {
        const needle = (search.value || "").trim().toLowerCase();
        shown = needle === ""
          ? items
          : items.filter((entry) => {
            const haystack = (entry.text + " " + (Array.isArray(entry.tags) ? entry.tags.join(" ") : "")).toLowerCase();
            return haystack.includes(needle);
          });
        list.textContent = "";
        if (shown.length === 0) {
          const empty = document.createElement("p");
          empty.className = "cyre-hint";
          empty.textContent = items.length === 0 ? "还没有记忆。委托前先让它记点东西。" : "没搜到。";
          list.append(empty);
          return;
        }
        for (const entry of shown) {
          const row = document.createElement("div");
          row.className = "cyre-mem-item";
          const text = document.createElement("p");
          text.className = "cyre-mem-text";
          text.textContent = (entry.layer ? "[" + entry.layer + "] " : "") + entry.text;
          const meta = document.createElement("p");
          meta.className = "cyre-mem-meta";
          meta.textContent = (Array.isArray(entry.tags) && entry.tags.length > 0 ? entry.tags.join(" · ") + " · " : "")
            + (typeof entry.created === "string" ? entry.created.slice(0, 10) : "");
          const actions = document.createElement("div");
          actions.className = "cyre-mem-actions";
          const pin = document.createElement("button");
          pin.type = "button";
          pin.className = "cyre-btn cyre-btn--mini";
          pin.textContent = entry.pinned === true ? "取消钉住" : "钉住";
          pin.addEventListener("click", async () => {
            await post("/cyrene/character-memory/pin", { slug: item.slug, id: entry.id, pinned: entry.pinned !== true });
            await reload();
          });
          const del = document.createElement("button");
          del.type = "button";
          del.className = "cyre-btn cyre-btn--mini";
          del.textContent = "删除";
          del.addEventListener("click", async () => {
            await post("/cyrene/character-memory/remove", { slug: item.slug, id: entry.id });
            await reload();
          });
          actions.append(pin, del);
          row.append(text, meta, actions);
          list.append(row);
        }
      };

      const reload = async () => {
        try {
          const res = await fetch("/cyrene/character-memory?slug=" + encodeURIComponent(item.slug), { cache: "no-store" });
          const body = await res.json();
          const value = body && body.value ? body.value : {};
          items = Array.isArray(value.items) ? value.items : [];
          if (enabledBox !== null) enabledBox.checked = value.enabled !== false;
          if (pathBox !== null) pathBox.textContent = typeof value.path === "string" ? value.path : "";
          status.textContent = (value.enabled === false ? "已关闭（不读不写）。" : items.length === 0 ? "还没有记忆。" : "共 " + items.length + " 条。");
          render();
        } catch {
          status.textContent = "记忆读不出来。";
        }
      };

      const enabledBox = root.querySelector('[data-role="cmem-enabled"]');
      const pathBox = root.querySelector('[data-role="cmem-path"]');
      const revealBtn = root.querySelector('[data-role="cmem-reveal"]');
      const llmNote = root.querySelector('[data-role="cmem-llm"]');
      if (enabledBox !== null) {
        enabledBox.addEventListener("change", async () => {
          await post("/cyrene/character-memory/toggle", { slug: item.slug, enabled: enabledBox.checked });
          await reload();
        });
      }
      if (revealBtn !== null) {
        revealBtn.addEventListener("click", async () => {
          await post("/cyrene/character-memory/reveal", { slug: item.slug });
        });
      }
      if (llmNote !== null) {
        const llm = state.memoryLlm || {};
        llmNote.textContent = "整理模型：" + (llm.provider ? llm.provider + " / " : "") + (llm.model || "自动（在昔涟设置里改）");
      }
      const post = async (url, payload) => {
        try {
          await fetch(url, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(payload),
          });
        } catch {
          // 记忆操作失败就静默，下一次读取会回显真实状态
        }
      };

      search.addEventListener("input", () => render());
      const addBtn = root.querySelector('[data-role="cmem-add"]');
      const textInput = root.querySelector('[data-role="cmem-text"]');
      const tagsInput = root.querySelector('[data-role="cmem-tags"]');
      if (addBtn !== null && textInput !== null) {
        addBtn.addEventListener("click", async () => {
          const text = textInput.value.trim();
          if (text === "") return;
          const tags = (tagsInput?.value ?? "").split(/[,，、\s]+/).map((tag) => tag.trim()).filter(Boolean);
          await post("/cyrene/character-memory/add", { slug: item.slug, text, tags });
          textInput.value = "";
          if (tagsInput !== null) tagsInput.value = "";
          await reload();
        });
      }
      const clear = root.querySelector('[data-role="cmem-clear"]');
      if (clear !== null) {
        clear.addEventListener("click", async () => {
          if (typeof confirm === "function" && confirm("清空 " + item.name + " 的全部记忆？") !== true) return;
          await post("/cyrene/character-memory/clear", { slug: item.slug });
          await reload();
        });
      }
      organize.addEventListener("click", async () => {
        organize.disabled = true;
        organize.textContent = "整理中…";
        try {
          const res = await fetch("/cyrene/character-organize", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ slug: item.slug }),
          });
          const body = await res.json();
          const value = body && body.value;
          status.textContent = value && value.ok === true
            ? "整理完成：删 " + (value.removed ?? 0) + " 条、合并 " + (value.merged ?? 0) + " 条。"
            : "整理失败（需要可用的模型）。";
          await reload();
        } catch {
          status.textContent = "整理失败。";
        }
        organize.disabled = false;
        organize.textContent = "整理记忆";
      });

      void reload();
      return { el: root };
    }

    function closeOverlay(el) {
      if (el !== null && el.parentNode !== null) el.remove();
    }

    function openCharacterMemoryPage(item) {
      const el = document.createElement("div");
      el.className = "cyre-overlay cyre-overlay--wide";
      el.setAttribute("role", "dialog");
      el.setAttribute("aria-label", "昔涟 · " + item.name + " 的记忆");
      const head = document.createElement("div");
      head.className = "cyre-overlay-head";
      const mark = document.createElement("span");
      mark.className = "cyre-mark";
      mark.textContent = "✦";
      const title = document.createElement("span");
      title.className = "cyre-overlay-title";
      title.textContent = "记忆 · " + item.name;
      const close = document.createElement("button");
      close.type = "button";
      close.className = "cyre-close";
      close.setAttribute("aria-label", "关闭");
      close.textContent = "✕";
      close.addEventListener("click", () => closeOverlay(el));
      head.append(mark, title, close);
      const manager = createCharacterMemoryManager(item);
      el.append(head, manager.el);
      document.body.appendChild(el);
      const onKey = (event) => {
        if (event.key === "Escape") {
          closeOverlay(el);
          document.removeEventListener("keydown", onKey);
        }
      };
      document.addEventListener("keydown", onKey);
    }

    function openCharacterGraphPage(item) {
      const el = document.createElement("div");
      el.className = "cyre-overlay cyre-overlay--graph";
      el.setAttribute("role", "dialog");
      el.setAttribute("aria-label", "昔涟 · " + item.name + " 的星图");
      const head = document.createElement("div");
      head.className = "cyre-overlay-head";
      const mark = document.createElement("span");
      mark.className = "cyre-mark";
      mark.textContent = "✦";
      const title = document.createElement("span");
      title.className = "cyre-overlay-title";
      title.textContent = "星图 · " + item.name;
      const close = document.createElement("button");
      close.type = "button";
      close.className = "cyre-close";
      close.setAttribute("aria-label", "关闭");
      close.textContent = "✕";
      close.addEventListener("click", () => closeOverlay(el));
      head.append(mark, title, close);
      const load = async () => {
        const res = await fetch("/cyrene/character-graph?slug=" + encodeURIComponent(item.slug), { cache: "no-store" });
        const body = await res.json();
        const value = body && body.value;
        return {
          nodes: value && Array.isArray(value.nodes) ? value.nodes : [],
          edges: value && Array.isArray(value.edges) ? value.edges : [],
          generatedAt: new Date().toISOString(),
          error: null,
        };
      };
      el.append(head);
      void load().then((first) => {
        const manager = createGraphManager({ book: { ...first, loading: false }, reload: load });
        el.append(manager.el);
      }).catch(() => {
        const error = document.createElement("p");
        error.className = "cyre-hint";
        error.textContent = "星图读不出来。";
        el.append(error);
      });
      document.body.appendChild(el);
      const onKey = (event) => {
        if (event.key === "Escape") {
          closeOverlay(el);
          document.removeEventListener("keydown", onKey);
        }
      };
      document.addEventListener("keydown", onKey);
    }

    function openCharactersManager() {
      if (charactersPage !== null) return;
      const el = document.createElement("div");
      el.className = "cyre-overlay cyre-overlay--wide";
      el.setAttribute("role", "dialog");
      el.setAttribute("aria-label", "昔涟 · 黄金裔");
      const head = document.createElement("div");
      head.className = "cyre-overlay-head";
      const mark = document.createElement("span");
      mark.className = "cyre-mark";
      mark.textContent = "✦";
      const title = document.createElement("span");
      title.className = "cyre-overlay-title";
      title.textContent = "黄金裔";
      const close = document.createElement("button");
      close.type = "button";
      close.className = "cyre-close";
      close.setAttribute("aria-label", "关闭");
      close.textContent = "✕";
      close.addEventListener("click", () => closeCharactersManager());
      head.append(mark, title, close);
      const manager = createCharactersManager();
      el.append(head, manager.el);
      document.body.appendChild(el);
      charactersPage = { el, manager };
      charactersKeyHandler = (event) => {
        if (event.key === "Escape") closeCharactersManager();
      };
      document.addEventListener("keydown", charactersKeyHandler);
    }

    function closeStickerManager() {
      if (stickerPage === null) return;
      if (stickerKeyHandler !== null) document.removeEventListener("keydown", stickerKeyHandler);
      stickerPage.manager.destroy();
      stickerPage.el.remove();
      stickerPage = null;
      stickerKeyHandler = null;
    }

    /** 打开管理器：入口按钮点一下就到这里，和自己那份编辑器互不干扰。 */
    function openStickerManager() {
      if (stickerPage !== null) return;
      const el = document.createElement("div");
      el.className = "cyre-overlay cyre-overlay--wide";
      el.setAttribute("role", "dialog");
      el.setAttribute("aria-label", "昔涟 · 表情包管理");

      const head = document.createElement("div");
      head.className = "cyre-overlay-head";
      const mark = document.createElement("span");
      mark.className = "cyre-mark";
      mark.textContent = "✦";
      const title = document.createElement("span");
      title.className = "cyre-overlay-title";
      title.textContent = "表情包管理";
      const close = document.createElement("button");
      close.type = "button";
      close.className = "cyre-close";
      close.setAttribute("aria-label", "关闭");
      close.textContent = "✕";
      close.addEventListener("click", () => closeStickerManager());
      head.append(mark, title, close);

      const manager = createStickerManager();
      el.append(head, manager.el);
      document.body.appendChild(el);
      stickerPage = { el, manager };

      stickerKeyHandler = (event) => {
        if (event.key === "Escape") closeStickerManager();
      };
      document.addEventListener("keydown", stickerKeyHandler);
    }

    // ---------------------------------------------------------------------
    // 背景图管理器（单独一页；编辑器里只有一行入口 + 风格二选一）
    // ---------------------------------------------------------------------
    /**
     * 外观（浅色 / 深色）、上传 / 选起点 / 删除 / 轮换与淡化都在这一页。
     * 和表情包管理器同一套骨架：外层 .cyre-overlay 封高，内层 .cyre-manager-scroll 滚，
     * 所以图再多也不会把页面撑出去。
     */
    /** 宿主上下文：只有 apply 里拿得到，背景管理器要靠它去取主题服务。 */
    let hostCtx = null;

    /**
     * 取宿主的主题服务（`ctx.theme`，由 `dsh-client-ui-theme` 提供）。
     * 用反射层的 `ctx.get` 而不是声明注入：这个服务只有带界面的外壳才有，
     * 声明成必需会让插件在没有界面的宿主里直接起不来。
     */
    function themeService() {
      try {
        const ctx = hostCtx;
        if (ctx === null || typeof ctx.get !== "function") return null;
        const service = ctx.get("theme");
        return service !== null && typeof service === "object" && typeof service.setTheme === "function"
          ? service
          : null;
      } catch (error) {
        log("warn", "拿不到宿主的主题服务", error);
        return null;
      }
    }

    /**
     * 把应用切到指定的外观（"light" / "dark"）；返回 false 表示这台外壳既没有
     * 主题服务、也没有可以改的文档对象。偏好由宿主的 theme 服务自己写进设置，
     * 所以下次打开还是这个外观——和用户手动在「外观」里点一下是一回事；
     * 没有主题服务时退到直接改 body 上的标记（宿主用同一个标记表达深色）。
     */
    function applyAppearance(mode) {
      const service = themeService();
      if (service !== null) {
        if (service.preference === mode) return true;
        try {
          service.setTheme(mode);
          return true;
        } catch (error) {
          log("warn", "切外观失败：" + mode, error);
        }
      }
      if (!document.body) return false;
      if (mode === "dark") document.body.setAttribute("data-ds-dark-theme", "");
      else document.body.removeAttribute("data-ds-dark-theme");
      return true;
    }

    /** 当前外观：宿主用 body 上的 `data-ds-dark-theme` 表达深色。 */
    function currentAppearance() {
      if (!document.body) return "light";
      return document.body.hasAttribute("data-ds-dark-theme") ? "dark" : "light";
    }

    function createBackgroundManager() {
      const root = document.createElement("div");
      root.className = "cyre-manager";
      root.innerHTML = [
        '<div class="cyre-manager-scroll">',
        '<div class="cyre-row">',
        '<span class="cyre-mode-note">外观</span>',
        '<span class="cyre-mode" data-role="bg-appearance">',
        '<button type="button" class="cyre-mode-btn" data-role="bg-appearance-light" data-mode="light">浅色</button>',
        '<button type="button" class="cyre-mode-btn" data-role="bg-appearance-dark" data-mode="dark">深色</button>',
        "</span>",
        '<span class="cyre-mode-note" data-role="appearance-note"></span>',
        "</div>",
        '<div class="cyre-row">',
        '<span class="cyre-mode" data-role="bg-mode">',
        '<button type="button" class="cyre-mode-btn" data-role="bg-mode-image" data-mode="image">背景图</button>',
        '<button type="button" class="cyre-mode-btn" data-role="bg-mode-plain" data-mode="plain">简约（无图）</button>',
        "</span>",
        '<span class="cyre-mode-note" data-role="bg-mode-note"></span>',
        "</div>",
        '<div class="cyre-row">',
        '<label class="cyre-switch"><input type="checkbox" data-role="bg-rotate"><span>自动轮换</span></label>',
        '<label class="cyre-size">间隔 <input type="range" min="15" max="600" step="15" data-role="bg-interval"><b data-role="bg-interval-label"></b></label>',
        '<label class="cyre-size">淡化 <input type="range" min="0.2" max="0.85" step="0.05" data-role="bg-dim"><b data-role="bg-dim-label"></b></label>',
        '<button type="button" class="cyre-btn" data-role="bg-next">下一张</button>',
        '<span class="cyre-manager-status" data-role="mstatus"></span>',
        "</div>",
        '<p class="cyre-hint" data-role="dark-note"></p>',
        '<div class="cyre-add">',
        '<input type="file" accept="image/*" data-role="bg-file">',
        '<input type="text" maxlength="60" data-role="bg-label" placeholder="给这张起个名（可留空）">',
        '<button type="button" class="cyre-btn cyre-primary" data-role="bg-upload">上传</button>',
        "</div>",
        '<p class="cyre-hint">点缩略图设为起点；自己传的那几张角上有「删除」。单张上限 24MB。</p>',
        '<div class="cyre-bg-strip" data-role="bg-strip"></div>',
        "</div>",
      ].join("");

      const pick = (role) => root.querySelector('[data-role="' + role + '"]');
      const appearanceLight = pick("bg-appearance-light");
      const appearanceDark = pick("bg-appearance-dark");
      const appearanceNote = pick("appearance-note");
      const modeImage = pick("bg-mode-image");
      const modePlain = pick("bg-mode-plain");
      const modeNote = pick("bg-mode-note");
      const rotateBox = pick("bg-rotate");
      const intervalRange = pick("bg-interval");
      const intervalLabel = pick("bg-interval-label");
      const dimRange = pick("bg-dim");
      const dimLabel = pick("bg-dim-label");
      const status = pick("mstatus");
      const strip = pick("bg-strip");
      const darkNote = pick("dark-note");
      const fileInput = pick("bg-file");
      const labelInput = pick("bg-label");
      const uploadButton = pick("bg-upload");

      function setStatus(text, tone) {
        status.textContent = text || "";
        if (tone) status.setAttribute("data-tone", tone);
        else status.removeAttribute("data-tone");
      }

      /** 缩略图卡片：清单没变就不重建（重建会让图片重新加载、闪一下）。 */
      let stripKey = "";
      let cards = [];
      function renderStrip() {
        const key = backgroundItems.map((item) => item.id).join("|");
        if (key !== stripKey) {
          stripKey = key;
          cards = [];
          strip.textContent = "";
          for (const item of backgroundItems) {
            const card = document.createElement("div");
            card.className = "cyre-bg-card";
            card.setAttribute("data-id", item.id);
            const thumb = document.createElement("button");
            thumb.type = "button";
            thumb.className = "cyre-bg-thumb";
            thumb.setAttribute("data-role", "bg-pick");
            thumb.setAttribute("data-id", item.id);
            thumb.title = item.name;
            const img = document.createElement("img");
            // 地址统一走 backgroundSrc：宿主给了 url 就用宿主的（手机外壳上也一样）。
            img.src = backgroundSrc(item);
            img.alt = "";
            img.loading = "lazy";
            const name = document.createElement("span");
            name.textContent = item.name;
            thumb.append(img, name);

            const actions = document.createElement("div");
            actions.className = "cyre-bg-actions";
            // 随包发的那几张不给删：删了下次装回来又有了，也没法真的改动安装目录。
            if (item.custom === true) {
              const del = document.createElement("button");
              del.type = "button";
              del.setAttribute("data-role", "bg-del");
              del.setAttribute("data-id", item.id);
              del.textContent = "删除";
              actions.appendChild(del);
            }

            card.append(thumb, actions);
            strip.appendChild(card);
            cards.push({ id: item.id, el: thumb });
          }
        }
        const live = backgroundItems[backgroundIndex];
        const liveId = live === undefined ? "" : live.id;
        for (const card of cards) {
          if (card.id === liveId) card.el.setAttribute("data-on", "1");
          else card.el.removeAttribute("data-on");
        }
      }

      function paint() {
        const bg = state.background;
        // 外观两档：读 body 上的标记（宿主切深浅色也走同一个标记）。
        const appearance = currentAppearance();
        if (appearance === "dark") {
          appearanceDark.setAttribute("data-on", "1");
          appearanceLight.removeAttribute("data-on");
        } else {
          appearanceLight.setAttribute("data-on", "1");
          appearanceDark.removeAttribute("data-on");
        }
        if (appearanceNote) {
          appearanceNote.textContent = appearance === "dark" ? "现在是深色模式" : "现在是浅色模式";
        }
        const bgOn = bg.enabled === true;
        if (bgOn) modeImage.setAttribute("data-on", "1");
        else modeImage.removeAttribute("data-on");
        if (bgOn) modePlain.removeAttribute("data-on");
        else modePlain.setAttribute("data-on", "1");
        root.setAttribute("data-bg-mode", bgOn ? "image" : "plain");
        modeNote.textContent = bgOn
          ? "照片铺在最底层，对话内容浮在上面"
          : "回到没加背景图之前的样子：只有粉白渐变";
        rotateBox.checked = bg.rotate === true;
        const interval = Number.isFinite(bg.interval) ? Math.round(bg.interval) : BG_INTERVAL_FALLBACK;
        intervalRange.value = String(interval);
        intervalLabel.textContent = interval + "s";
        const dim = Number.isFinite(bg.dim) ? bg.dim : BG_DIM_FALLBACK;
        dimRange.value = String(dim);
        dimLabel.textContent = Math.round(dim * 100) + "%";
        if (darkNote) {
          darkNote.textContent =
            "「浅色 / 深色」切的是整个应用的外观（宿主会记住），和背景图选哪张互不影响——哪个好看就用哪个。";
        }
        renderStrip();
      }

      rotateBox.addEventListener("change", () => {
        void save({ background: { rotate: rotateBox.checked } }).then(paint);
      });
      // 拖动时就地预览（只改 CSS 变量），松手才落盘。
      intervalRange.addEventListener("input", () => {
        intervalLabel.textContent = intervalRange.value + "s";
      });
      intervalRange.addEventListener("change", () => {
        void save({ background: { interval: Number(intervalRange.value) } }).then(paint);
      });
      dimRange.addEventListener("input", () => {
        dimLabel.textContent = Math.round(Number(dimRange.value) * 100) + "%";
        if (document.body) document.body.style.setProperty("--cyre-bg-dim", dimRange.value);
      });
      dimRange.addEventListener("change", () => {
        void save({ background: { dim: Number(dimRange.value) } }).then(paint);
      });

      uploadButton.addEventListener("click", () => {
        const file = fileInput.files && fileInput.files[0];
        if (!file) {
          setStatus("先选一张图片", "error");
          return;
        }
        setStatus("上传中…", "");
        uploadButton.disabled = true;
        readAsDataUrl(file)
          .then((data) => postBackgrounds("", { data, name: file.name, label: labelInput.value }))
          .then(() => {
            fileInput.value = "";
            labelInput.value = "";
            setStatus("已加入 ✓", "ok");
            paint();
          })
          .catch((error) => {
            setStatus(error && error.code ? error.message : "上传失败：" + (error && error.message), "error");
          })
          .then(() => {
            uploadButton.disabled = false;
          });
      });

      root.addEventListener("click", (event) => {
        const button = event.target && event.target.closest ? event.target.closest("button[data-role]") : null;
        if (button === null) return;
        const role = button.getAttribute("data-role");
        const id = button.getAttribute("data-id") || "";
        if (role === "bg-appearance-light" || role === "bg-appearance-dark") {
          const next = role === "bg-appearance-dark" ? "dark" : "light";
          if (currentAppearance() === next) {
            paint();
            return;
          }
          if (applyAppearance(next)) {
            setStatus(next === "dark" ? "已切到深色" : "已切到浅色", "ok");
          } else {
            setStatus("这台外壳没有主题接口，切不动", "error");
          }
          paint();
          return;
        }
        if (role === "bg-mode-image" || role === "bg-mode-plain") {
          // 「简约（无图）」= enabled:false，也就是没加背景图之前那种样子：
          // 整层收掉、对话列素着，其余设定（起点 / 间隔 / 浓度）留着不动。
          const next = role === "bg-mode-image";
          if ((state.background.enabled === true) === next) {
            paint();
            return;
          }
          void save({ background: { enabled: next } }).then(paint);
          return;
        }
        if (role === "bg-pick") {
          void save({ background: { current: id } }).then(paint);
          return;
        }
        if (role === "bg-del") {
          setStatus("删除中…", "");
          postBackgrounds("/remove", { id })
            .then(() => {
              setStatus("已删除", "ok");
              paint();
            })
            .catch((error) => {
              setStatus(error && error.code ? error.message : "删除失败", "error");
            });
          return;
        }
        if (role === "bg-next") {
          if (backgroundItems.length > 0) {
            showBackground(backgroundIndex + 1, true);
            notify();
            paint();
          }
          return;
        }
      });

      watchers.add(paint);
      paint();

      return {
        el: root,
        paint,
        destroy() {
          watchers.delete(paint);
          root.remove();
        },
      };
    }

    let backgroundPage = null;
    let backgroundKeyHandler = null;
    let appearanceObserver = null;

    function closeBackgroundManager() {
      if (backgroundPage === null) return;
      if (backgroundKeyHandler !== null) document.removeEventListener("keydown", backgroundKeyHandler);
      if (appearanceObserver !== null) {
        appearanceObserver.disconnect();
        appearanceObserver = null;
      }
      backgroundPage.manager.destroy();
      backgroundPage.el.remove();
      backgroundPage = null;
      backgroundKeyHandler = null;
    }

    function openBackgroundManager() {
      if (backgroundPage !== null) return;
      const el = document.createElement("div");
      el.className = "cyre-overlay cyre-overlay--wide";
      el.setAttribute("role", "dialog");
      el.setAttribute("aria-label", "昔涟 · 背景图");

      const head = document.createElement("div");
      head.className = "cyre-overlay-head";
      const mark = document.createElement("span");
      mark.className = "cyre-mark";
      mark.textContent = "✦";
      const title = document.createElement("span");
      title.className = "cyre-overlay-title";
      title.textContent = "背景图";
      const close = document.createElement("button");
      close.type = "button";
      close.className = "cyre-close";
      close.setAttribute("aria-label", "关闭");
      close.textContent = "✕";
      close.addEventListener("click", () => closeBackgroundManager());
      head.append(mark, title, close);

      const manager = createBackgroundManager();
      el.append(head, manager.el);
      document.body.appendChild(el);
      backgroundPage = { el, manager };

      // 外观也可能在别处被切（宿主自己的主题开关 / 系统深色）：盯着同一个 body 标记，
      // 管理器开着的时候把高亮和那行字跟着刷新，别让它显示一个过期状态。
      if (typeof MutationObserver === "function") {
        appearanceObserver = new MutationObserver(() => manager.paint());
        appearanceObserver.observe(document.body, { attributes: true, attributeFilter: ["data-ds-dark-theme"] });
      }

      backgroundKeyHandler = (event) => {
        if (event.key === "Escape") closeBackgroundManager();
      };
      document.addEventListener("keydown", backgroundKeyHandler);
    }

    // ---------------------------------------------------------------------
    // 长期记忆管理器（挂 body 的覆盖层，和表情包 / 背景图同一套壳）
    // ---------------------------------------------------------------------
    function createMemoryManager() {
      const root = document.createElement("div");
      root.className = "cyre-manager";
      root.innerHTML = [
        '<div class="cyre-manager-scroll">',
        '<div class="cyre-row">',
        '<label class="cyre-switch"><input type="checkbox" data-role="mem-enabled"><span>启用长期记忆</span></label>',
        '<span class="cyre-manager-status" data-role="mstatus"></span>',
        "</div>",
        '<p class="cyre-hint">关掉之后既不注入、也不允许模型再写；文件本身不会丢，重新打开就还在。</p>',
        '<div class="cyre-row cyre-mem-file">',
        '<span class="cyre-mem-path" data-role="mem-path"></span>',
        '<button type="button" class="cyre-btn" data-role="mem-reveal" title="在系统文件管理器里定位这份 JSON；桌面壳拉不起来时退回浏览器原文视图">打开文件位置</button>',
        "</div>",
        '<div class="cyre-add">',
        '<input type="text" data-role="mem-text" maxlength="600" placeholder="要记住的一件事（短、具体、能独立读懂）">',
        '<input type="text" data-role="mem-tags" maxlength="80" placeholder="标签（可留空，逗号分隔）">',
        '<button type="button" class="cyre-btn cyre-primary" data-role="mem-add">记住</button>',
        "</div>",
        '<div class="cyre-row">',
        '<input type="search" data-role="mem-search" placeholder="在记忆里搜…">',
        '<button type="button" class="cyre-btn" data-role="mem-clear">清空全部</button>',
        "</div>",
        '<div class="cyre-mem-list" data-role="mem-list"></div>',
        '<p class="cyre-hint" data-role="mem-hint"></p>',
        "</div>",
      ].join("");

      const pick = (role) => root.querySelector('[data-role="' + role + '"]');
      const enabledBox = pick("mem-enabled");
      const textInput = pick("mem-text");
      const tagsInput = pick("mem-tags");
      const addButton = pick("mem-add");
      const searchInput = pick("mem-search");
      const clearButton = pick("mem-clear");
      const list = pick("mem-list");
      const hint = pick("mem-hint");
      const status = pick("mstatus");
      const pathText = pick("mem-path");
      const revealButton = pick("mem-reveal");

      let keyword = "";
      let listKey = "";
      const buttons = [];
      function setStatus(text, tone) {
        status.textContent = text;
        if (tone) status.setAttribute("data-tone", tone);
        else status.removeAttribute("data-tone");
      }

      function failMessage(error) {
        if (error && error.code === "stale") return "记忆在别处改过，已刷新，再点一次";
        if (error && error.code === "empty-text") return "先写点要记的东西";
        return (error && error.message) ? error.message : "操作失败";
      }

      /** 只重建有变化的列表：搜索框每敲一个字都重建的话，输入焦点会跳。 */
      function render() {
        const items = memoryBook.items;
        const needle = keyword.trim().toLowerCase();
        const shown = needle === ""
          ? items
          : items.filter((item) => String(item.text || "").toLowerCase().includes(needle)
            || (Array.isArray(item.tags) && item.tags.some((tag) => String(tag).toLowerCase().includes(needle))));
        const nextKey = memoryBook.rev + "|" + needle + "|" + shown.map((item) => item.id).join(",");
        if (nextKey === listKey) return;
        listKey = nextKey;
        for (const button of buttons) button.disabled = true;
        buttons.length = 0;
        list.textContent = "";
        if (shown.length === 0) {
          const empty = document.createElement("p");
          empty.className = "cyre-hint";
          empty.textContent = needle === ""
            ? "还没有记忆。模型觉得该记的会自己写进来，你也可以在上面手动加一条。"
            : "没有匹配的记忆。";
          list.appendChild(empty);
          return;
        }
        for (const item of shown) {
          const card = document.createElement("div");
          card.className = "cyre-mem-item";
          const text = document.createElement("p");
          text.className = "cyre-mem-text";
          text.textContent = String(item.text || "");
          const meta = document.createElement("div");
          meta.className = "cyre-mem-meta";
          const day = typeof item.created === "string" ? item.created.slice(0, 10) : "";
          const tags = Array.isArray(item.tags) && item.tags.length > 0 ? "　#" + item.tags.join(" #") : "";
          meta.textContent = day + tags;
          const remove = document.createElement("button");
          remove.type = "button";
          remove.className = "cyre-btn";
          remove.setAttribute("data-role", "mem-del");
          remove.setAttribute("data-id", String(item.id || ""));
          remove.textContent = "删除";
          remove.addEventListener("click", () => {
            remove.disabled = true;
            setStatus("删除中…", "");
            void postMemory("remove", { id: String(item.id || "") })
              .then(() => {
                setStatus("已删除", "ok");
                paint();
              })
              .catch((error) => {
                remove.disabled = false;
                setStatus(failMessage(error), "error");
              });
          });
          buttons.push(remove);
          card.append(text, meta, remove);
          list.appendChild(card);
        }
      }

      function paint() {
        enabledBox.checked = memoryBook.enabled === true;
        if (memoryBook.error && memoryBook.error !== "") setStatus(String(memoryBook.error), "error");
        const filePath = typeof memoryBook.path === "string" ? memoryBook.path : "";
        pathText.textContent = filePath !== "" ? filePath : "（宿主还没给出路径）";
        pathText.title = filePath;
        revealButton.disabled = filePath === "";
        hint.textContent = memoryBook.count === 0
          ? "记忆存在宿主那边的 cyrene-memory.json 里（插件目录之外），换皮肤、重置主题都不会丢。"
          : "共 " + memoryBook.count + " 条（上限 " + memoryBook.limit + "）；注入时按时间倒序、有预算上限，不会把上下文吃光。";
        render();
      }

      enabledBox.addEventListener("change", () => {
        void postMemory("toggle", { enabled: enabledBox.checked })
          .then(() => setStatus(enabledBox.checked ? "已打开" : "已关闭", "ok"))
          .catch((error) => setStatus(failMessage(error), "error"));
      });

      addButton.addEventListener("click", () => {
        const text = textInput.value.trim();
        if (text === "") {
          setStatus("先写点要记的东西", "error");
          return;
        }
        addButton.disabled = true;
        setStatus("保存中…", "");
        void postMemory("add", { text, tags: tagsInput.value })
          .then(() => {
            addButton.disabled = false;
            textInput.value = "";
            tagsInput.value = "";
            setStatus("已记住", "ok");
            paint();
          })
          .catch((error) => {
            addButton.disabled = false;
            setStatus(failMessage(error), "error");
          });
      });

      searchInput.addEventListener("input", () => {
        keyword = searchInput.value;
        render();
      });

      clearButton.addEventListener("click", () => {
        if (memoryBook.count === 0) {
          setStatus("本来就是空的", "");
          return;
        }
        if (!window.confirm("清空全部 " + memoryBook.count + " 条记忆？这一步不会进撤销队列。")) return;
        void postMemory("clear")
          .then(() => {
            setStatus("已清空", "ok");
            paint();
          })
          .catch((error) => setStatus(failMessage(error), "error"));
      });

      // 「打开文件位置」：浏览器自己开不了资源管理器，交给宿主进程 spawn。
      // 桌面壳没这一手（远程页面 / 手机端）时，退回浏览器里看原文。
      revealButton.addEventListener("click", () => {
        const filePath = typeof memoryBook.path === "string" ? memoryBook.path : "";
        if (filePath === "") {
          setStatus("宿主还没给出路径", "error");
          return;
        }
        revealButton.disabled = true;
        setStatus("正在打开…", "");
        const done = (value) => {
          revealButton.disabled = false;
          if (value !== null && value !== undefined && value.opened === false) {
            try {
              window.open(new URL(MEMORY_RAW_PATH, document.baseURI).href, "_blank", "noopener");
            } catch (error) {
              setStatus("打不开，路径在上面这行", "error");
              return;
            }
            setStatus("已在浏览器里打开原文", "ok");
            return;
          }
          setStatus("已在文件管理器里定位到它", "ok");
        };
        const fail = (error) => {
          revealButton.disabled = false;
          setStatus(failMessage(error), "error");
        };
        revealMemoryFile().then(done, fail);
      });

      watchers.add(paint);
      paint();

      return {
        el: root,
        paint,
        destroy() {
          watchers.delete(paint);
          root.remove();
        },
      };
    }

    let memoryPage = null;
    let memoryKeyHandler = null;

    function closeMemoryManager() {
      if (memoryPage === null) return;
      if (memoryKeyHandler !== null) document.removeEventListener("keydown", memoryKeyHandler);
      memoryPage.manager.destroy();
      memoryPage.el.remove();
      memoryPage = null;
      memoryKeyHandler = null;
    }

    function openMemoryManager() {
      if (memoryPage !== null) return;
      const el = document.createElement("div");
      el.className = "cyre-overlay cyre-overlay--wide";
      el.setAttribute("role", "dialog");
      el.setAttribute("aria-label", "昔涟 · 长期记忆");

      const head = document.createElement("div");
      head.className = "cyre-overlay-head";
      const mark = document.createElement("span");
      mark.className = "cyre-mark";
      mark.textContent = "✦";
      const title = document.createElement("span");
      title.className = "cyre-overlay-title";
      title.textContent = "长期记忆";
      const close = document.createElement("button");
      close.type = "button";
      close.className = "cyre-close";
      close.setAttribute("aria-label", "关闭");
      close.textContent = "✕";
      close.addEventListener("click", () => closeMemoryManager());
      head.append(mark, title, close);

      const manager = createMemoryManager();
      el.append(head, manager.el);
      document.body.appendChild(el);
      memoryPage = { el, manager };
      // 打开时重读一次：可能刚在别的窗口里被模型写过。
      void loadMemories().then(() => manager.paint());

      memoryKeyHandler = (event) => {
        if (event.key === "Escape") closeMemoryManager();
      };
      document.addEventListener("keydown", memoryKeyHandler);
    }

    // ---------------------------------------------------------------------
    // 记忆星图：宿主半把记忆整理成 { nodes, edges }，这里只负责画。
    // 原生 canvas 2D 力导向，零依赖；星点 / 命中 / 相机全部自己实现。
    // 设计思路参考 dsh-xingxi（Yuuyuko-uu），没有拷贝它的渲染代码。
    // ---------------------------------------------------------------------
    /** 0..1 夹紧（宿主数据可能被手改成任意值）。 */
    function graphClamp01(value) {
      const n = Number(value);
      if (!Number.isFinite(n)) return 0;
      return Math.min(1, Math.max(0, n));
    }

    /** 字符串哈希（FNV-1a 的 32 位变体）：同一份数据每次打开都落在同一片星域。 */
    function graphHash(text) {
      let hash = 2166136261;
      const source = String(text ?? "");
      for (let i = 0; i < source.length; i += 1) {
        hash ^= source.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
      }
      return hash >>> 0;
    }

    /** mulberry32：给定种子就能复现的伪随机数，用来撒初始位置。 */
    function graphRandom(seed) {
      let state = seed >>> 0;
      return function next() {
        state = (state + 0x6D2B79F5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }

    /** #rrggbb + alpha → rgba()：画渐变光晕时用。 */
    function graphRgba(hex, alpha) {
      const value = String(hex).replace("#", "");
      const r = parseInt(value.slice(0, 2), 16);
      const g = parseInt(value.slice(2, 4), 16);
      const b = parseInt(value.slice(4, 6), 16);
      return "rgba(" + (Number.isFinite(r) ? r : 255) + ","
        + (Number.isFinite(g) ? g : 255) + ","
        + (Number.isFinite(b) ? b : 255) + ","
        + graphClamp01(alpha) + ")";
    }

    /** 节点配色：L0 暖白 / L1 淡粉 / L2 灰蓝 / summary 紫。 */
    const GRAPH_PALETTE = {
      L0: { core: "#fff8e8", glow: "#ffd9a1" },
      L1: { core: "#ffd9ea", glow: "#ff9ec8" },
      L2: { core: "#b7c4e2", glow: "#8296c8" },
      summary: { core: "#d8b8ff", glow: "#a274ff" },
    };

    function graphNodePalette(node) {
      if (node !== null && node !== undefined && node.kind === "summary") return GRAPH_PALETTE.summary;
      const layer = node !== null && node !== undefined && typeof node.layer === "string" ? node.layer : "L2";
      return GRAPH_PALETTE[layer] ?? GRAPH_PALETTE.L2;
    }

    /** 大小：层 / kind 定底子，weight 与新鲜度再各加一点。 */
    function graphNodeRadius(node) {
      const weight = graphClamp01(node?.weight);
      const fresh = graphClamp01(node?.freshness);
      let base = 3.2;
      let bonus = 4.6;
      if (node?.kind === "summary") {
        base = 6.6;
        bonus = 5.4;
      } else if (node?.kind === "profile") {
        base = node?.layer === "L0" ? 8.4 : 6.4;
        bonus = 3.4;
      } else if (node?.layer === "L0") {
        base = 7.4;
        bonus = 5.2;
      } else if (node?.layer === "L1") {
        base = 5.4;
        bonus = 5.0;
      }
      return base + weight * bonus + fresh * 1.4;
    }

    /** 亮度：weight 为主、新鲜度为辅（越新越亮），整体落在 0.3–1。 */
    function graphNodeBrightness(node) {
      const weight = graphClamp01(node?.weight);
      const fresh = graphClamp01(node?.freshness);
      return Math.min(1, 0.3 + 0.46 * weight + 0.26 * fresh);
    }

    /**
     * 六类边的颜色 / 透明度 / 虚实：
     * summary 红、conflict 橙虚线、tag 灰、layer 淡灰、ref 青、semantic 极淡。
     */
    const GRAPH_EDGE_STYLES = {
      summary: { color: "#ff6b7a", alpha: 0.82, dash: [] },
      conflict: { color: "#ffa04d", alpha: 0.8, dash: [6, 5] },
      tag: { color: "#9aa3b8", alpha: 0.46, dash: [] },
      layer: { color: "#c8cfdd", alpha: 0.2, dash: [] },
      ref: { color: "#5fe0d4", alpha: 0.55, dash: [] },
      semantic: { color: "#e8e2ff", alpha: 0.1, dash: [] },
    };

    function graphEdgeStyle(type) {
      const style = GRAPH_EDGE_STYLES[type] ?? GRAPH_EDGE_STYLES.semantic;
      return { color: style.color, alpha: style.alpha, dash: style.dash.slice() };
    }

    /** 一条边的理想长度：关系越「硬」拉得越近。 */
    const GRAPH_EDGE_LENGTH = {
      summary: 54,
      conflict: 70,
      tag: 58,
      layer: 92,
      ref: 78,
      semantic: 112,
    };

    /** 初始化位置：按层给一圈半径，再用 id 的哈希撒一点抖动（可复现）。 */
    function graphSeedPositions(nodes) {
      const total = Math.max(1, nodes.length);
      for (let index = 0; index < nodes.length; index += 1) {
        const node = nodes[index];
        const random = graphRandom(graphHash(node.id) ^ 0x9e3779b9);
        const ring = node.layer === "L0" ? 0.34 : node.layer === "L1" ? 0.64 : 1;
        const spread = Math.sqrt((index + 1) / total);
        const angle = index * 2.399963229728653 + random() * 0.9;
        const radius = (26 + 210 * ring) * spread * (0.55 + random() * 0.5);
        node.x = Math.cos(angle) * radius;
        node.y = Math.sin(angle) * radius;
        node.vx = 0;
        node.vy = 0;
      }
      return nodes;
    }

    /**
     * 一步力导向。纯数值计算，不碰 DOM：
     *  - 节点两两排斥（O(n²)，300 节点封顶，够用）；
     *  - 边是弹簧，按类型给不同自然长度；
     *  - 轻微向心，免得整张图飘走；
     *  - 阻尼 + 限速，避免数值炸开。
     * 返回平均动能，调用方据此决定还要不要再算下一帧。
     */
    function graphStep(nodes, edges, options = {}) {
      const count = nodes.length;
      if (count === 0) return 0;
      const alpha = Math.max(0.02, graphClamp01(options.alpha ?? 1));
      const repulsion = 1500;
      const spring = 0.014;
      const center = 0.0018;
      for (let i = 0; i < count; i += 1) {
        const a = nodes[i];
        for (let j = i + 1; j < count; j += 1) {
          const b = nodes[j];
          let dx = b.x - a.x;
          let dy = b.y - a.y;
          if (dx === 0 && dy === 0) {
            dx = (graphHash(a.id + b.id) % 7) - 3 || 1;
            dy = (graphHash(b.id + a.id) % 5) - 2 || -1;
          }
          const distanceSq = dx * dx + dy * dy + 60;
          const distance = Math.sqrt(distanceSq);
          const push = (repulsion / distanceSq) * alpha;
          const fx = (dx / distance) * push;
          const fy = (dy / distance) * push;
          a.vx -= fx;
          a.vy -= fy;
          b.vx += fx;
          b.vy += fy;
        }
      }
      const byId = new Map(nodes.map((node) => [node.id, node]));
      for (const edge of edges) {
        const a = byId.get(edge.a);
        const b = byId.get(edge.b);
        if (a === undefined || b === undefined) continue;
        const target = GRAPH_EDGE_LENGTH[edge.type] ?? 100;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distance = Math.sqrt(dx * dx + dy * dy) || 0.001;
        const pull = ((distance - target) / distance) * spring * alpha;
        const fx = dx * pull;
        const fy = dy * pull;
        a.vx += fx;
        a.vy += fy;
        b.vx -= fx;
        b.vy -= fy;
      }
      let energy = 0;
      for (const node of nodes) {
        node.vx -= node.x * center * alpha;
        node.vy -= node.y * center * alpha;
        node.vx *= 0.86;
        node.vy *= 0.86;
        const speed = Math.sqrt(node.vx * node.vx + node.vy * node.vy);
        if (speed > 14) {
          node.vx = (node.vx / speed) * 14;
          node.vy = (node.vy / speed) * 14;
        }
        node.x += node.vx;
        node.y += node.vy;
        energy += node.vx * node.vx + node.vy * node.vy;
      }
      return energy / count;
    }

    /** 测试 / 重置用：一口气跑到冷却，返回同一批节点。 */
    function graphLayout(nodes, edges, ticks = 180) {
      graphSeedPositions(nodes);
      const total = Math.max(1, ticks);
      for (let tick = 0; tick < total; tick += 1) {
        graphStep(nodes, edges, { alpha: 1 - tick / total });
      }
      return nodes;
    }

    /** 搜索：label / 正文 / 标签 / 画像字段名任一处包含关键词就算命中。 */
    function graphMatches(node, query) {
      const keyword = String(query ?? "").trim().toLowerCase();
      if (keyword === "") return true;
      const parts = [node?.label, node?.text, node?.fieldLabel];
      if (Array.isArray(node?.tags)) parts.push(...node.tags);
      return parts.some((part) => typeof part === "string" && part.toLowerCase().includes(keyword));
    }

    /** 命中测试：世界坐标下最近的一颗星（半径外再放宽 pad，手指也好点）。 */
    function graphHitTest(nodes, worldX, worldY, pad = 5) {
      let best = null;
      let bestDistance = Infinity;
      for (const node of nodes) {
        const dx = node.x - worldX;
        const dy = node.y - worldY;
        const distance = Math.sqrt(dx * dx + dy * dy);
        if (distance > graphNodeRadius(node) + pad) continue;
        if (distance < bestDistance) {
          best = node;
          bestDistance = distance;
        }
      }
      return best;
    }

    function graphRequestFrame(callback) {
      if (typeof requestAnimationFrame === "function") return requestAnimationFrame(callback);
      return setTimeout(callback, 16);
    }

    function graphCancelFrame(handle) {
      if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(handle);
      else clearTimeout(handle);
    }

    /** 层 / kind / 状态的中文名（卡片与图例共用）。 */
    function graphKindLabel(node) {
      if (node?.kind === "summary") return "摘要";
      if (node?.kind === "profile") return node?.layer === "L0" ? "L0 画像" : "L1 近况";
      if (node?.layer === "L0") return "L0 恒星";
      if (node?.layer === "L1") return "L1 行星";
      return "L2 星尘";
    }

    const GRAPH_STATUS_LABELS = { active: "活跃", aging: "渐淡", archived: "归档" };

    /** 把 ISO 时间压成「YYYY-MM-DD HH:MM」，不依赖 locale。 */
    function graphTimeLabel(value) {
      const text = String(value ?? "");
      if (text.length < 16) return text;
      return text.slice(0, 10) + " " + text.slice(11, 16);
    }

    /** 一座星图的运行时：坐标、相机、悬停 / 选中、搜索、连线开关都在这。 */
    function createGraphManager(options = {}) {
      const book = options.book ?? graphBook;
      const applyLocalBook = (value) => {
        if (value === null || typeof value !== "object") return;
        book.nodes = Array.isArray(value.nodes) ? value.nodes : [];
        book.edges = Array.isArray(value.edges) ? value.edges : [];
        book.generatedAt = typeof value.generatedAt === "string" ? value.generatedAt : book.generatedAt;
        book.error = typeof value.error === "string" ? value.error : null;
        book.loading = false;
      };
      const root = document.createElement("div");
      root.className = "cyre-graph";
      root.innerHTML = [
        '<div class="cyre-graph-bar">',
        '<input type="search" class="cyre-graph-search" data-role="graph-search" placeholder="搜一颗星：正文 / 标签 / 画像字段…" aria-label="搜索记忆星图">',
        '<button type="button" class="cyre-graph-btn" data-role="graph-refresh">刷新</button>',
        '<button type="button" class="cyre-graph-btn" data-role="graph-reset">重置视角</button>',
        '<button type="button" class="cyre-graph-btn" data-role="graph-lines" data-on="1" aria-pressed="true">连线：开</button>',
        '<span class="cyre-graph-status" data-role="graph-status"></span>',
        "</div>",
        '<div class="cyre-graph-legend">',
        '<span><i class="cyre-graph-swatch" style="background:#fff3d6;box-shadow:0 0 8px #ffd9a1"></i>L0 恒星</span>',
        '<span><i class="cyre-graph-swatch" style="background:#ffcfe4;box-shadow:0 0 8px #ff9ec8"></i>L1 行星</span>',
        '<span><i class="cyre-graph-swatch cyre-graph-swatch--gray"></i>L2 星尘</span>',
        '<span><i class="cyre-graph-swatch cyre-graph-swatch--purple"></i>摘要</span>',
        '<span>— 摘要</span><span>┄ 冲突</span><span>— 标签</span><span>— 同层</span><span>— 引用</span><span>— 语义</span>',
        "</div>",
        '<div class="cyre-graph-stage" data-role="graph-stage">',
        '<canvas class="cyre-graph-canvas" data-role="graph-canvas" aria-label="记忆星图（力导向）"></canvas>',
        '<div class="cyre-graph-card" data-role="graph-card" hidden></div>',
        '<div class="cyre-graph-empty" data-role="graph-empty" hidden></div>',
        "</div>",
        '<p class="cyre-graph-hint">滚轮缩放 · 拖拽平移 · 悬停看邻接 · 点一颗星看正文</p>',
      ].join("");

      const stage = root.querySelector('[data-role="graph-stage"]');
      const canvas = root.querySelector('[data-role="graph-canvas"]');
      const card = root.querySelector('[data-role="graph-card"]');
      const empty = root.querySelector('[data-role="graph-empty"]');
      const status = root.querySelector('[data-role="graph-status"]');
      const search = root.querySelector('[data-role="graph-search"]');
      const refresh = root.querySelector('[data-role="graph-refresh"]');
      const reset = root.querySelector('[data-role="graph-reset"]');
      const lines = root.querySelector('[data-role="graph-lines"]');
      const context = typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;

      const sim = {
        nodes: [],
        edges: [],
        stamp: -1,
        hasLayout: false,
        alpha: 0,
        raf: 0,
        active: true,
        panX: 0,
        panY: 0,
        zoom: 1,
        query: "",
        hover: null,
        selected: null,
        showEdges: true,
        drag: null,
        width: 0,
        height: 0,
      };

      // 背景尘：固定种子，只做远景，不和主体抢密度。
      const dust = [];
      const dustRandom = graphRandom(20261108);
      for (let i = 0; i < 140; i += 1) {
        dust.push({
          u: dustRandom(),
          v: dustRandom(),
          r: 0.3 + dustRandom() * 0.8,
          a: 0.02 + Math.pow(dustRandom(), 2) * 0.16,
          phase: dustRandom() * Math.PI * 2,
        });
      }

      function graphWorldPoint(screenX, screenY) {
        return {
          x: (screenX - sim.width / 2 - sim.panX) / sim.zoom,
          y: (screenY - sim.height / 2 - sim.panY) / sim.zoom,
        };
      }

      function localPoint(event) {
        const rect = typeof canvas.getBoundingClientRect === "function" ? canvas.getBoundingClientRect() : null;
        const left = rect !== null && Number.isFinite(rect.left) ? rect.left : 0;
        const top = rect !== null && Number.isFinite(rect.top) ? rect.top : 0;
        return { x: Number(event.clientX ?? 0) - left, y: Number(event.clientY ?? 0) - top };
      }

      function focusId() {
        if (sim.selected !== null) return sim.selected.id;
        if (sim.hover !== null) return sim.hover.id;
        return "";
      }

      function adjacencyOf(focus) {
        const neighbours = new Set();
        if (focus === "") return neighbours;
        neighbours.add(focus);
        for (const edge of sim.edges) {
          if (edge.a === focus) neighbours.add(edge.b);
          else if (edge.b === focus) neighbours.add(edge.a);
        }
        return neighbours;
      }

      function dimFactor(node, neighbours, focus) {
        if (sim.query !== "" && !graphMatches(node, sim.query)) return 0.16;
        if (focus !== "" && !neighbours.has(node.id)) return 0.28;
        return 1;
      }

      function draw() {
        if (context === null) return;
        const width = Math.max(240, Number(stage.clientWidth) || Number(canvas.clientWidth) || 800);
        const height = Math.max(200, Number(stage.clientHeight) || Number(canvas.clientHeight) || 520);
        const dpr = Math.min(2, Math.max(1, Number(window.devicePixelRatio) || 1));
        const pixelWidth = Math.round(width * dpr);
        const pixelHeight = Math.round(height * dpr);
        if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
        if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
        sim.width = width;
        sim.height = height;

        context.setTransform(dpr, 0, 0, dpr, 0, 0);
        context.clearRect(0, 0, width, height);

        // 底：深紫夜空 + 两团极淡的星云。
        const sky = context.createLinearGradient(0, 0, width * 0.4, height);
        sky.addColorStop(0, "#1b1229");
        sky.addColorStop(0.55, "#110c1c");
        sky.addColorStop(1, "#080510");
        context.fillStyle = sky;
        context.fillRect(0, 0, width, height);
        const nebulaA = context.createRadialGradient(
          width * 0.24, height * 0.3, 0,
          width * 0.24, height * 0.3, Math.max(width, height) * 0.55,
        );
        nebulaA.addColorStop(0, "rgba(118, 76, 168, 0.16)");
        nebulaA.addColorStop(1, "rgba(118, 76, 168, 0)");
        context.fillStyle = nebulaA;
        context.fillRect(0, 0, width, height);
        const nebulaB = context.createRadialGradient(
          width * 0.8, height * 0.72, 0,
          width * 0.8, height * 0.72, Math.max(width, height) * 0.5,
        );
        nebulaB.addColorStop(0, "rgba(52, 116, 128, 0.12)");
        nebulaB.addColorStop(1, "rgba(52, 116, 128, 0)");
        context.fillStyle = nebulaB;
        context.fillRect(0, 0, width, height);

        const now = Date.now();
        for (const mote of dust) {
          const twinkle = 0.75 + 0.25 * Math.sin(mote.phase + now / 2400);
          context.globalAlpha = mote.a * twinkle;
          context.fillStyle = "#d9e4ff";
          context.beginPath();
          context.arc(mote.u * width, mote.v * height, mote.r, 0, Math.PI * 2);
          context.fill();
        }
        context.globalAlpha = 1;

        context.save();
        context.translate(width / 2 + sim.panX, height / 2 + sim.panY);
        context.scale(sim.zoom, sim.zoom);

        const index = new Map(sim.nodes.map((node) => [node.id, node]));
        const focus = focusId();
        const neighbours = adjacencyOf(focus);

        // 边：先画，压在星点下面；悬停 / 选中时只把邻接的线提亮。
        if (sim.showEdges) {
          for (const edge of sim.edges) {
            const a = index.get(edge.a);
            const b = index.get(edge.b);
            if (a === undefined || b === undefined) continue;
            const style = graphEdgeStyle(edge.type);
            let alpha = style.alpha;
            if (focus !== "" && focus !== undefined) {
              alpha = neighbours.has(edge.a) && neighbours.has(edge.b)
                ? Math.min(1, alpha * 1.5)
                : alpha * 0.2;
            }
            if (sim.query !== "") {
              const matchA = graphMatches(a, sim.query);
              const matchB = graphMatches(b, sim.query);
              if (!matchA && !matchB) alpha *= 0.3;
            }
            if (alpha <= 0.01) continue;
            context.globalAlpha = alpha;
            context.strokeStyle = style.color;
            context.lineWidth = (0.5 + graphClamp01(edge.weight) * 1.1 + (edge.type === "summary" ? 0.6 : 0)) / sim.zoom;
            context.setLineDash(style.dash.map((value) => value / sim.zoom));
            context.beginPath();
            context.moveTo(a.x, a.y);
            context.lineTo(b.x, b.y);
            context.stroke();
            context.setLineDash([]);
          }
        }

        // 星点：先一层径向光晕，再画实心核，最后点一颗高光。
        for (const node of sim.nodes) {
          const palette = graphNodePalette(node);
          const radius = graphNodeRadius(node);
          const brightness = graphNodeBrightness(node) * dimFactor(node, neighbours, focus);
          if (brightness <= 0.02) continue;
          context.globalAlpha = Math.min(1, brightness);
          const glow = context.createRadialGradient(node.x, node.y, 0, node.x, node.y, radius * 3.4);
          glow.addColorStop(0, palette.glow);
          glow.addColorStop(0.35, graphRgba(palette.glow, 0.4));
          glow.addColorStop(1, graphRgba(palette.glow, 0));
          context.fillStyle = glow;
          context.beginPath();
          context.arc(node.x, node.y, radius * 3.4, 0, Math.PI * 2);
          context.fill();
          context.fillStyle = palette.core;
          context.beginPath();
          context.arc(node.x, node.y, radius, 0, Math.PI * 2);
          context.fill();
          context.globalAlpha = Math.min(1, brightness + 0.15);
          context.fillStyle = "#fffdf6";
          context.beginPath();
          context.arc(node.x, node.y, Math.max(0.6, radius * 0.32), 0, Math.PI * 2);
          context.fill();
          if (node.pinned === true) {
            context.globalAlpha = 0.55 * brightness;
            context.strokeStyle = palette.core;
            context.lineWidth = 1 / sim.zoom;
            context.beginPath();
            context.arc(node.x, node.y, radius + 2.4 / sim.zoom, 0, Math.PI * 2);
            context.stroke();
          }
          const highlighted = (sim.selected !== null && sim.selected.id === node.id)
            || (sim.hover !== null && sim.hover.id === node.id);
          if (highlighted) {
            context.globalAlpha = 0.9;
            context.strokeStyle = "#ffffff";
            context.lineWidth = 1.2 / sim.zoom;
            context.beginPath();
            context.arc(node.x, node.y, radius + 3.2 / sim.zoom, 0, Math.PI * 2);
            context.stroke();
          }
        }

        // 标签：节点少时全标；节点多时只标画像 / 摘要 / 权重高的 / 正在交互的。
        const labelVisible = (node) => {
          if (sim.nodes.length <= 80) return true;
          if (node.kind === "profile" || node.kind === "summary") return true;
          if (graphClamp01(node.weight) >= 0.5) return true;
          return (sim.hover !== null && sim.hover.id === node.id)
            || (sim.selected !== null && sim.selected.id === node.id);
        };
        context.textAlign = "center";
        context.textBaseline = "middle";
        for (const node of sim.nodes) {
          if (!labelVisible(node)) continue;
          const factor = dimFactor(node, neighbours, focus);
          if (factor < 0.4) continue;
          context.globalAlpha = Math.min(1, factor * (0.55 + graphNodeBrightness(node) * 0.45));
          context.font = (node.kind === "profile" || node.kind === "summary" ? "600 " : "")
            + (10.5 / sim.zoom)
            + "px system-ui, -apple-system, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif";
          context.fillStyle = "#efe7ff";
          context.fillText(node.label || "", node.x, node.y - graphNodeRadius(node) - (8 / sim.zoom));
        }
        context.globalAlpha = 1;
        context.restore();
        canvas.setAttribute("data-dragging", sim.drag !== null && sim.drag.moved ? "1" : "0");
      }

      function renderStatus() {
        if (book.loading === true) {
          status.textContent = "读取中…";
          return;
        }
        if (book.error !== null) {
          status.textContent = book.error;
          return;
        }
        const generated = book.generatedAt === "" ? "" : " · " + graphTimeLabel(book.generatedAt);
        status.textContent = sim.nodes.length + " 颗星 · " + sim.edges.length + " 条线" + generated;
      }

      function renderCard() {
        if (sim.selected === null) {
          card.hidden = true;
          card.textContent = "";
          return;
        }
        const node = sim.selected;
        card.hidden = false;
        card.textContent = "";
        const head = document.createElement("div");
        head.className = "cyre-graph-card-head";
        const title = document.createElement("strong");
        title.className = "cyre-graph-card-title";
        title.textContent = node.label || node.id || "（未命名）";
        const close = document.createElement("button");
        close.type = "button";
        close.className = "cyre-graph-card-close";
        close.setAttribute("aria-label", "关闭卡片");
        close.textContent = "✕";
        close.addEventListener("click", () => {
          sim.selected = null;
          renderCard();
          draw();
        });
        head.append(title, close);

        const meta = document.createElement("div");
        meta.className = "cyre-graph-card-meta";
        meta.textContent = [
          graphKindLabel(node),
          "成色 " + Math.round(graphClamp01(node.weight) * 100) + "%",
          GRAPH_STATUS_LABELS[node.status] ?? String(node.status ?? "active"),
          node.pinned === true ? "已钉住" : "",
        ].filter((part) => part !== "").join(" · ");

        const body = document.createElement("p");
        body.className = "cyre-graph-card-text";
        body.textContent = node.text || "（没有正文）";

        card.append(head, meta, body);
        if (Array.isArray(node.tags) && node.tags.length > 0) {
          const tags = document.createElement("div");
          tags.className = "cyre-graph-card-tags";
          for (const tag of node.tags.slice(0, 8)) {
            const chip = document.createElement("span");
            chip.className = "cyre-graph-tag";
            chip.textContent = String(tag);
            tags.appendChild(chip);
          }
          card.appendChild(tags);
        }
        const time = document.createElement("div");
        time.className = "cyre-graph-card-time";
        time.textContent = "记于 " + graphTimeLabel(node.created);
        card.appendChild(time);
      }

      function rebuild() {
        if (sim.stamp === graphStamp) return;
        sim.stamp = graphStamp;
        const previous = new Map(sim.nodes.map((node) => [node.id, node]));
        sim.nodes = book.nodes
          .filter((node) => node !== null && typeof node === "object" && typeof node.id === "string" && node.id !== "")
          .slice(0, 300)
          .map((node) => {
            const old = previous.get(node.id);
            if (old !== undefined) {
              return { ...node, x: old.x, y: old.y, vx: 0, vy: 0 };
            }
            // 刷新时新出现的星：按 id 哈希落在中心附近，别全叠在原点。
            const random = graphRandom(graphHash(node.id) ^ 0x85ebca6b);
            const angle = random() * Math.PI * 2;
            const radius = 40 + random() * 120;
            return {
              ...node,
              x: Math.cos(angle) * radius,
              y: Math.sin(angle) * radius,
              vx: 0,
              vy: 0,
            };
          });
        const ids = new Set(sim.nodes.map((node) => node.id));
        sim.edges = book.edges
          .filter((edge) => edge !== null && typeof edge === "object"
            && ids.has(edge.a) && ids.has(edge.b) && edge.a !== edge.b)
          .slice(0, 1200);
        // 第一次拿到数据（或刚点过重置）才整体撒点；之前空图不能把 hasLayout 置真。
        if (sim.hasLayout === false && sim.nodes.length > 0) {
          graphSeedPositions(sim.nodes);
          sim.hasLayout = true;
        }
        if (sim.selected !== null && !ids.has(sim.selected.id)) sim.selected = null;
        if (sim.hover !== null && !ids.has(sim.hover.id)) sim.hover = null;
        sim.alpha = 1;
        renderCard();
        renderStatus();
      }

      function frame() {
        sim.raf = 0;
        if (!sim.active) return;
        if (typeof document.visibilityState === "string" && document.visibilityState === "hidden") return;
        const energy = graphStep(sim.nodes, sim.edges, { alpha: Math.max(0.08, sim.alpha) });
        sim.alpha *= 0.982;
        draw();
        if (sim.alpha > 0.03 && energy > 0.012) startLoop();
        else sim.alpha = 0;
      }

      function startLoop() {
        if (context === null || sim.raf !== 0 || !sim.active) return;
        if (typeof document.visibilityState === "string" && document.visibilityState === "hidden") return;
        sim.raf = graphRequestFrame(frame);
      }

      function stopLoop() {
        if (sim.raf !== 0) {
          graphCancelFrame(sim.raf);
          sim.raf = 0;
        }
      }

      function paint() {
        rebuild();
        renderStatus();
        if (sim.nodes.length === 0) {
          empty.hidden = false;
          empty.textContent = book.loading === true
            ? "正在读取记忆…"
            : (book.error !== null
              ? "读不到星图：" + book.error
              : "还没有记忆。先和昔涟聊几句，星图会自己长出来。");
        } else {
          empty.hidden = true;
        }
        draw();
        if (sim.alpha > 0) startLoop();
      }

      search.addEventListener("input", () => {
        sim.query = String(search.value ?? "");
        draw();
      });

      refresh.addEventListener("click", () => {
        void (options.reload ? options.reload() : loadGraph(true)).then((value) => {
          if (options.reload && value) applyLocalBook(value);
          paint();
        });
      });

      reset.addEventListener("click", () => {
        sim.panX = 0;
        sim.panY = 0;
        sim.zoom = 1;
        sim.hover = null;
        sim.selected = null;
        sim.hasLayout = false;
        sim.alpha = 1;
        graphSeedPositions(sim.nodes);
        renderCard();
        draw();
        startLoop();
      });

      lines.addEventListener("click", () => {
        sim.showEdges = !sim.showEdges;
        lines.setAttribute("data-on", sim.showEdges ? "1" : "0");
        lines.setAttribute("aria-pressed", sim.showEdges ? "true" : "false");
        lines.textContent = sim.showEdges ? "连线：开" : "连线：关";
        draw();
      });

      // 拖拽平移 / 点击选中 / 悬停高亮 / 滚轮缩放。
      canvas.addEventListener("pointerdown", (event) => {
        const point = localPoint(event);
        const world = graphWorldPoint(point.x, point.y);
        const hit = graphHitTest(sim.nodes, world.x, world.y, 8 / sim.zoom);
        sim.drag = {
          startX: point.x,
          startY: point.y,
          panX: sim.panX,
          panY: sim.panY,
          moved: false,
          node: hit,
        };
        if (typeof canvas.setPointerCapture === "function" && event.pointerId !== undefined) {
          try {
            canvas.setPointerCapture(event.pointerId);
          } catch (error) {
            // 某些壳没有 pointer capture，忽略。
          }
        }
      });

      canvas.addEventListener("pointermove", (event) => {
        const point = localPoint(event);
        if (sim.drag !== null) {
          const dx = point.x - sim.drag.startX;
          const dy = point.y - sim.drag.startY;
          if (Math.abs(dx) > 3 || Math.abs(dy) > 3) sim.drag.moved = true;
          if (sim.drag.moved) {
            sim.panX = sim.drag.panX + dx;
            sim.panY = sim.drag.panY + dy;
            draw();
          }
          return;
        }
        const world = graphWorldPoint(point.x, point.y);
        const hit = graphHitTest(sim.nodes, world.x, world.y, 6 / sim.zoom);
        if (hit !== sim.hover) {
          sim.hover = hit;
          canvas.style.cursor = hit === null ? "grab" : "pointer";
          draw();
        }
      });

      canvas.addEventListener("pointerup", (event) => {
        const drag = sim.drag;
        sim.drag = null;
        canvas.setAttribute("data-dragging", "0");
        if (drag === null) return;
        if (drag.moved) {
          draw();
          return;
        }
        const point = localPoint(event);
        const world = graphWorldPoint(point.x, point.y);
        sim.selected = graphHitTest(sim.nodes, world.x, world.y, 8 / sim.zoom);
        renderCard();
        draw();
      });

      canvas.addEventListener("pointercancel", () => {
        sim.drag = null;
        canvas.setAttribute("data-dragging", "0");
      });

      canvas.addEventListener("pointerleave", () => {
        if (sim.drag !== null || sim.hover === null) return;
        sim.hover = null;
        canvas.style.cursor = "grab";
        draw();
      });

      canvas.addEventListener("wheel", (event) => {
        if (typeof event.preventDefault === "function") event.preventDefault();
        const point = localPoint(event);
        const before = graphWorldPoint(point.x, point.y);
        const delta = Number(event.deltaY ?? 0);
        const factor = Math.exp(-delta * 0.0012);
        const next = Math.min(4, Math.max(0.32, sim.zoom * factor));
        if (next === sim.zoom) return;
        sim.zoom = next;
        sim.panX = point.x - sim.width / 2 - before.x * sim.zoom;
        sim.panY = point.y - sim.height / 2 - before.y * sim.zoom;
        draw();
      }, { passive: false });

      function onResize() {
        draw();
      }

      function onVisibility() {
        if (document.visibilityState === "hidden") {
          stopLoop();
          return;
        }
        if (sim.alpha > 0) startLoop();
        else draw();
      }

      window.addEventListener("resize", onResize);
      document.addEventListener("visibilitychange", onVisibility);
      watchers.add(paint);
      if (context === null) {
        status.textContent = "这个壳不支持 canvas 2D";
      }
      paint();

      return {
        el: root,
        paint,
        destroy() {
          sim.active = false;
          stopLoop();
          window.removeEventListener("resize", onResize);
          document.removeEventListener("visibilitychange", onVisibility);
          watchers.delete(paint);
          root.remove();
        },
      };
    }

    let graphPage = null;
    let graphKeyHandler = null;

    function closeGraphPage() {
      if (graphPage === null) return;
      if (graphKeyHandler !== null) document.removeEventListener("keydown", graphKeyHandler);
      graphPage.manager.destroy();
      graphPage.el.remove();
      graphPage = null;
      graphKeyHandler = null;
    }

    function openGraphPage() {
      if (graphPage !== null) return;
      const el = document.createElement("div");
      el.className = "cyre-overlay cyre-overlay--graph";
      el.setAttribute("role", "dialog");
      el.setAttribute("aria-label", "昔涟 · 记忆星图");

      const head = document.createElement("div");
      head.className = "cyre-overlay-head";
      const mark = document.createElement("span");
      mark.className = "cyre-mark";
      mark.textContent = "✦";
      const title = document.createElement("span");
      title.className = "cyre-overlay-title";
      title.textContent = "记忆星图";
      const close = document.createElement("button");
      close.type = "button";
      close.className = "cyre-close";
      close.setAttribute("aria-label", "关闭");
      close.textContent = "✕";
      close.addEventListener("click", () => closeGraphPage());
      head.append(mark, title, close);

      const manager = createGraphManager();
      el.append(head, manager.el);
      document.body.appendChild(el);
      graphPage = { el, manager };

      graphKeyHandler = (event) => {
        if (event.key === "Escape") closeGraphPage();
      };
      document.addEventListener("keydown", graphKeyHandler);

      // 打开时拉一次（不强制重读）；之后要最新数据点「刷新」。
      void loadGraph(false).then(() => manager.paint());
    }

    // ---------------------------------------------------------------------
    // 世界书管理器：只有索引（条目名 + 分类 + 字数），正文留在宿主那边。
    // 抓取 / 重载 / 清空三个动作都走 POST，宿主做完回一份新索引。
    // ---------------------------------------------------------------------
    function createWorldbookManager() {
      const root = document.createElement("div");
      root.className = "cyre-manager";
      // 这一页只放「干什么」：库有多大、什么时候抓的、三个动作。
      // 抓到的条目与原文都留在磁盘上，不往面板里铺——想看就点「打开文件位置」。
      root.innerHTML = [
        '<div class="cyre-manager-scroll">',
        '<div class="cyre-row">',
        '<span class="cyre-manager-status" data-role="wstatus"></span>',
        "</div>",
        '<p class="cyre-hint" data-role="wmeta"></p>',
        '<div class="cyre-row">',
        '<button type="button" class="cyre-btn cyre-primary" data-role="wb-fetch">从官方 wiki 抓取 / 更新</button>',
        '<button type="button" class="cyre-btn" data-role="wb-reveal">打开文件位置</button>',
        '<button type="button" class="cyre-btn" data-role="wb-clear">清空</button>',
        "</div>",
        '<p class="cyre-hint">库本身不进提示词，只挂一行索引；正文要等模型调用 cyrene_worldbook_search 时才会取几条回来。想翻原文就点「打开文件位置」——那是磁盘上的一份 json，交给你自己的编辑器看。</p>',
        "</div>",
      ].join("");

      const pick = (role) => root.querySelector('[data-role="' + role + '"]');
      const status = pick("wstatus");
      const meta = pick("wmeta");
      const fetchButton = pick("wb-fetch");
      const revealButton = pick("wb-reveal");
      const clearButton = pick("wb-clear");

      function setStatus(text, tone) {
        status.textContent = text;
        if (tone) status.setAttribute("data-tone", tone);
        else status.removeAttribute("data-tone");
      }

      function errorText(error) {
        if (error && error.code === "fetch-failed") return "抓取失败：" + (error.message || "接口没回数据");
        if (error && error.code === "no-worldbook") return "还没有世界书文件，先抓取一次";
        if (error && error.code === "no-route") return "宿主半还是旧版（缺这条路由）：先重载插件行（或重启 DSH），再试一次";
        if (error && error.code === "not-found") return "这条路由没找到：宿主半可能还是旧版，重载插件行后再试";
        return (error && error.message) ? error.message : "操作失败";
      }

      function paint() {
        const version = worldbookBook.version === "" ? "（版本未知）" : "v" + worldbookBook.version;
        const fetched = worldbookBook.fetchedAt === "" ? "" : "　抓取于 " + worldbookBook.fetchedAt.slice(0, 10);
        meta.textContent = worldbookBook.count === 0
          ? "还没有资料库（抓一次约 3 MB，几秒钟）" + (worldbookBook.path === "" ? "" : "　" + worldbookBook.path)
          : version + "　" + worldbookBook.count + " 条　" + worldbookBook.characters.length + " 位角色" + fetched
            + (worldbookBook.path === "" ? "" : "　" + worldbookBook.path);
        if (worldbookBook.error && worldbookBook.error !== "") setStatus(String(worldbookBook.error), "error");
      }

      fetchButton.addEventListener("click", () => {
        fetchButton.disabled = true;
        setStatus("抓取中…（官方接口约 3 MB，几秒钟）", "");
        void postWorldbook("fetch")
          .then(() => {
            setStatus("抓好了：" + worldbookBook.count + " 条", "ok");
            paint();
          })
          .catch((error) => setStatus(errorText(error), "error"))
          .finally(() => {
            fetchButton.disabled = false;
          });
      });

      revealButton.addEventListener("click", () => {
        revealButton.disabled = true;
        setStatus("叫文件管理器…", "");
        void revealWorldbookFile()
          .then((value) => {
            if (value && value.opened === true) {
              setStatus("已在文件管理器里打开", "ok");
              return;
            }
            setStatus("没打开文件管理器，文件在这儿：" + (value && value.path ? value.path : worldbookBook.path), "");
          })
          .catch((error) => setStatus(errorText(error), "error"))
          .finally(() => {
            revealButton.disabled = false;
          });
      });

      clearButton.addEventListener("click", () => {
        const ok = typeof window.confirm === "function"
          ? window.confirm("清空世界书？删的是那份 json，人格、记忆、主题设定都不动。")
          : true;
        if (!ok) return;
        clearButton.disabled = true;
        void postWorldbook("clear")
          .then(() => {
            setStatus("已清空", "ok");
            paint();
          })
          .catch((error) => setStatus(errorText(error), "error"))
          .finally(() => {
            clearButton.disabled = false;
          });
      });

      const paintWatcher = () => paint();
      watchers.add(paintWatcher);
      queueMicrotask(paint);

      return {
        el: root,
        paint,
        destroy: () => {
          watchers.delete(paintWatcher);
          root.remove();
        },
      };
    }

    let worldbookPage = null;
    let worldbookKeyHandler = null;

    function closeWorldbookManager() {
      if (worldbookPage === null) return;
      if (worldbookKeyHandler !== null) document.removeEventListener("keydown", worldbookKeyHandler);
      worldbookPage.manager.destroy();
      worldbookPage.el.remove();
      worldbookPage = null;
      worldbookKeyHandler = null;
    }

    function openWorldbookManager() {
      if (worldbookPage !== null) return;
      const el = document.createElement("div");
      el.className = "cyre-overlay cyre-overlay--wide";
      el.setAttribute("role", "dialog");
      el.setAttribute("aria-label", "昔涟 · 世界书");

      const head = document.createElement("div");
      head.className = "cyre-overlay-head";
      const mark = document.createElement("span");
      mark.className = "cyre-mark";
      mark.textContent = "✦";
      const title = document.createElement("span");
      title.className = "cyre-overlay-title";
      title.textContent = "世界书";
      const close = document.createElement("button");
      close.type = "button";
      close.className = "cyre-close";
      close.setAttribute("aria-label", "关闭");
      close.textContent = "✕";
      close.addEventListener("click", () => closeWorldbookManager());
      head.append(mark, title, close);

      const manager = createWorldbookManager();
      el.append(head, manager.el);
      document.body.appendChild(el);
      worldbookPage = { el, manager };
      void loadWorldbook().then(() => manager.paint());

      worldbookKeyHandler = (event) => {
        if (event.key === "Escape") closeWorldbookManager();
      };
      document.addEventListener("keydown", worldbookKeyHandler);
    }

    // ---------------------------------------------------------------------
    // 浮动面板
    // ---------------------------------------------------------------------
    let panel = null;
    let panelKeyHandler = null;

    function closePanel() {
      if (panel === null) return;
      if (panelKeyHandler !== null) document.removeEventListener("keydown", panelKeyHandler);
      panel.editor.destroy();
      panel.el.remove();
      panel = null;
      panelKeyHandler = null;
    }

    function openPanel() {
      if (panel !== null) {
        const area = panel.el.querySelector("textarea");
        if (area !== null) area.focus();
        return;
      }
      const el = document.createElement("div");
      el.className = "cyre-overlay";
      el.setAttribute("role", "dialog");
      el.setAttribute("aria-label", "昔涟 · 人格设定");

      const head = document.createElement("div");
      head.className = "cyre-overlay-head";
      const mark = document.createElement("span");
      mark.className = "cyre-mark";
      mark.textContent = "✦";
      const title = document.createElement("span");
      title.className = "cyre-overlay-title";
      title.textContent = "昔涟 · 人格设定";
      const close = document.createElement("button");
      close.type = "button";
      close.className = "cyre-close";
      close.setAttribute("aria-label", "关闭");
      close.textContent = "✕";
      close.addEventListener("click", () => closePanel());
      head.append(mark, title, close);

      const editor = createEditor();
      el.append(head, editor.el);
      document.body.appendChild(el);
      panel = { el, editor };

      panelKeyHandler = (event) => {
        if (event.key === "Escape") closePanel();
      };
      document.addEventListener("keydown", panelKeyHandler);
    }

    // ---------------------------------------------------------------------
    // 槽位组件
    // ---------------------------------------------------------------------
    function createComponents() {
      let react = null;
      try {
        react = require("react");
      } catch (error) {
        log("warn", "React 不可用，侧边栏入口已跳过（主题与设置页之外的能力不受影响）", error);
        return null;
      }
      const h = react.createElement;
      /** 朗读播放器（整个页面共用一份，新的朗读会停掉上一条）。 */
      let speakAudio = null;
      let speakAudioUrl = null;
      const stopSpeakAudio = () => {
        if (speakAudio !== null) {
          try { speakAudio.pause(); } catch { /* 已停止 */ }
          speakAudio = null;
        }
        if (speakAudioUrl !== null) {
          try { URL.revokeObjectURL(speakAudioUrl); } catch { /* 忽略 */ }
          speakAudioUrl = null;
        }
      };

      /** 侧边栏底部、设置按钮旁边的入口；ownerProps 只有 { wide }。 */
      function CyreneAction(props) {
        const wide = !props || props.wide !== false;
        return h("button", {
          type: "button",
          className: "cyre-navbtn",
          title: "昔涟 · 人格设定",
          "aria-label": "昔涟 · 人格设定",
          onClick: () => openPanel(),
        }, h("span", { className: "cyre-mark" }, "✦"), wide ? h("span", null, "昔涟") : null);
      }

      /** 会话头部的黄金裔委托徽章：当前谁在干活（5 秒轮询，空则隐藏）。 */
      function CyreneDelegation() {
        const [members, setMembers] = react.useState([]);
        react.useEffect(() => {
          let alive = true;
          const tick = async () => {
            try {
              const res = await fetch("/cyrene/delegation", { cache: "no-store" });
              const body = await res.json();
              if (alive) setMembers(body && body.value && Array.isArray(body.value.members) ? body.value.members : []);
            } catch {
              // 委托状态是旁路，失败静默
            }
          };
          void tick();
          if (typeof setInterval !== "function") return () => { alive = false; };
          const timer = setInterval(tick, 5000);
          if (timer && typeof timer.unref === "function") timer.unref();
          return () => {
            alive = false;
            clearInterval(timer);
          };
        }, []);
        if (!Array.isArray(members) || members.length === 0) return null;
        return h("div", { className: "cyre-delegation-badge", title: "黄金裔委托" },
          members.slice(0, 3).map((member) => h("span", {
            key: member.name,
            className: "cyre-delegation-chip",
          },
            member.avatar ? h("img", { src: member.avatar, alt: member.name, className: "cyre-delegation-chip-img" }) : null,
            h("span", { className: "cyre-delegation-chip-text" }, member.name + "·" + (member.description || "执行中")),
          )),
        );
      }

      /** 从当前页面 URL 里尽力取会话 id（DSH 前端把会话放在 /chat/<id>）。 */
      function currentSessionId() {
        try {
          const params = new URLSearchParams(location.search);
          const fromQuery = params.get("session") || params.get("sessionId");
          if (fromQuery) return fromQuery;
          const match = String(location.pathname || "").match(/\/(?:chat|session|s)\/([A-Za-z0-9_-]+)/);
          return match ? match[1] : "";
        } catch {
          return "";
        }
      }

      /** 会话头部的模式切换（Work / Chat / Code / Learn，来自宿主 preset）。 */
      function CyreneMode() {
        const [presets, setPresets] = react.useState([]);
        const [current, setCurrent] = react.useState("");
        const [note, setNote] = react.useState("");
        react.useEffect(() => {
          let alive = true;
          fetch("/cyrene/mode", { cache: "no-store" })
            .then((res) => res.json())
            .then((body) => {
              if (!alive) return;
              const rows = body && body.value && Array.isArray(body.value.presets) ? body.value.presets : [];
              setPresets(rows.filter((row) => row.id && row.broken !== true));
            })
            .catch(() => {});
          return () => { alive = false; };
        }, []);
        if (!Array.isArray(presets) || presets.length === 0) return null;
        const pick = async (id) => {
          setNote("切换中…");
          try {
            const res = await fetch("/cyrene/mode", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ preset: id, sessionId: currentSessionId() }),
            });
            const body = await res.json();
            if (body && body.ok === true) {
              setCurrent(id);
              setNote("已切换（新会话生效）");
            } else {
              setNote((body && body.error && body.error.message) || "切换失败（会话已开始？）");
            }
          } catch {
            setNote("切换失败");
          }
        };
        return h("div", { className: "cyre-mode-switch", title: note || "切换会话模式" },
          presets.slice(0, 5).map((preset) => h("button", {
            key: preset.id,
            type: "button",
            className: "cyre-mode-btn" + (preset.id === current ? " is-active" : ""),
            onClick: () => pick(preset.id),
          }, preset.name || preset.id)),
        );
      }

      /** 设置页里的同一份编辑器。 */
      function CyreneSettings() {
        const host = react.useRef(null);
        const [, bump] = react.useState(0);
        // 版本号要等第一份状态回来才有，所以跟别的块一样订阅一次刷新。
        react.useEffect(() => {
          const refresh = () => bump((n) => n + 1);
          watchers.add(refresh);
          return () => watchers.delete(refresh);
        }, []);
        react.useEffect(() => {
          const editor = createEditor();
          host.current.appendChild(editor.el);
          return () => editor.destroy();
        }, []);
        const version = state.pluginVersion;
        return h("div", { className: "cyre-page" },
          h("div", { className: "cyre-page-head" },
            h("h2", { className: "cyre-page-title" }, "✦ 昔涟 · 人格与主题"),
            version === ""
              ? null
              : h("span", {
                className: "cyre-ver",
                "data-role": "version",
                title: "插件版本：package.json 里的 version（重装才会换）",
              }, "v" + version)),
          h("p", { className: "cyre-page-lead" }, "这里写下的设定就是昔涟的人格底稿：每一次新对话都会以这段口吻回答。改完点保存即可，不必重载插件。"),
          h("div", { ref: host }));
      }

      /**
       * 新会话欢迎页：把内置那条动态鱼换成昔涟的形象，并自带一句艺术字欢迎语。
       * 槽位 conversation.hero.brand.mark 是单占位、官方包不占，兜底才是鱼；
       * 我们占位后就由这里渲染（形象字节走宿主半的 /cyrene/hero）。
       * 欢迎语末尾若是音符（♪ ♫ 🎵 🎶）就单独拆一个 span，让它自己轻轻晃。
       */
      function CyreneHero() {
        const [, bump] = react.useState(0);
        const [broken, setBroken] = react.useState(false);
        react.useEffect(() => {
          const refresh = () => bump((n) => n + 1);
          watchers.add(refresh);
          return () => watchers.delete(refresh);
        }, []);
        const title = state.heroTitle === "" ? HERO_TITLE_FALLBACK : state.heroTitle;
        const parts = /^(.*?)([\u266A\u266B\u{1F3B5}\u{1F3B6}])$/u.exec(title);
        const text = parts === null ? title : parts[1];
        const note = parts === null ? "" : parts[2];
        return h("span", { className: "cyre-hero" },
          broken || state.heroReady === false ? null : h("img", {
            className: "cyre-hero-mark",
            src: new URL(HERO_PATH, document.baseURI).href,
            alt: "",
            draggable: false,
            onError: () => setBroken(true),
          }),
          h("span", { className: "cyre-hero-title" },
            h("span", { className: "cyre-hero-title-text" }, text),
            note === "" ? null : h("span", { className: "cyre-hero-note" }, note)),
          );
      }

      /**
       * 一条已完成的助手消息旁的朗读按钮。
       * 槽位只给 messageId，正文从会话快照的 nodes 里取；合成走宿主 /cyrene/tts。
       */
      function CyreneSpeak(props) {
        const [, bump] = react.useState(0);
        const [note, setNote] = react.useState("");
        const [pending, setPending] = react.useState(false);
        react.useEffect(() => {
          const refresh = () => bump((n) => n + 1);
          watchers.add(refresh);
          return () => watchers.delete(refresh);
        }, []);
        const selectNodes = react.useCallback((snapshot) => snapshot.nodes, []);
        const nodes = props.useSession(selectNodes);
        if (state.tts?.enabled !== true || state.tts?.engine === undefined || state.tts?.engine === "off") return null;
        const node = Array.isArray(nodes)
          ? nodes.find((item) => item !== null && item.kind === "assistant" && item.messageId === props.messageId)
          : null;
        const text = node !== null && node !== undefined && Array.isArray(node.blocks)
          ? node.blocks.filter((block) => block.kind === "text").map((block) => block.text).join("\n\n").trim()
          : "";
        if (text === "") return null;
        const speak = async () => {
          if (pending) return;
          setPending(true);
          setNote("正在合成…");
          try {
            const response = await fetch(new URL("cyrene/tts", document.baseURI), {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ text }),
            });
            if (!response.ok) {
              const body = await response.json().catch(() => null);
              throw new Error(body?.error?.message || ("HTTP " + response.status));
            }
            const blob = await response.blob();
            stopSpeakAudio();
            speakAudioUrl = URL.createObjectURL(blob);
            speakAudio = new Audio(speakAudioUrl);
            speakAudio.onended = () => {
              setNote("");
              stopSpeakAudio();
            };
            await speakAudio.play();
            setNote("");
          } catch (error) {
            setNote(error?.message ?? "朗读失败");
          } finally {
            setPending(false);
          }
        };
        return h("button", {
          type: "button",
          className: "cyre-speak-btn",
          title: note || "朗读这条回复",
          disabled: pending,
          onClick: () => { void speak(); },
        }, "朗读");
      }

      return { CyreneAction, CyreneSettings, CyreneHero, CyreneDelegation, CyreneMode, CyreneSpeak };
    }

    // ---------------------------------------------------------------------
    // 入口
    // ---------------------------------------------------------------------
    function apply(ctx) {
      hostCtx = ctx;

      // 样式表：随插件卸载自动移除。
      ctx.effect(() => {
        const tag = document.createElement("style");
        tag.setAttribute("data-plugin-css", PACKAGE_ID);
        tag.textContent = CSS;
        document.head.appendChild(tag);
        return () => tag.remove();
      }, PACKAGE_ID + ": stylesheet");

      // body 作用域：卸载时还原（含主题开关属性）。
      ctx.effect(() => {
        document.body.setAttribute(BODY_ATTR, "");
        return () => {
          document.body.removeAttribute(BODY_ATTR);
          document.body.removeAttribute(SKIN_ATTR);
        };
      }, PACKAGE_ID + ": body scope");

      // 客户端 loader 会把没有 data-plugin 的 <style> 盖上本插件 id，
      // 卸载时会连带删掉别的插件的运行时样式；把不属于本包的标记摘掉。
      ctx.effect(() => () => {
        const claimed = document.querySelectorAll('style[data-plugin="' + PACKAGE_ID + '"]:not([data-plugin-css])');
        for (const tag of claimed) tag.removeAttribute("data-plugin");
      }, PACKAGE_ID + ": release styles claimed by the loader");

      // 页面重新可见 / 重新获得焦点时，从宿主同步一次：外部或其他窗口改过的
      // 设定不必刷新页面就能对上；有未保存的编辑时跳过，免得盖掉正在写的内容。
      // 背景清单也一起重扫：往 Background/ 里新丢一张图，切回来就看得见。
      ctx.effect(() => {
        const resync = () => {
          if (document.visibilityState === "hidden") return;
          if (pendingEdits.size > 0) return;
          void load(true);
          void loadBackgrounds();
        };
        document.addEventListener("visibilitychange", resync);
        window.addEventListener("focus", resync);
        return () => {
          document.removeEventListener("visibilitychange", resync);
          window.removeEventListener("focus", resync);
        };
      }, PACKAGE_ID + ": resync on focus");

      // 背景层：body 上挂一层（z-index:-1、pointer-events:none，不参与布局也不接指针），
      // 开机就把清单读回来；卸载时把层和轮换定时器一起收走。
      // 深浅色和背景图**不绑定**：切外观不重铺背景，换背景也不动外观。
      ctx.effect(() => {
        ensureBackgroundLayer();
        void loadBackgrounds();
        return () => {
          stopRotation();
          if (backgroundLayer !== null) backgroundLayer.el.remove();
          backgroundLayer = null;
          backgroundAnchor = null;
          backgroundItems = [];
        };
      }, PACKAGE_ID + ": background layer");

      // 桌宠：开关一变就挂/卸；关掉时连 PIXI 的 WebGL 上下文一起销毁。
      // 轮询用 setTimeout 链而不是 setInterval：页面隐藏时能真的停掉，
      // 不会留一个每 5 秒醒一次的定时器。
      ctx.effect(() => {
        const refresh = () => syncPet();
        watchers.add(refresh);
        syncPet();
        return () => {
          watchers.delete(refresh);
          destroyPet();
        };
      }, PACKAGE_ID + ": live2d pet");

      // 活页面取证：开机抓一份，之后每 5 秒在内容变化时抓一份。
      // 只在主题开着的时候跑；setInterval 在 node 里 unref，免得拖住测试进程。
      ctx.effect(() => {
        const tick = () => {
          if (state.theme !== true) return;
          void pushReport(false);
        };
        void pushReport(true);
        if (typeof setInterval !== "function") return () => {};
        reportTimer = setInterval(tick, REPORT_INTERVAL_MS);
        if (reportTimer && typeof reportTimer.unref === "function") reportTimer.unref();
        return () => {
          if (reportTimer !== null) clearInterval(reportTimer);
          reportTimer = null;
        };
      }, PACKAGE_ID + ": dom report");

      // 子智能体下拉的头像增强：DSH 自带的 CatalogDropdown 只显示文字，
      // 这里用 MutationObserver 在它的行里补一个角色头像（插件自带，不需要改 DSH）。
      if (typeof MutationObserver === "function" && typeof document !== "undefined" && document.body) {
        const CHARACTER_NAMES = ["白厄", "阿格莱雅", "万敌", "丹恒", "刻律德菈", "海瑟音", "缇宝", "赛飞儿", "遐蝶", "那刻夏", "长夜月", "风堇"];
        let scanQueued = false;
        const scan = () => {
          scanQueued = false;
          const rows = document.querySelectorAll('[role="treeitem"][aria-label]');
          for (const row of rows) {
            if (row.getAttribute("data-cyrene-avatar") === "1") continue;
            const label = row.getAttribute("aria-label") ?? "";
            const name = CHARACTER_NAMES.find((candidate) => label.startsWith(candidate));
            if (name === undefined) continue;
            row.setAttribute("data-cyrene-avatar", "1");
            const img = document.createElement("img");
            img.src = "/cyrene/character/" + encodeURIComponent(name);
            img.alt = "";
            img.className = "cyrene-subagent-avatar";
            img.style.cssText = "width:18px;height:18px;border-radius:50%;object-fit:cover;flex:none;margin-right:4px";
            const clickarea = row.querySelector('[class*="clickarea"]');
            const content = row.querySelector('[class*="content"]');
            if (clickarea !== null) clickarea.insertBefore(img, content ?? null);
            else row.prepend(img);
          }
        };
        const queue = () => {
          if (scanQueued) return;
          scanQueued = true;
          const raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame : (fn) => setTimeout(fn, 16);
          raf(scan);
        };
        const observer = new MutationObserver(queue);
        observer.observe(document.body, { childList: true, subtree: true });
        scan();
        ctx.effect(() => () => {
          observer.disconnect();
        });
      }

      const components = createComponents();
      if (components !== null) {
        // 槽位注册的失败必须留在自己这一层。single 槽不允许同优先级重复注册，抛出去会被
        // 算到「声明这个槽位的宿主入口」头上——在 DSH Desktop 上就是整个客户端入口激活失败、
        // GUI 起不来（issue #1）。所以每处 inject 的回调内部单独兜住，只记一条 warn。
        const safeInject = (name, register) => {
          try {
            ctx.slots.inject(name, () => {
              try {
                return register();
              } catch (error) {
                log("warn", `槽位 ${name} 注册失败，跳过（主题其余部分照常）`, error);
                return () => {};
              }
            });
          } catch (error) {
            log("warn", `槽位 ${name} 注入失败，跳过（主题其余部分照常）`, error);
          }
        };

        safeInject(CY_SLOTS.sidebarFooter, () => ctx.slots.register({
          name: CY_SLOTS.sidebarFooter,
          id: "cyrene-persona",
          order: 20,
          label: () => "昔涟",
        }, components.CyreneAction));

        safeInject(CY_SLOTS.settingsSection, () => ctx.slots.register({
          name: CY_SLOTS.settingsSection,
          id: "cyrene-theme",
          order: 30,
          label: () => "昔涟 · 主题",
        }, components.CyreneSettings));

        // 单占位槽位。契约里官方示例只传 { name }，可宿主不一定让这个槽空着：DSH Desktop
        // 的 dsh-desktop-client-ui 就在 priority 0 占了它（内容就是那条鱼）。契约原文是
        // "register at a different priority to shadow it (lowest renders)"，所以用 -1 去盖住
        // p0；槽位真空着时 -1 也是唯一的一个，照常渲染。
        safeInject(CY_SLOTS.heroBrandMark, () => ctx.slots.register({
          name: CY_SLOTS.heroBrandMark,
          priority: -1,
        }, components.CyreneHero));

        safeInject(CY_SLOTS.sessionHeaderActions, () => ctx.slots.register({
          name: CY_SLOTS.sessionHeaderActions,
          id: "cyrene-mode",
          order: 30,
        }, components.CyreneMode));
      safeInject(CY_SLOTS.sessionHeaderActions, () => ctx.slots.register({
          name: CY_SLOTS.sessionHeaderActions,
          id: "cyrene-delegation",
          order: 40,
        }, components.CyreneDelegation));

        // 每条已完成的助手消息旁的朗读按钮（TTS 引擎在设置里选）。
        safeInject(CY_SLOTS.assistantActions, () => ctx.slots.register({
          name: CY_SLOTS.assistantActions,
          id: "cyrene-speak",
          order: 20,
        }, components.CyreneSpeak));
      }

      void load().then(() => {
        applySkin();
        log("info", state.theme ? "昔涟主题已启用" : "昔涟主题已关闭（设置里可重新打开）");
      });
    }

    exports.apply = apply;
    exports.inject = ["slots"];
    /**
     * 纯函数出口：星图的配色 / 尺寸 / 力导向 / 命中 / 搜索都不碰 DOM，
     * 挂在这里给 test/view.graph.spec.mjs 直接断言（运行时不使用）。
     */
    exports.graph = {
      GRAPH_PALETTE,
      GRAPH_EDGE_STYLES,
      GRAPH_EDGE_LENGTH,
      graphClamp01,
      graphHash,
      graphRgba,
      graphNodePalette,
      graphNodeRadius,
      graphNodeBrightness,
      graphEdgeStyle,
      graphSeedPositions,
      graphStep,
      graphLayout,
      graphMatches,
      graphHitTest,
    };
    return module.exports;
  },
});
