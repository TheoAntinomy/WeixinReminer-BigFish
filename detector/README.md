# Windows 微信新消息检测器

Electron 启动：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File detector/watch-wechat.ps1 -ParentProcessId <Electron PID>
```

标准输出每行 NDJSON。`ready/status` 的顶层字段包括 `processCount`、`windowCount`、`shellHook`、`winEventHook`、`unreadHook`、`trayCount`、`trayVisible`、`uiaAvailable`、`storageWatchCount`。存储诊断还包括 `storagePathCount`、`storageFileCount`、`storageActivePathCount`、`storagePolling`、`storageEventChangeCount`、`storageMetadataChangeCount`、`storageForegroundSuppressedCount`、`storageCoalescedCount`、`storageEmitCount`、`storageErrorCount`、`storagePending`，均为本次启动的匿名计数/布尔值，不输出账号或路径。状态每两秒检查，有变化才输出。`message.source` 包括 `win-event-alert`、`shell-flash`、`main-unread-increase`、`tray-unread-increase`、`tray-icon-blink`、`message-storage-write`；可选 `count` 只为数字、不含正文。`error.code` 是错误码，`stopped` 表示清理退出。

检测器不会读微信进程内存、聊天数据库或聊天正文，不改微信文件。未读补充仅对已知微信主窗口类读取短标题，且只接受「微信」「WeChat」或「微信(数字)」等严格格式；对话窗口不处理，不输出或记录任何标题。托盘 UIA 只在系统通知区读取标识与数字，不读取聊天界面。

## 探测与测试

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File detector/watch-wechat.ps1 -ProbeOnly
powershell.exe -NoProfile -ExecutionPolicy Bypass -File detector/tests/smoke.ps1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File detector/tests/tray-pattern.ps1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File detector/tests/tray-probe.ps1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File detector/tests/storage-pattern.ps1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File detector/tests/storage-callback.ps1
```

Probe 只输出计数和能力布尔值；不会输出联系人、聊天内容、窗口标题或托盘名称。Probe 的 hook 字段为 false 属于正常，因为该模式不注册长期监听。

Smoke 检查编译、ready 字段、shell hook、Electron 父进程退出后的自动清理。Pattern 用合成像素数组测试 A-B-A-B-A 去抖与重置，不代表已验证真实微信消息。父进程检查以 240ms 定时器进行；UIA/系统 API 极慢或卡住时也可能延后。

## 非注入实现及局限

- 文件写入提示：通过 `FileSystemWatcher` 订阅消息目录下严格命名的 `.db` / `.db-wal` 文件变化，并每约 750ms 轮询 `FileInfo.LastWriteTimeUtc/Length` 作为 fallback（与通知不互相依赖），**不打开、读取、解密文件内容**。用注册表配置或默认路径定位目录，不记录账号目录名；本机 `FileSavePath` 指向的根目录自动组合 `WeChat Files/<account>/Msg/Multi`。首次仅建立元数据基线，不再丢弃启动前 8 秒的真实变化。默认微信在前台也发此提示；仅调用 C# `SetSuppressForeground(true)` 才启用前台抑制（默认 false）；3.5 秒内合并但保留尾部待发提示，不静默丢弃。事件在回调前同步元数据，避免轮询重复回放同一写入。同步、历史归档等也可能误报，主界面显示「可能有新消息」。可用 `-DisableStorageHints` 关闭。目录失效或 watcher 错误后每 15 秒刷新重建，watcher 失败仍可轮询。`storage-callback.ps1` 在唯一临时目录内真实创建/追加合成文件，分别验证通知路径、禁用通知的纯轮询、启动立即提醒和冷却尾部提醒；不触碰微信文件。`-ProbeOnly -ProbeSeconds N` 现在也持续轮询并输出匿名变化计数（最多 60 秒）；仍需真实收消息实测。
- `EVENT_SYSTEM_ALERT`，按进程名 WeChat/Weixin 过滤。
- 自己的隐藏顶层窗口注册 `HSHELL_FLASH`，不是劫持其他程序的控制台窗口。
- 主窗口未读数字：`EVENT_OBJECT_NAMECHANGE` 加两秒补充查询；微信版本若不把未读数放在窗口标题中，这条路径无效。
- 托盘数字：仅在版本将数字暴露给可访问性接口时有效。
- 托盘闪烁：定位通知区中微信图标，排除任务栏应用按钮；检查所属窗口仍可见，然后每约 240ms 在内存采样中心最多 20×20 像素。出现 A-B-A-B-A 才提醒，一轮闪烁只报一次，稳定约 3 秒后重置。不会保存截图或扫描整屏。

微信可不发系统事件、未读数也可能不变。图标折叠、窗口遮挡、锁屏、远程桌面和权限差异会影响可用性。无法保证每条消息各触发一次，尤其已有未读消息持续闪烁时。闪烁帧差阈值目前是启发式，仍需要真实收消息验证。动态图标变化也可能误报。

本机微信文件版本 `3.9.12.55`（ProductVersion `3.9.12.1000`）；集成测试成功注册 native hooks，检测到一个微信进程、25 个窗口。修复任务栏按钮误判后最近托盘 probe 为 `trayCount=0`、`trayVisible=false`，未确认可见托盘路径。消息文件目录已自动定位并建立 `storageWatchCount=1` 个监听；没有打开数据库内容。
