using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using Accessibility;

// WeChat 3.x exposes its self-drawn conversation list through MSAA, even when UIA is empty.
// Only conversation title and dedicated unread badge fields are used. Preview/body text is skipped.
public static class AccessibleIncomingWatcher
{
    [DllImport("oleacc.dll")]
    static extern int AccessibleObjectFromWindow(IntPtr hwnd, uint objectId, ref Guid iid,
        [MarshalAs(UnmanagedType.Interface)] out object accessible);
    [DllImport("oleacc.dll")]
    static extern int AccessibleChildren(IAccessible parent, int start, int count,
        [Out, MarshalAs(UnmanagedType.LPArray, SizeParamIndex = 2)] object[] children, out int obtained);
    static readonly IncomingPolicy policy = new IncomingPolicy();
    static Action<string, int, string> callback;
    static int nodes;
    static IAccessible cachedSessions;
    static long cachedWindow;
    static DateTime lastDiscovery = DateTime.MinValue;
    static DateTime lastScan = DateTime.MinValue;
    static bool available;
    public static int SessionCount { get; private set; }
    public static int BadgeCount { get; private set; }
    public static int MatchedRows { get; private set; }
    public static int BadgeMax { get; private set; }
    public static bool Available { get { return available; } }
    public static void Init(Action<string, int, string> onIncoming) { callback = onIncoming; }
    static int Role(IAccessible item) { try { return Convert.ToInt32(item.get_accRole(0)); } catch { return 0; } }
    static List<IAccessible> Children(IAccessible item)
    {
        var result = new List<IAccessible>();
        try
        {
            int count = Math.Min(120, item.accChildCount);
            if (count <= 0) return result;
            object[] values = new object[count]; int obtained;
            AccessibleChildren(item, 0, count, values, out obtained);
            for (int i = 0; i < obtained; i++) { var child = values[i] as IAccessible; if (child != null) result.Add(child); }
        }
        catch { }
        return result;
    }
    static IAccessible Root(IntPtr handle)
    {
        try
        {
            Guid iid = new Guid("618736e0-3c3d-11cf-810c-00aa00389b71"); object raw;
            if (AccessibleObjectFromWindow(handle, unchecked((uint)-4), ref iid, out raw) != 0) return null;
            return raw as IAccessible;
        }
        catch { return null; }
    }
    // Locate a list of conversation rows. A chat transcript list is below a separate branch;
    // it is never traversed once the first list of LISTITEM children is selected.
    static IAccessible FindSessions(IAccessible item, int depth)
    {
        if (depth > 13 || ++nodes > 800) return null;
        var children = Children(item);
        if (Role(item) == 33)
        {
            foreach (IAccessible child in children) if (Role(child) == 34) return item;
        }
        foreach (IAccessible child in children)
        {
            IAccessible found = FindSessions(child, depth + 1);
            if (found != null) return found;
        }
        return null;
    }
    static void Row(IAccessible row, string scope, DateTime now)
    {
        // Two shapes are verified on WeChat 3.9.12.55:
        //   LISTITEM -> client -> [avatar-button, client -> [client -> title, badge, time; preview]]
        //   LISTITEM -> client -> [avatar-button, client -> [client -> title, [label], badge, time; preview], client]
        // Only the title plus dedicated badge containers are inspected; the preview branch is never read.
        var first = Children(row);
        if (first.Count != 1) return;
        var frame = Children(first[0]);
        if (frame.Count < 2) return;
        IAccessible avatar = null;
        IAccessible content = null;
        var extras = new List<IAccessible>();
        foreach (IAccessible child in frame)
        {
            int childRole = Role(child);
            if (avatar == null && childRole == 43) { avatar = child; continue; }
            if (content == null && childRole == 16) { content = child; continue; }
            extras.Add(child);
        }
        if (avatar == null || content == null) return;
        var contentKids = Children(content);
        if (contentKids.Count < 1 || Role(contentKids[0]) != 16) return;
        var header = Children(contentKids[0]);
        if (header.Count < 2 || Role(header[0]) != 41) return;
        string sender;
        try { sender = IncomingPolicy.SafeSender(header[0].get_accName(0)); } catch { return; }
        if (sender == null) return;
        MatchedRows++;
        // The badge container is one of the header children after the title. Skip a time
        // label but keep muted/draft/at-me labels in the scan; only pure counts match.
        int count = 0;
        int candidate;
        for (int i = 1; i < header.Count; i++)
        {
            string label;
            try { label = header[i].get_accName(0); } catch { label = null; }
            if (IsTimeLabel(label)) continue;
            if (ReadBadge(header[i], 0, out candidate) && candidate > count) count = candidate;
        }
        // Some builds paint the unread badge over the avatar or in a row-level container.
        foreach (IAccessible avatarChild in Children(avatar))
            if (ReadBadge(avatarChild, 1, out candidate) && candidate > count) count = candidate;
        foreach (IAccessible extra in extras)
            if (ReadBadge(extra, 0, out candidate) && candidate > count) count = candidate;
        if (count > 0) { BadgeCount++; if (count > BadgeMax) BadgeMax = count; }
        // Empty dedicated badge container is a known zero unread baseline.
        string key = scope + ":session:" + sender;
        if (policy.ObserveSession(key, count, now) && callback != null && count > 0)
            callback("session-unread-increase", count, sender);
    }
    static bool IsTimeLabel(string name)
    {
        if (String.IsNullOrEmpty(name)) return false;
        string text = name.Trim();
        return text.IndexOf(':') >= 0 || text.IndexOf('/') >= 0
            || text.StartsWith("\u6628\u5929") || text.StartsWith("\u524d\u5929")
            || text.StartsWith("\u661f\u671f") || text.StartsWith("\u5468")
            || text.Contains("\u6708");
    }
    static bool ReadBadge(IAccessible item, int depth, out int count)
    {
        count = 0;
        if (depth > 3) return false;
        // A badge text/static/client may expose the number as its name or value.
        try { if (IncomingPolicy.TryBadge(item.get_accName(0), out count)) return true; } catch { }
        try { if (IncomingPolicy.TryBadge(item.get_accValue(0), out count)) return true; } catch { }
        foreach (IAccessible child in Children(item)) if (ReadBadge(child, depth + 1, out count)) return true;
        count = 0; return false;
    }
    public static void PollMain(IntPtr handle)
    {
        DateTime now = DateTime.UtcNow;
        if ((now - lastScan).TotalMilliseconds < 600) return;
        lastScan = now;
        SessionCount = BadgeCount = MatchedRows = BadgeMax = nodes = 0;
        if (cachedSessions == null || cachedWindow != handle.ToInt64() || (now - lastDiscovery).TotalSeconds >= 10)
        {
            IAccessible root = Root(handle);
            available = root != null;
            if (root == null) { cachedSessions = null; return; }
            cachedSessions = FindSessions(root, 0);
            cachedWindow = handle.ToInt64();
            lastDiscovery = now;
        }
        if (cachedSessions == null) return;
        foreach (IAccessible row in Children(cachedSessions))
        {
            if (Role(row) != 34) continue;
            SessionCount++;
            Row(row, handle.ToInt64().ToString(), now);
        }
        // The first complete scan only builds baselines; a later first sighting of a
        // row that already carries unread is treated as a new message.
        if (SessionCount > 0) policy.EndBaseline();
    }
    public static string StatusFields()
    {
        return "\"incomingOnly\":true,\"msaaAvailable\":" + (available ? "true" : "false")
            + ",\"sessionCount\":" + SessionCount + ",\"sessionRowMatched\":" + MatchedRows
            + ",\"sessionUnreadBadgeCount\":" + BadgeCount + ",\"sessionBadgeMax\":" + BadgeMax
            + ",\"sessionIncomingCount\":" + policy.ConfirmedCount + ",\"sessionNewRowIncoming\":" + policy.NewRowConfirmed;
    }
}
