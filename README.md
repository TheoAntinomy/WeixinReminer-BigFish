<div align="center">

# 🐳 大肥鱼 · 微信提醒

**微信有动静，大肥鱼来敲门。**

让藏在托盘里的消息，变成右下角的一次挥手。

[![Windows](https://img.shields.io/badge/Windows-10%20%2F%2011-0078D4?style=flat-square)](#-快速开始)
[![Version](https://img.shields.io/badge/version-0.2.0-536DFE?style=flat-square)](package.json)
[![Electron](https://img.shields.io/badge/Electron-透明动画窗口-47848F?style=flat-square)](#-它能做什么)
[![Assets License](https://img.shields.io/badge/素材许可-CC%20BY--NC--SA%204.0-EF9D38?style=flat-square)](#-致谢与素材许可)

[快速开始](#-快速开始) · [使用方式](#-日常使用) · [常见问题](#-常见问题) · [提交反馈](https://github.com/TheoAntinomy/WeixinReminer-BigFish/issues)

<br>

<img src="docs/images/fish-wave.gif" width="290" alt="大肥鱼元气挥手动作预览">
<img src="docs/images/fish-happy.gif" width="290" alt="大肥鱼开心跃动动作预览">

<sub>大肥鱼动作素材预览 · 动画来自 <a href="https://github.com/PC2005-cloud/dsh-pet">PC2005-cloud / dsh-pet</a>，非程序实机录屏。</sub>

</div>

<br>

## ✨ 它能做什么

微信缩进托盘以后，闪烁的图标很容易被忽略。这个小工具会在**确认收到新消息**时，让大肥鱼在屏幕一角的透明窗口里出现，随机做个动作，再淡出收起。

| 功能 | 体验 |
| :--- | :--- |
| 🐳 106 个动作 | 挥手、吃饭、跳舞、碎碎念……完整本地动作库，连续提醒避免重复同一个动作 |
| 🎯 只认收件 | 只有**会话未读数字增加**才会提醒；自己发消息、消息库写入、窗口闪烁都不触发 |
| 💬 会说话的气泡 | 显示 **「（发件人）来找你了」**；取不到可靠姓名时用「有人来找你了 · 微信有新消息」 |
| 🖱️ 随手调整 | 拖动大肥鱼或气泡换位置；滚轮调大肥鱼大小；气泡上滚轮调字号，Ctrl + 滚轮调宽度 |
| 🌗 淡入淡出 | 出现和收起都是渐变，默认 500ms，不会突然闪一下 |
| ⚙️ 外观面板 | 右键大肥鱼 / 气泡，或点气泡上的齿轮，调大小、间距、时长并自动保存 |
| 🪶 不抢焦点 | 继续打字、写代码或浏览网页；鼠标移开时动画区域可穿透 |
| 🔄 跟随微信 | 微信启动后自动连接，微信退出后关闭提醒组件 |
| 🏠 本地运行 | 无需模型、API Key 或机器人账号；无需保持 DSH / AuraBot 开启 |

> 已在微信 Windows `3.9.12.55` 上确认：动画与外观正常、MSAA 可读取 12 个会话行、旧版「自己发消息也弹」的误报已改为严格收件判定。**真实收件时角标的具体可访问形式仍需你在自己的微信上验证一次**，步骤见下方「第一次使用请做这个测试」。

## 🚀 快速开始

### 1. 下载项目

点击仓库右上方 **Code → Download ZIP**，解压到一个固定目录；也可以使用 Git：

```powershell
git clone https://github.com/TheoAntinomy/WeixinReminer-BigFish.git
cd WeixinReminer-BigFish
```

运行环境：**Windows 10 / 11 + Windows PowerShell 5.1 + Electron**。

### 2. 准备 Electron

如果电脑上已经通过 AuraBot 安装过桌宠的 Electron，本项目会自动寻找并复用它，可以直接进入下一步。

其他用户请先安装 [Node.js](https://nodejs.org/)，然后在项目目录执行：

```powershell
npm install --no-save electron
```

只需安装一次。项目已包含所需的 **106 段动画**（约 51.8 MiB），无需再下载完整桌宠素材包。

<details>
<summary>已有本地 Electron？也可以手动指定或复制运行时</summary>

在 PowerShell 中指定可执行文件，然后从同一窗口启动：

```powershell
$env:WEIXIN_REMINDER_ELECTRON = 'D:\Electron\electron.exe'
.\scripts\start.ps1 -Demo
```

若要用于自动启动，请将此环境变量保存为当前用户环境变量，或把运行时放到项目的 `.runtime/electron/`。

本机已安装 AuraBot 桌宠运行时的用户，还可以执行：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/prepare-runtime.ps1
```

脚本会将已有运行时复制到项目的 `.runtime/electron/`，保留 Electron / Chromium 许可，约占数百 MB；不会覆盖已有目录。

</details>

### 3. 先看一眼大肥鱼

双击 **[测试动画.cmd](测试动画.cmd)**。

屏幕一角应淡入一只大肥鱼和测试气泡。若提示找不到 Electron，请先完成上一步。

### 4. 启用随微信启动

双击 **[启用随微信启动.cmd](启用随微信启动.cmd)**，然后正常使用微信。

首次连接会弹出 **「已随微信启动 · 大肥鱼提醒已连接」**。

> 启用会创建当前用户的 Windows 任务计划 `WeixinFishReminder-用户名`。守候程序由 Windows 托管，关闭 DSH 后仍能运行；微信退出后，轻量守候会等待下次启动。任务通过隐藏窗口的启动器运行（Windows 11 的 Windows Terminal 会无视 `-WindowStyle Hidden`），不会在桌面留下终端窗口；守候若被意外结束，最多 5 分钟内会自动恢复。移动项目目录后，请重新运行启用入口。

### 5. 第一次使用请做这个测试

请朋友，或者用你自己的手机，给电脑上的微信发一条消息，**先不要点开那个会话**：

- 应该看到大肥鱼弹出，气泡写着 **「（发件人）来找你了」**；
- 再自己从电脑发一条消息，**不应该**弹出；
- 如果别人发消息没有弹出，请右键托盘里的鱼形图标 → **查看检测状态**，把 `sessionRowMatched`、`sessionUnreadBadgeCount`、`sessionBadgeMax` 三个数字连同微信版本一起反馈。这三个数字能区分「结构没匹配上」和「角标没有暴露给辅助功能」两种情况。

## 🎮 日常使用

| 想做什么 | 操作 |
| :--- | :--- |
| 自动跟随微信启停 | [启用随微信启动.cmd](启用随微信启动.cmd) |
| 只临时运行一次 | [启动提醒.cmd](启动提醒.cmd) |
| 看看随机动作 | [测试动画.cmd](测试动画.cmd)，或双击鱼形托盘图标 |
| 换位置 / 调大小 | 直接拖动大肥鱼或气泡；滚轮调大肥鱼，气泡上滚轮调字号，Ctrl + 滚轮调气泡宽度 |
| 打开外观面板 | 右键大肥鱼 / 气泡，或点气泡右上角的 ⚙；也可以从托盘菜单进入 |
| 暂时安静一下 | 右键鱼形托盘图标 → **暂停提醒** |
| 本次微信运行期间退出提醒 | 托盘菜单 → **退出本次提醒**；下次重开微信恢复 |
| 完全关闭自动启动 | [停用随微信启动.cmd](停用随微信启动.cmd) |
| 检查连接状态 | 托盘菜单 → **查看检测状态**，或运行 [诊断微信.cmd](诊断微信.cmd) |

鱼形托盘图标可能在 Windows 任务栏的 **`^` 隐藏图标区域**。停用入口会删除本项目的任务计划，并停止守候和提醒，不影响微信本身。

## ⚙️ 调成你喜欢的样子

### 外观面板（推荐）

右键大肥鱼或气泡 → **外观和动作**。面板里可以调：

| 项目 | 范围 | 默认 |
| :--- | :--- | :--- |
| 大肥鱼宽度 | 160 ～ 900 px | 360 |
| 信息气泡宽度 | 180 ～ 760 px | 300 |
| 信息文字大小 | 12 ～ 36 px | 16 |
| 气泡与大肥鱼间距 | 0 ～ 100 px | 10 |
| 显示时长 | 3000 ～ 30000 ms | 8500 |
| 淡入 / 淡出时长 | 150 ～ 2000 ms | 500 |

所有调整立即生效，并保存到：

```text
%APPDATA%\weixin-fish-reminder\appearance.json
```

面板下方可以按分类、关键词搜索并点播任意动作；托盘菜单的「全部动作」也能直接点播。

### config.json

`config.json` 提供首次运行的默认值和少量全局选项，修改后重启提醒生效：

```json
{
  "width": 360,
  "margin": 18,
  "durationMs": 8500,
  "cooldownMs": 2500,
  "display": "primary",
  "storageHints": true,
  "bubbleWidth": 300,
  "fontSize": 16,
  "bubbleGap": 10,
  "fadeMs": 500
}
```

| 配置项 | 作用 |
| :--- | :--- |
| `width` / `bubbleWidth` / `fontSize` / `bubbleGap` / `durationMs` / `fadeMs` | 外观默认值；一旦在面板里改过，以 `appearance.json` 为准 |
| `margin` | 默认位置距屏幕工作区边缘的间距 |
| `cooldownMs` | 两条提醒之间的最小间隔，避免连续消息刷屏 |
| `display` | 未拖动过位置时，`primary` 显示在主屏；`cursor` 显示在鼠标所在屏幕 |
| `storageHints` | 是否用消息文件活动**提前触发一次检查**；它本身不会单独产生提醒 |

## 🔎 怎么发现微信有消息

程序只把「未读数字增加」当作收到消息的证据：

1. **会话列表未读角标（主要来源）**：微信 3.9 的 UIAutomation 后代为 0，但旧式 MSAA（`IAccessible`）能读到会话列表。程序只读每一行的**会话标题**和**专门的未读角标容器**，跳过消息预览和聊天正文；某个会话的角标从 0 / 旧数字变大时，发出一次收件事件，并把该行标题作为发件人。
2. **主窗口标题未读数字**：标题从 `微信` 变成 `微信(3)` 这类严格格式时，作为补充来源。
3. **托盘图标未读数字**：图标提示里带未读数字且变大时，作为补充来源（需要图标对辅助功能可见）。

以下信号**只用于提前触发一次检查，本身不会弹鱼**：

- 消息库文件 / WAL 的写入与时间变化；
- 窗口 `FLASH`、`ALERT`、图标闪烁。

因此：

- **自己发消息不会弹**——发消息不会让自己的会话产生未读；
- **读掉未读、切换会话、后台同步也不会弹**；
- 代价是**可能漏报**：免打扰会话只有小红点没有数字、虚拟列表没渲染到的会话、角标没有暴露给辅助功能、或你手速太快在两次采样之间点开了会话，都可能错过。

> **微信关到托盘时，会话列表会停止刷新。** 此时程序改用「任务栏闪烁 + 最近有消息库写入」判断收件：只有微信真的闪了、且 30 秒内消息库有写入，才提醒；电脑自己发消息只写库、不闪烁，所以不会误弹。托盘状态下读不到会话标题，气泡使用通用文案 **「有人来找你了 · 微信有新消息」**；把微信最小化到任务栏时，列表是实时的，可以显示发件人名字。

程序不向微信进程注入代码，不扫描内存，**不打开、不读取、不解密聊天数据库**，也不上传聊天内容。发件人姓名只用于本次气泡显示，会清除控制字符、限制长度，**不写入运行日志**。

## ❓ 常见问题

<details>
<summary><b>自己发消息还会弹出吗？</b></summary>

新版不应该。判定只认「未读数字增加」，自己发消息不会产生未读。

如果你确实看到了，请打开托盘菜单 → **查看检测状态**：

- `sessionIncomingCount` 是否在增长；
- 最近一条 `reminder.log` 里的 `detected` 事件 `source` 是什么。

如果是 `session-unread-increase`，说明微信把那个会话标成了未读（例如手机端刚发完又收到回执），不是程序把「发送」当成了「接收」。

</details>

<details>
<summary><b>别人发消息没有弹出？</b></summary>

先别点开那个会话，右键托盘 → **查看检测状态**，重点看：

- `sessionRowMatched`：能识别出多少个会话行（本机是 12）；
- `sessionUnreadBadgeCount` / `sessionBadgeMax`：当前有没有读到未读数字。

如果 `sessionRowMatched` 正常但 `sessionBadgeMax` 一直是 0，说明这个微信版本没有把角标暴露给 MSAA。这是当前检测方式的能力边界，不是「再点一次就好」的问题；请把三个数字和微信版本发到 [Issues](https://github.com/TheoAntinomy/WeixinReminer-BigFish/issues)。

</details>

<details>
<summary><b>免打扰的群为什么不提醒？</b></summary>

免打扰会话通常只显示一个小红点，没有数字。没有数字就没有「未读增加」的证据，程序会保持安静。这是为了避免重新引入误报而做的取舍。

</details>

<details>
<summary><b>双击后没有看到大肥鱼？</b></summary>

先运行 [测试动画.cmd](测试动画.cmd)，区分动画运行问题和消息检测问题。确认 Electron 已安装、项目目录完整，并查看任务栏 `^` 区域是否已有鱼形图标。

自动启动异常时，重新运行 [启用随微信启动.cmd](启用随微信启动.cmd)。脚本会检查守候心跳，失败会显示错误。请在反馈时附上错误信息。

</details>

<details>
<summary><b>微信退出了，为什么还有一个后台进程？</b></summary>

轻量守候用于发现下一次微信启动；动画窗口和消息检测器会随微信退出。若希望完全停止本项目，请运行 [停用随微信启动.cmd](停用随微信启动.cmd)。

</details>

<details>
<summary><b>在哪里看日志、如何反馈问题？</b></summary>

右键鱼形托盘图标 → **打开日志目录**，或在资源管理器中输入：

```text
%APPDATA%\weixin-fish-reminder
```

- `companion.log`：守候启动、心跳和错误。
- `reminder.log`：检测、提醒及动画播放状态（不含发件人姓名和聊天正文）。
- `instance.json` / `companion-state.json`：当前运行的 PID 与心跳。
- `appearance.json`：外观设置。

提交 [Issue](https://github.com/TheoAntinomy/WeixinReminer-BigFish/issues) 时，请说明 Windows / 微信版本、是否有连接动画、消息到达时微信是否在前台，并附上相关错误片段。分享日志前请自行检查其中的本机路径等个人信息。

</details>

## 🛠️ 开发与测试

```powershell
# 纯逻辑与素材检查（11 项）
node --test test/*.test.js

# 收件策略：合成写入不弹、未读增量才弹、基线/重复/重置、sender 过滤
powershell.exe -NoProfile -ExecutionPolicy Bypass -File detector/tests/incoming-policy.ps1

# 检测器启动、Hook、父进程退出清理
powershell.exe -NoProfile -ExecutionPolicy Bypass -File detector/tests/smoke.ps1

# 用实际 Electron 解码全部 106 个动作，结果写入 smoke-test.json
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/start.ps1 -SmokeTest

# 匿名诊断：只输出计数，不输出姓名/正文
powershell.exe -NoProfile -ExecutionPolicy Bypass -File detector/watch-wechat.ps1 -ProbeOnly -ProbeSeconds 10
```

## 💙 致谢与素材许可

大肥鱼的可爱来自原作者们：

| 内容 | 作者 / 来源 |
| :--- | :--- |
| 动画与原桌宠项目 | [PC2005-cloud / dsh-pet](https://github.com/PC2005-cloud/dsh-pet) |
| 素材包镜像与本机素材来源 | [dsh-aurabot-qq-mods](https://github.com/accomplish07zrh-eng/dsh-aurabot-qq-mods) / AuraBot 已下载素材 |
| 原型「溟月」 | [上善无形](https://space.bilibili.com/4456176) |
| 女仆鲸鱼娘版设计 | [ZipZipPipe](https://space.bilibili.com/4168597) |

动画与形象使用 **[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.zh-hans)**：署名、非商业、相同方式共享。README 中的 GIF 预览也来自原项目，适用相同素材许可。公开分发请保留署名及许可；商用请更换已获商业授权的素材。

完整来源与授权说明见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。素材许可不代表本项目原创代码已获得相同许可；本仓库目前未单独声明原创代码许可证。

大肥鱼为社区二创形象，**并非 DeepSeek 官方形象**。本项目独立实现微信提醒逻辑，与微信官方、DeepSeek 或原作者不存在官方合作关系。

---

<div align="center">

<sub>🐳 愿每条值得注意的消息，都有一只大肥鱼帮你看见。</sub>

</div>