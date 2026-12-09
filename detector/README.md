# Windows 微信 incoming-only 检测器

## 原则

**消息文件写入不能区分收发，因此不再独立触发提醒。** 自己发消息、后台归档、普通窗口闪烁、通用 WinEvent alert、图标动画都不是“收到新消息”的充分证据。它们只唤醒或辅助检查；检测器只在观察到明确未读数字增加时发 `message`。

不注入微信、不读进程内存、不打开或解密聊天数据库。MSAA 路径只读会话列表专门的标题和未读角标，不读取消息预览/聊天正文；绝不从组合行文本猜发件人。

## NDJSON 接口

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File detector/watch-wechat.ps1 -ParentProcessId <Electron PID>
```

- `ready/status`：匿名计数、hook/能力标志；`incomingOnly=true`。
- `message`：必须有 `incoming:true`，`source` 是 `session-unread-increase`、`main-unread-increase` 或 `tray-unread-increase`，带数字 `count`。只有独立会话标题可靠时才包含 `sender`；否则缺省。
- `error.code`：错误码。
- `stopped`：清理完成。

`sender` 仅用于本次界面显示，调用方不得记录到日志。非法控制字符、多行、过长/组合正文等被拒绝。未知发件人不能编造姓名，使用通用“微信有新消息”。

## 微信 3.9 会话列表

本机微信 `3.9.12.55` 的 UIAutomation 主窗口后代数量为 0，但旧式 MSAA (`IAccessible`) 可访问会话列表：`ROLE_SYSTEM_LIST` → `LISTITEM`，行内专门标题、未读角标容器、时间和预览分离。`AccessibleIncomingWatcher` 只处理已验证的结构形状，跳过预览分支与聊天消息列表。

本机实测到两种行形状（12/12 行都匹配）：

```text
LISTITEM -> client -> [头像按钮, client -> [client -> 标题, 角标容器, 时间; 预览]]
LISTITEM -> client -> [头像按钮, client -> [client -> 标题, 免打扰等标签, 角标容器, 时间; 预览], 额外容器]
```

- 角标容器可能为空（已知的 0 未读基线），也可能包含数字文本；程序遍历标题之后的所有 header 子节点，跳过时间标签，读取纯数字名称/值。
- 真实未读时，微信还会在**行级**新增一个 `role=41` 节点，名称就是数字（例如 `1`）；程序同时扫描头像子节点和行级额外容器，因此能读到这个数字。
- 首次完整扫描只建立基线；之后**新出现的行如果自带未读**，按新消息处理（会话列表在收到消息后会重排，旧行可能刚刚进入可见区）。`sessionNewRowIncoming` 统计这条新规则触发了几次。
- **微信把主窗口关到托盘（隐藏）时会冻结会话列表的辅助功能树**：列表时间停在最后一次渲染，新消息从 MSAA 完全看不到。此时改用兜底信号：`shell-flash`（任务栏闪烁）+ 最近 30 秒内有消息库写入；两者同时满足才发 `flash-with-storage`。自己从电脑发消息只写库、不闪烁，因此不会误报。托盘状态读不到标题，sender 为空，界面使用通用文案；把微信最小化到任务栏时列表是实时的，仍可显示发件人。
- 副作用：手动滚动会话列表、把带有旧未读的会话滚进可见区，也可能触发一次提醒；这是为了避免漏掉“列表外会话的新消息”做的取舍。
- `sessionRowMatched` 表示匹配到模板的行数，`sessionUnreadBadgeCount` 表示当前读到数字角标的行数，`sessionBadgeMax` 是其中最大值。这些字段用于区分「结构没匹配」和「没有角标数字」。
- 主窗口每约 450ms 采样一次（`PollMainWindow`），文件写入、ALERT、FLASH 只用来提前触发同一次采样，不会单独产生事件。

首次读取已有未读只建立基线；只有该会话角标数字从 0/旧数增加才提醒，可携带专门标题作为 sender。读掉未读/发送导致预览变化不会触发。其他微信版本若结构不匹配，则该路径停用，而不是退回粗文件活动。

目前本机结构 probe 已确认 MSAA 可达、12 个会话全部匹配、探测时无未读角标；**实际 incoming 后角标的可访问形式仍需真实收消息验证**。窗口最小化、微信虚拟化列表只暴露部分会话、当前会话收到消息后自动已读等都可能导致漏报。严格避免“自己发送也提醒”优先于猜测式提醒。

## 其他来源

- 主窗口标题只接受 `微信` / `WeChat` / `Weixin` 加严格数字格式，未读增加时发通用提醒。
- 托盘可访问性数字增加时发通用提醒。
- MSAA/标题/托盘皆无明确未读证据时**不会发提醒**；因此有漏报风险，不能承诺覆盖每一条 incoming。
- 通知窗口本机 UIA 后代为 0；暂不根据窗口出现或任意 text 节点猜 sender，也不访问 Windows 系统通知数据库。
- 文件系统通知+元数据轮询仅用于活动诊断和唤醒，不读取 DB；`storageEmitCount` 统计内部 activity callback，不等于 user-facing message 数量。`unconfirmedActivityCount` 表示未被当作新消息的粗活动。

## 安全 probe 与回归测试

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File detector/watch-wechat.ps1 -ProbeOnly
powershell.exe -NoProfile -ExecutionPolicy Bypass -File detector/tests/incoming-policy.ps1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File detector/tests/smoke.ps1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File detector/tests/storage-callback.ps1
```

Probe 只报告布尔值及计数，不输出 sender、帐号、窗口标题或聊天正文。正式事件流可能带 sender；请勿把其原始 stdout 全量存日志。

`incoming-policy.ps1` 在唯一合成临时目录真实追加 `MSG0.db-wal`，验证活动能被观察但 outgoing 写入不会产生 popup；并验证初始基线/未读增加、重复/重置、sender安全解析。测试不触碰微信数据库，不代表真实微信角标兼容性已验证。
