using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;

// Only positive unread evidence can become a user-facing incoming event.
// File writes, focus, animation, alert and generic flash are deliberately not evidence.
public sealed class IncomingPolicy
{
    readonly Dictionary<string, int> unread = new Dictionary<string, int>();
    readonly Dictionary<string, DateTime> emitted = new Dictionary<string, DateTime>();
    bool baselineDone;
    public int ConfirmedCount { get; private set; }
    public int NewRowConfirmed { get; private set; }
    public void EndBaseline() { baselineDone = true; }
    bool Suppressed(string key, DateTime now)
    {
        DateTime last;
        // Suppress two representations of the same unread transition within a short burst.
        if (emitted.TryGetValue(key, out last) && (now - last).TotalMilliseconds < 1200) return true;
        emitted[key] = now;
        return false;
    }
    public bool ObserveUnread(string key, int count, DateTime now)
    {
        if (String.IsNullOrEmpty(key) || count < 0) return false;
        int previous;
        bool known = unread.TryGetValue(key, out previous);
        unread[key] = count;
        if (!known || count <= previous) return false;
        if (Suppressed(key, now)) return false;
        ConfirmedCount++;
        return true;
    }
    // Conversation rows need one extra rule: a chat that was not in the visible
    // list before can appear already carrying unread (the list reorders on arrival).
    // After the first full scan, such a first sighting is treated as a new message.
    public bool ObserveSession(string key, int count, DateTime now)
    {
        if (String.IsNullOrEmpty(key) || count < 0) return false;
        int previous;
        bool known = unread.TryGetValue(key, out previous);
        unread[key] = count;
        if (!known)
        {
            if (!baselineDone || count <= 0) return false;
            if (Suppressed(key, now)) return false;
            NewRowConfirmed++;
            ConfirmedCount++;
            return true;
        }
        if (count <= previous) return false;
        if (Suppressed(key, now)) return false;
        ConfirmedCount++;
        return true;
    }
    public bool ObserveStorageActivity() { return false; }
    public bool ObserveUnconfirmedSignal(string source) { return false; }
    public static string SafeSender(string value)
    {
        if (String.IsNullOrWhiteSpace(value)) return null;
        string name = value.Trim();
        if (name.Length > 64 || name.IndexOfAny(new char[] {'\r','\n','\t','\0'}) >= 0) return null;
        foreach (char ch in name) if (Char.IsControl(ch) || ch == '\u202E' || ch == '\u202D' || (ch >= '\u2066' && ch <= '\u2069')) return null;
        // Never treat a whole combined row/notification body as a sender.
        if (Regex.IsMatch(name, @"(?:\d+\s*(?:条|则)\s*(?:新消息|未读)|\[\d+\s*条\])")) return null;
        if (name == "微信" || name == "WeChat" || name == "Weixin") return null;
        return name;
    }
    public static bool TryBadge(string value, out int count)
    {
        count = 0;
        if (String.IsNullOrWhiteSpace(value)) return false;
        var match = Regex.Match(value.Trim(), @"^(?:(\d{1,5})\+?|(\d{1,5})\s*(?:条|则)\s*(?:(?:未读|新消息))?|未读\s*(\d{1,5}))$");
        if (!match.Success) return false;
        for (int i = 1; i < match.Groups.Count; i++) if (match.Groups[i].Success) return Int32.TryParse(match.Groups[i].Value, out count);
        return false;
    }
}
