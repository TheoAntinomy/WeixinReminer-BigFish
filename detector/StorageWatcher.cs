using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using Microsoft.Win32;

// Activity hints only. FileInfo reads mtime/size; no database is opened or decrypted.
public static class StorageWatcher
{
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    static readonly object gate = new object();
    static readonly Dictionary<string, FileSystemWatcher> watchers = new Dictionary<string, FileSystemWatcher>(StringComparer.OrdinalIgnoreCase);
    static readonly HashSet<string> failed = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    static readonly HashSet<string> targets = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    static readonly HashSet<string> active = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    struct Stamp { public long Time, Size; }
    static readonly Dictionary<string, Stamp> metadata = new Dictionary<string, Stamp>(StringComparer.OrdinalIgnoreCase);
    static readonly Regex MessageFile = new Regex(@"^(?:MSG\d+|message_\d+)\.db(?:-wal)?$", RegexOptions.IgnoreCase);
    static DateTime lastEmit, lastRefresh, lastScan;
    static bool enabled, pending, notifications, suppressForeground;
    // Default is to notify even while WeChat is foreground. Suppression is opt-in only.
    public static void SetSuppressForeground(bool value) { lock (gate) suppressForeground = value; }
    static string[] explicitDirectories;
    static long eventChanges, metadataChanges, foregroundSuppressed, coalesced, emitted, errors;
    static Action<string, int> callback;
    public static int WatcherCount { get { lock (gate) return watchers.Count; } }
    // UTC time of the last coalesced message-store write; used only to corroborate a
    // taskbar flash, never as a trigger on its own.
    public static DateTime LastActivity { get; private set; }
    public static bool IsMessageFile(string name) { return MessageFile.IsMatch(name ?? ""); }
    // Anonymous diagnostics only: never include account names or file paths.
    public static string StatusFields()
    {
        lock (gate) return "\"storageWatchCount\":" + watchers.Count
            + ",\"storagePathCount\":" + targets.Count + ",\"storageFileCount\":" + metadata.Count
            + ",\"storageActivePathCount\":" + active.Count
            + ",\"storagePolling\":" + (enabled ? "true" : "false")
            + ",\"storageEventChangeCount\":" + eventChanges + ",\"storageMetadataChangeCount\":" + metadataChanges
            + ",\"storageForegroundSuppressedCount\":" + foregroundSuppressed
            + ",\"storageCoalescedCount\":" + coalesced + ",\"storageEmitCount\":" + emitted
            + ",\"storageErrorCount\":" + errors + ",\"storagePending\":" + (pending ? "true" : "false");
    }
    static bool WechatForeground()
    {
        try
        {
            uint pid; GetWindowThreadProcessId(GetForegroundWindow(), out pid);
            using (Process process = Process.GetProcessById((int)pid))
                return process.ProcessName.Equals("WeChat", StringComparison.OrdinalIgnoreCase) || process.ProcessName.Equals("Weixin", StringComparison.OrdinalIgnoreCase);
        }
        catch { return false; }
    }
    public static void Init(Action<string, int> onMessage, bool isEnabled)
    {
        InitForDirectories(onMessage, isEnabled, null, true);
    }
    // Explicit isolated directories also allow real write->callback regression tests without touching WeChat.
    public static void InitForDirectories(Action<string, int> onMessage, bool isEnabled, string[] directories, bool useNotifications)
    {
        Stop();
        lock (gate)
        {
            callback = onMessage; enabled = isEnabled; notifications = useNotifications;
            explicitDirectories = directories;
            pending = false; eventChanges = metadataChanges = foregroundSuppressed = coalesced = emitted = errors = 0;
            lastEmit = lastRefresh = lastScan = DateTime.MinValue;
            if (enabled) { Refresh(); Scan(true); }
        }
    }
    static void Record(string directory, bool fromEvent)
    {
        active.Add(directory);
        if (fromEvent) eventChanges++; else metadataChanges++;
        if (suppressForeground && WechatForeground()) { foregroundSuppressed++; return; }
        if (pending) coalesced++;
        pending = true;
    }
    static void Changed(object sender, FileSystemEventArgs args)
    {
        if (!IsMessageFile(Path.GetFileName(args.FullPath))) return;
        lock (gate)
        {
            var watcher = (FileSystemWatcher)sender;
            FileSystemWatcher current;
            if (!enabled || !watchers.TryGetValue(watcher.Path, out current) || current != watcher) return;
            Record(watcher.Path, true);
        }
    }
    static IEnumerable<string> Roots()
    {
        var roots = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        string documents = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
        roots.Add(Path.Combine(documents, "WeChat Files"));
        roots.Add(Path.Combine(documents, "xwechat_files"));
        try
        {
            using (RegistryKey key = Registry.CurrentUser.OpenSubKey(@"Software\Tencent\WeChat"))
            {
                string configured = key == null ? null : key.GetValue("FileSavePath") as string;
                if (!String.IsNullOrEmpty(configured) && Directory.Exists(configured))
                {
                    roots.Add(Path.Combine(configured, "WeChat Files"));
                    roots.Add(Path.Combine(configured, "xwechat_files"));
                    string last = Path.GetFileName(configured.TrimEnd(Path.DirectorySeparatorChar));
                    if (last.Equals("WeChat Files", StringComparison.OrdinalIgnoreCase) || last.Equals("xwechat_files", StringComparison.OrdinalIgnoreCase)) roots.Add(configured);
                }
            }
        }
        catch { errors++; }
        return roots;
    }
    static void Refresh()
    {
        lastRefresh = DateTime.UtcNow;
        var discovered = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (explicitDirectories != null)
        {
            foreach (string directory in explicitDirectories)
                if (Directory.Exists(directory)) discovered.Add(Path.GetFullPath(directory));
        }
        else foreach (string root in Roots())
        {
            if (!Directory.Exists(root)) continue;
            try
            {
                int inspected = 0;
                foreach (string account in Directory.EnumerateDirectories(root))
                {
                    if (++inspected > 50 || discovered.Count >= 16) break;
                    foreach (string relative in new string[] { @"Msg\Multi", @"db_storage\message" })
                    {
                        string target = Path.Combine(account, relative);
                        if (Directory.Exists(target) && discovered.Count < 16) discovered.Add(target);
                    }
                }
            }
            catch { errors++; }
        }
        foreach (string directory in new List<string>(watchers.Keys))
        {
            if (!discovered.Contains(directory) || failed.Contains(directory))
            { watchers[directory].Dispose(); watchers.Remove(directory); }
        }
        failed.Clear();
        targets.Clear();
        foreach (string directory in discovered)
        {
            targets.Add(directory);
            if (!notifications || watchers.ContainsKey(directory)) continue;
            FileSystemWatcher watcher = null;
            try
            {
                watcher = new FileSystemWatcher(directory, "*.db*");
                watcher.NotifyFilter = NotifyFilters.LastWrite | NotifyFilters.Size | NotifyFilters.FileName;
                watcher.Changed += Changed; watcher.Created += Changed; watcher.Renamed += Changed;
                watcher.Error += delegate(object sender, ErrorEventArgs args)
                { lock (gate) { if (enabled) { errors++; failed.Add(((FileSystemWatcher)sender).Path); } } };
                watchers.Add(directory, watcher);
                watcher.EnableRaisingEvents = true;
            }
            catch { errors++; watchers.Remove(directory); if (watcher != null) watcher.Dispose(); }
        }
    }
    static void Scan(bool baseline)
    {
        lastScan = DateTime.UtcNow;
        var present = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (string directory in targets)
        {
            try
            {
                foreach (string path in Directory.EnumerateFiles(directory, "*.db*"))
                {
                    if (!IsMessageFile(Path.GetFileName(path))) continue;
                    try
                    {
                        var info = new FileInfo(path);
                        Stamp stamp = new Stamp { Time = info.LastWriteTimeUtc.Ticks, Size = info.Length }, before;
                        present.Add(path);
                        bool changed = !metadata.TryGetValue(path, out before) || before.Time != stamp.Time || before.Size != stamp.Size;
                        metadata[path] = stamp;
                        if (!baseline && changed) Record(directory, false);
                    }
                    catch { errors++; }
                }
            }
            catch { errors++; }
        }
        foreach (string path in new List<string>(metadata.Keys)) if (!present.Contains(path)) metadata.Remove(path);
    }
    public static void Poll()
    {
        Action<string, int> notify = null;
        lock (gate)
        {
            if (!enabled) return;
            DateTime now = DateTime.UtcNow;
            if ((now - lastRefresh).TotalSeconds >= 15) Refresh();
            // Reconcile event metadata before emission so the fallback does not replay the same write.
            if (pending || (now - lastScan).TotalMilliseconds >= 750) Scan(false);
            if (!pending) return;
            // Baseline initial metadata instead of discarding all writes in the first eight seconds.
            // Keep trailing activity queued during the cooldown (do not silently drop it).
            if ((now - lastEmit).TotalMilliseconds < 3500) return;
            pending = false;
            if (suppressForeground && WechatForeground()) { foregroundSuppressed++; return; }
            lastEmit = now; emitted++; notify = callback;
            LastActivity = now;
        }
        if (notify != null) notify("message-storage-write", -1);
    }
    public static void Stop()
    {
        lock (gate)
        {
            enabled = false;
            foreach (FileSystemWatcher watcher in watchers.Values) watcher.Dispose();
            watchers.Clear(); failed.Clear(); targets.Clear(); active.Clear(); metadata.Clear(); pending = false;
        }
    }
}
