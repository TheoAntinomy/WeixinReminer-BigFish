# 第三方素材署名与许可

## 大肥鱼动画

本项目仅复制了 106 个大肥鱼透明 WebM 动画文件（约 51.8 MiB），并自行实现提醒程序；未复制 AuraBot 的聊天、AI、物理行为或 QQ 模块代码。此程序不表示与原作者或 DeepSeek 官方存在合作或授权背书。

- 动画制作 / 原项目：**PC2005-cloud**，<https://github.com/PC2005-cloud/dsh-pet>
- 本机素材来源：Aurabot 已下载的 `default-animation` 包。
- 素材包镜像项目：<https://github.com/accomplish07zrh-eng/dsh-aurabot-qq-mods>（`pet-pack/`）
- 形象原型「溟月」：B 站 **上善无形**，<https://space.bilibili.com/4456176>
- DeepSeek 版女仆鲸鱼娘设计：B 站 **ZipZipPipe**，<https://space.bilibili.com/4168597>
- 原形象授权声明：<https://www.bilibili.com/opus/1247156596114456581>
- 许可：**Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International（CC BY-NC-SA 4.0，署名—非商业性使用—相同方式共享）**。
- 许可说明：<https://creativecommons.org/licenses/by-nc-sa/4.0/deed.zh-hans>
- 完整许可：<https://creativecommons.org/licenses/by-nc-sa/4.0/legalcode>

运行用 WebM 素材复制后未作修改、裁剪、重编码或去除署名。文件名保持素材包原始编号，中文动作名仅用于选择和显示。选取清单见 `assets/animations.json`。

README 的两张 GIF 动作预览同样来自 PC2005-cloud / dsh-pet，未修改视频内容，保存时仅重命名文件，适用上述素材许可与署名：

- `docs/images/fish-wave.gif`：原文件 `dsh-pet/assets/preview/dianji-huiying-yuanqi-huishou.gif`。
- `docs/images/fish-happy.gif`：原文件 `dsh-pet/assets/preview/dianji-huiying-kaixin-yuedong.gif`。
- 预览来源：<https://github.com/PC2005-cloud/dsh-pet/tree/main/dsh-pet/assets/preview>。

这些图片是动作素材预览，不是本程序的实际运行录屏。

**非商业限制**：不要将这些素材用于商业用途或将其作为可商用资产出售。分发时保留本署名、来源、许可链接与非商业声明。若修改素材并分享，修改部分须按 CC BY-NC-SA 4.0 相同许可发布，并说明改动。计划商业发布时，应先取得相关权利人的单独许可，或换用自己有权商用的素材。

本项目原创程序代码与第三方动画素材应区分对待；任何原创代码许可均不改变第三方素材的限制。大肥鱼为社区二创形象，**并非 DeepSeek 官方形象**。

## Electron

默认只调用本机现成的 Electron 运行时，不修改它，也不将其纳入源代码。若通过脚本复制运行时，须保留运行时目录里的 `LICENSE`、`LICENSES.chromium.html` 等文件。Electron 及其第三方依赖遵循各自许可。
