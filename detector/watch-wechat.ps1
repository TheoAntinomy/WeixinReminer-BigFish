[CmdletBinding()]
param([switch]$ProbeOnly, [int]$ProbeSeconds = 0, [int]$ParentProcessId = 0, [switch]$DisableStorageHints)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$source = @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class WechatWatcher
{
    const uint ALERT = 2, OUTOFCONTEXT = 0, SKIPOWN = 2;
    const uint NAMECHANGE = 0x800C;
    const uint TIMER = 0x0113;
    const int FLASH = 0x8006, WM_QUIT = 0x0012;
    delegate void WinEventProc(IntPtr h, uint e, IntPtr w, int o, int c, uint t, uint tm);
    delegate IntPtr WndProc(IntPtr h, uint m, IntPtr w, IntPtr l);
    delegate bool EnumProc(IntPtr h, IntPtr p);
    [StructLayout(LayoutKind.Sequential)]
    struct MSG { public IntPtr hwnd; public uint message; public UIntPtr wParam; public IntPtr lParam; public uint time; public int x, y; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct WNDCLASSEX
    {
        public uint cbSize, style; public WndProc lpfnWndProc;
        public int cbClsExtra, cbWndExtra;
        public IntPtr hInstance, hIcon, hCursor, hbrBackground;
        public string lpszMenuName, lpszClassName; public IntPtr hIconSm;
    }
    [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint a, uint b, IntPtr m, WinEventProc cb, uint p, uint t, uint f);
    [DllImport("user32.dll")] static extern bool UnhookWinEvent(IntPtr h);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr p);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern ushort RegisterClassEx(ref WNDCLASSEX wc);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateWindowEx(uint ex, string cls, string title, uint style, int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr inst, IntPtr param);
    [DllImport("user32.dll")] static extern bool DestroyWindow(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr DefWindowProc(IntPtr h, uint m, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] static extern IntPtr DispatchMessage(ref MSG m);
    [DllImport("user32.dll")] static extern bool TranslateMessage(ref MSG m);
    [DllImport("user32.dll")] static extern int GetMessage(out MSG m, IntPtr h, uint a, uint b);
    [DllImport("user32.dll")] static extern UIntPtr SetTimer(IntPtr h, UIntPtr id, uint ms, IntPtr cb);
    [DllImport("user32.dll")] static extern bool KillTimer(IntPtr h, UIntPtr id);
    [DllImport("user32.dll")] static extern bool RegisterShellHookWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool DeregisterShellHookWindow(IntPtr h);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern uint RegisterWindowMessage(string s);
    [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string s);
    [DllImport("user32.dll")] static extern bool PostThreadMessage(uint id, uint msg, IntPtr w, IntPtr l);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    static readonly object gate = new object();
    static readonly Dictionary<string, DateTime> seen = new Dictionary<string, DateTime>();
    static readonly Dictionary<long, int> unread = new Dictionary<long, int>();
    static readonly WinEventProc alertCallback = OnAlert;
    static readonly WinEventProc nameCallback = OnName;
    static readonly WndProc windowCallback = WindowProc;
    static IntPtr alertHook, nameHook, window;
    static uint shellMessage, threadId;
    static int parentPid;
    static bool shellHook;
    static DateTime lastStatus = DateTime.MinValue;
    static string previousStatus = "";

    static string ProcessName(IntPtr handle)
    {
        try { uint pid; GetWindowThreadProcessId(handle, out pid); using (Process p = Process.GetProcessById((int)pid)) return p.ProcessName; }
        catch { return ""; }
    }
    static bool IsWechat(string name) { return name.Equals("WeChat", StringComparison.OrdinalIgnoreCase) || name.Equals("Weixin", StringComparison.OrdinalIgnoreCase); }
    static void Emit(string type, string fields)
    {
        lock (gate) { Console.WriteLine("{\"type\":\"" + type + "\"," + fields + "}"); Console.Out.Flush(); }
    }
    static void Error(string code) { Emit("error", "\"code\":\"" + code + "\""); }
    static readonly IncomingPolicy incomingPolicy = new IncomingPolicy();
    static long rejectedActivity, alertActivity, flashActivity, storageActivity, trayActivity, nameActivity;
    static long flashIncoming;
    static DateTime lastFlashEmit = DateTime.MinValue;
    static DateTime lastIncomingEmit = DateTime.MinValue;
    static long dedupedIncoming;
    static bool diagnosticsOnly;
    static void Incoming(string source, int count, string sender)
    {
        if (diagnosticsOnly) return;
        // Session and flash paths can both see one arrival (e.g. right after the list
        // refreshes); keep one popup per burst across all sources.
        if ((DateTime.UtcNow - lastIncomingEmit).TotalSeconds < 5) { dedupedIncoming++; return; }
        lastIncomingEmit = DateTime.UtcNow;
        string safe = IncomingPolicy.SafeSender(sender);
        string senderField = safe == null ? "" : ",\"sender\":\"" + JsonEscape(safe) + "\"";
        Emit("message", "\"incoming\":true,\"source\":\"" + source + "\",\"count\":" + count + senderField);
    }
    static string JsonEscape(string value)
    {
        return value.Replace("\\", "\\\\").Replace("\"", "\\\"");
    }
    static void Signal(string source, IntPtr handle)
    {
        // Alerts/flash/storage activity are wake-up hints, never incoming evidence on their own.
        if (!IsWechat(ProcessName(handle))) return;
        rejectedActivity++;
        if (source == "shell-flash")
        {
            flashActivity++;
            // The tray window's MSAA list is frozen, so fall back to a taskbar flash
            // corroborated by a recent message-store write. Sending from this PC writes
            // to the store but does not flash, which keeps self-sent messages quiet.
            IntPtr main = mainWindow != IntPtr.Zero ? mainWindow : handle;
            double age = (DateTime.UtcNow - StorageWatcher.LastActivity).TotalSeconds;
            if (!IsWindowVisible(main) && age >= 0 && age < 30 && (DateTime.UtcNow - lastFlashEmit).TotalSeconds > 3)
            {
                lastFlashEmit = DateTime.UtcNow;
                flashIncoming++;
                Incoming("flash-with-storage", 1, null);
            }
        }
        else if (source == "win-event-alert") alertActivity++;
        PollUnread(handle);
        PollMainWindow();
    }
    static void TrayMessage(string source, int count)
    {
        if (source == "tray-unread-increase" && count > 0) Incoming(source, count, null);
        else
        {
            rejectedActivity++;
            if (source == "message-storage-write") storageActivity++;
            else trayActivity++;
            PollMainWindow();
        }
    }
    static void OnAlert(IntPtr h, uint e, IntPtr w, int o, int c, uint t, uint tm) { Signal("win-event-alert", w); }
    static void OnName(IntPtr h, uint e, IntPtr w, int o, int c, uint t, uint tm)
    {
        if (o == 0 && c == 0 && IsWechat(ProcessName(w))) { nameActivity++; PollUnread(w); }
    }
    static void PollUnread(IntPtr handle)
    {
        // Only the fixed main-window class, and only accept exact app + numeric count.
        // Never output a window title or inspect conversation windows.
        StringBuilder cls = new StringBuilder(128);
        GetClassName(handle, cls, cls.Capacity);
        if (cls.ToString() != "WeChatMainWndForPC" && cls.ToString() != "mmui::MainWindow") return;
        AccessibleIncomingWatcher.PollMain(handle);
        StringBuilder title = new StringBuilder(80);
        GetWindowText(handle, title, title.Capacity);
        int count;
        if (!TryUnread(title.ToString(), out count)) return;
        if (incomingPolicy.ObserveUnread("main:" + handle.ToInt64(), count, DateTime.UtcNow)) Incoming("main-unread-increase", count, null);
    }
    static IntPtr mainWindow;
    static DateTime lastMainPoll = DateTime.MinValue;
    static void PollMainWindow()
    {
        // Poll the main window about twice per second instead of waiting for the slower
        // status snapshot, so a badge that disappears quickly can still be observed.
        // This only speeds up sampling; MSAA unread evidence alone can emit.
        DateTime now = DateTime.UtcNow;
        if ((now - lastMainPoll).TotalMilliseconds < 450) return;
        lastMainPoll = now;
        if (mainWindow != IntPtr.Zero)
        {
            StringBuilder cachedClass = new StringBuilder(128);
            GetClassName(mainWindow, cachedClass, cachedClass.Capacity);
            string cachedName = cachedClass.ToString();
            if (IsWindow(mainWindow) && (cachedName == "WeChatMainWndForPC" || cachedName == "mmui::MainWindow"))
            {
                PollUnread(mainWindow);
                return;
            }
            mainWindow = IntPtr.Zero;
        }
        EnumWindows(delegate(IntPtr h, IntPtr p)
        {
            StringBuilder cls = new StringBuilder(128);
            GetClassName(h, cls, cls.Capacity);
            if (cls.ToString() == "WeChatMainWndForPC" || cls.ToString() == "mmui::MainWindow") { mainWindow = h; return false; }
            return true;
        }, IntPtr.Zero);
        if (mainWindow != IntPtr.Zero) { PollUnread(mainWindow); }
    }
    public static bool TryUnread(string title, out int count)
    {
        count = 0;
        if (title == "\u5fae\u4fe1" || title == "WeChat" || title == "Weixin") return true;
        var match = System.Text.RegularExpressions.Regex.Match(title, @"^(?:\u5fae\u4fe1|WeChat|Weixin)\s*[\(\uFF08\[]\s*(\d+)\+?\s*[\)\uFF09\]]$", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
        return match.Success && Int32.TryParse(match.Groups[1].Value, out count);
    }
    static int ProcessCount()
    {
        int result = 0;
        foreach (string name in new string[] { "WeChat", "Weixin" })
        {
            Process[] processes = Process.GetProcessesByName(name);
            result += processes.Length;
            foreach (Process process in processes) process.Dispose();
        }
        return result;
    }
    static string StatusFields()
    {
        int windows = 0;
        EnumWindows(delegate(IntPtr h, IntPtr p) { if (IsWechat(ProcessName(h))) { windows++; PollUnread(h); } return true; }, IntPtr.Zero);
        return "\"processCount\":" + ProcessCount() + ",\"windowCount\":" + windows
            + ",\"shellHook\":" + (shellHook ? "true" : "false")
            + ",\"winEventHook\":" + (alertHook != IntPtr.Zero ? "true" : "false")
            + ",\"unreadHook\":" + (nameHook != IntPtr.Zero ? "true" : "false")
            + ",\"trayCount\":" + TrayWatcher.IconCount
            + ",\"trayVisible\":" + (TrayWatcher.Visible ? "true" : "false")
            + ",\"uiaAvailable\":" + (TrayWatcher.Available ? "true" : "false")
            + ",\"unconfirmedActivityCount\":" + rejectedActivity
            + ",\"alertActivity\":" + alertActivity + ",\"flashActivity\":" + flashActivity
            + ",\"storageActivity\":" + storageActivity + ",\"trayActivity\":" + trayActivity
            + ",\"nameActivity\":" + nameActivity + ",\"flashIncomingCount\":" + flashIncoming
            + ",\"dedupedIncomingCount\":" + dedupedIncoming
            + "," + AccessibleIncomingWatcher.StatusFields()
            + "," + StorageWatcher.StatusFields();
    }
    static void PollStatus(bool force)
    {
        if (!force && (DateTime.UtcNow - lastStatus).TotalMilliseconds < 2000) return;
        lastStatus = DateTime.UtcNow;
        string fields = StatusFields();
        if (force || fields != previousStatus) { Emit(force ? "ready" : "status", fields); previousStatus = fields; }
    }
    static IntPtr WindowProc(IntPtr handle, uint message, IntPtr w, IntPtr l)
    {
        try
        {
            if (message == shellMessage && unchecked((uint)w.ToInt64()) == FLASH) Signal("shell-flash", l);
            if (message == TIMER)
            {
                bool parentGone = false;
                if (parentPid > 0) { try { using (Process p = Process.GetProcessById(parentPid)) parentGone = p.HasExited; } catch { parentGone = true; } }
                if (parentGone) { PostThreadMessage(threadId, WM_QUIT, IntPtr.Zero, IntPtr.Zero); return IntPtr.Zero; }
                PollMainWindow();
                StorageWatcher.Poll();
                TrayWatcher.Poll();
                PollStatus(false);
            }
        }
        catch { /* A destroyed window/process must not kill the message pump. */ }
        return DefWindowProc(handle, message, w, l);
    }
    public static void Probe(int seconds, bool storageEnabled)
    {
        diagnosticsOnly = true;
        AccessibleIncomingWatcher.Init(Incoming);
        StorageWatcher.Init(TrayMessage, storageEnabled);
        TrayWatcher.Init(TrayMessage);
        TrayWatcher.Poll();
        Emit("probe", StatusFields());
        DateTime until = DateTime.UtcNow.AddSeconds(Math.Min(seconds, 60));
        while (DateTime.UtcNow < until)
        {
            StorageWatcher.Poll();
            TrayWatcher.Poll();
            PollStatus(false);
            Thread.Sleep(240);
        }
        if (seconds > 0) Emit("probe", StatusFields());
        StorageWatcher.Stop();
    }
    public static void Run(int parent, bool storageEnabled)
    {
        parentPid = parent;
        threadId = GetCurrentThreadId();
        shellMessage = RegisterWindowMessage("SHELLHOOK");
        // Set the DPI context before creating any HWND, so UIA and pixels agree.
        TrayWatcher.Init(TrayMessage);
        AccessibleIncomingWatcher.Init(Incoming);
        WNDCLASSEX wc = new WNDCLASSEX();
        wc.cbSize = (uint)Marshal.SizeOf(typeof(WNDCLASSEX));
        wc.lpfnWndProc = windowCallback;
        wc.hInstance = GetModuleHandle(null);
        wc.lpszClassName = "WeixinFishReminderWatchWindow";
        if (RegisterClassEx(ref wc) == 0) { Error("WINDOW_CLASS"); return; }
        window = CreateWindowEx(0, wc.lpszClassName, "", 0, 0, 0, 0, 0, IntPtr.Zero, IntPtr.Zero, wc.hInstance, IntPtr.Zero);
        if (window == IntPtr.Zero) { Error("HIDDEN_WINDOW"); return; }
        try
        {
            StorageWatcher.Init(TrayMessage, storageEnabled);
            shellHook = RegisterShellHookWindow(window);
            alertHook = SetWinEventHook(ALERT, ALERT, IntPtr.Zero, alertCallback, 0, 0, OUTOFCONTEXT | SKIPOWN);
            nameHook = SetWinEventHook(NAMECHANGE, NAMECHANGE, IntPtr.Zero, nameCallback, 0, 0, OUTOFCONTEXT | SKIPOWN);
            if (SetTimer(window, new UIntPtr(1), 240, IntPtr.Zero) == UIntPtr.Zero) { Error("TIMER"); return; }
            TrayWatcher.Poll();
            PollStatus(true);
            Console.CancelKeyPress += delegate(object sender, ConsoleCancelEventArgs e) { e.Cancel = true; PostThreadMessage(threadId, WM_QUIT, IntPtr.Zero, IntPtr.Zero); };
            MSG message; int result;
            while ((result = GetMessage(out message, IntPtr.Zero, 0, 0)) > 0) { TranslateMessage(ref message); DispatchMessage(ref message); }
            if (result < 0) Error("GET_MESSAGE");
        }
        finally
        {
            StorageWatcher.Stop();
            KillTimer(window, new UIntPtr(1));
            if (shellHook) DeregisterShellHookWindow(window);
            if (alertHook != IntPtr.Zero) UnhookWinEvent(alertHook);
            if (nameHook != IntPtr.Zero) UnhookWinEvent(nameHook);
            DestroyWindow(window);
            Emit("stopped", "\"source\":\"clean-exit\"");
        }
    }
}
'@
try {
    Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,WindowsBase,System.Drawing,Accessibility
    $references = @('System.dll', [System.Windows.Automation.AutomationElement].Assembly.Location,
        [System.Windows.Automation.ControlType].Assembly.Location, [System.Windows.Rect].Assembly.Location,
        [System.Drawing.Bitmap].Assembly.Location, [Accessibility.IAccessible].Assembly.Location) | Select-Object -Unique
    $traySource = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'TrayWatcher.cs'), [System.Text.Encoding]::UTF8)
    # PowerShell 5 Add-Type accepts one source string: place all imports first.
    $storageSource = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'StorageWatcher.cs'), [System.Text.Encoding]::UTF8)
    $policySource = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'IncomingPolicy.cs'), [System.Text.Encoding]::UTF8)
    $accessibleSource = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'AccessibleIncomingWatcher.cs'), [System.Text.Encoding]::UTF8)
    $imports = "using System.Drawing;`nusing System.Text.RegularExpressions;`nusing System.Windows.Automation;`nusing System.IO;`nusing Microsoft.Win32;`nusing Accessibility;`n"
    $combinedSource = $imports + $source
    foreach ($unit in @($traySource, $storageSource, $policySource, $accessibleSource)) { $combinedSource += "`n" + [regex]::Replace($unit, '(?m)^using [^;]+;\r?\n', '') }
    Add-Type -TypeDefinition $combinedSource -Language CSharp -ReferencedAssemblies $references -ErrorAction Stop
    if ($ProbeOnly) { [WechatWatcher]::Probe([Math]::Max(0, [Math]::Min(60, $ProbeSeconds)), -not $DisableStorageHints) }
    else { [WechatWatcher]::Run($ParentProcessId, -not $DisableStorageHints) }
} catch {
    [Console]::Error.WriteLine($_.Exception.ToString())
    [Console]::Out.WriteLine('{"type":"error","source":"startup","code":"COMPILE_OR_STARTUP"}')
    exit 1
}
