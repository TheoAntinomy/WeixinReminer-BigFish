using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Windows.Automation;

// Read only the accessible labels and tiny bounds of WeChat's tray icon.
// Nothing is read from WeChat's process memory. No screenshot is persisted.
public static class TrayWatcher
{
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr FindWindow(string className, string windowName);
    [DllImport("user32.dll")]
    static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")]
    static extern bool GetCursorPos(out POINT point);
    [DllImport("user32.dll")]
    static extern IntPtr WindowFromPoint(POINT point);
    [DllImport("user32.dll")]
    static extern IntPtr GetAncestor(IntPtr window, uint flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int GetClassName(IntPtr window, System.Text.StringBuilder name, int count);
    [DllImport("user32.dll")]
    static extern bool IsWindowVisible(IntPtr window);
    [StructLayout(LayoutKind.Sequential)]
    struct POINT { public int X; public int Y; }

    public static int IconCount { get; private set; }
    public static bool Available { get; private set; }
    public static bool Visible { get { return icons.Count > 0; } }
    static readonly Regex WechatName = new Regex(@"^(微信|WeChat|Weixin)(?:$|\s|[\(\[（:：])", RegexOptions.IgnoreCase);
    static readonly Regex Unread = new Regex(@"(?:[\(（\[]\s*(\d+)\s*[\)）\]]|(\d+)\s*(?:条|则|messages?|notifications?|未读))", RegexOptions.IgnoreCase);
    static readonly List<Icon> icons = new List<Icon>();
    static readonly Dictionary<string, BlinkPattern> patterns = new Dictionary<string, BlinkPattern>();
    static Action<string, int> callback;
    static DateTime lastScan = DateTime.MinValue;
    static DateTime lastMessage = DateTime.MinValue;
    static bool running;
    static bool hadCount;
    static int previousCount;
    sealed class Icon { public string Key; public Rectangle Bounds; public IntPtr Root; }

    static bool IsNotificationIcon(AutomationElement element, string rootClass)
    {
        if (rootClass != "Shell_TrayWnd") return true;
        string cls = element.Current.ClassName ?? "";
        if (cls.StartsWith("SystemTray.", StringComparison.Ordinal)) return true;
        AutomationElement node = element;
        for (int depth = 0; depth < 8 && node != null; depth++)
        {
            string ancestorClass = node.Current.ClassName ?? "";
            if (ancestorClass == "TrayNotifyWnd" || ancestorClass == "SysPager") return true;
            if (ancestorClass == "Shell_TrayWnd") break;
            node = TreeWalker.RawViewWalker.GetParent(node);
        }
        return false;
    }

    static bool StillVisible(Icon icon)
    {
        if (!IsWindowVisible(icon.Root)) return false;
        POINT center = new POINT { X = icon.Bounds.X + icon.Bounds.Width / 2, Y = icon.Bounds.Y + icon.Bounds.Height / 2 };
        IntPtr atPoint = WindowFromPoint(center);
        if (atPoint == IntPtr.Zero) return false;
        return GetAncestor(atPoint, 2) == icon.Root || atPoint == icon.Root;
    }

    public static void Init(Action<string, int> onMessage)
    {
        callback = onMessage;
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { }
        Available = true;
    }

    static bool WechatRunning()
    {
        foreach (string name in new string[] { "WeChat", "Weixin" })
        {
            Process[] processes = Process.GetProcessesByName(name);
            bool found = processes.Length > 0;
            foreach (Process process in processes) process.Dispose();
            if (found) return true;
        }
        return false;
    }

    static void Emit(string source, int count)
    {
        DateTime now = DateTime.UtcNow;
        if ((now - lastMessage).TotalMilliseconds < 2500) return;
        lastMessage = now;
        if (callback != null) callback(source, count);
    }

    static void Scan()
    {
        icons.Clear();
        IconCount = 0;
        running = WechatRunning();
        if (!running) { patterns.Clear(); hadCount = false; return; }
        HashSet<string> keys = new HashSet<string>();
        int unread = -1;
        foreach (string cls in new string[] { "Shell_TrayWnd", "NotifyIconOverflowWindow", "TopLevelWindowForOverflowXamlIsland" })
        {
            IntPtr handle = FindWindow(cls, null);
            if (handle == IntPtr.Zero) continue;
            try
            {
                AutomationElement root = AutomationElement.FromHandle(handle);
                var condition = new OrCondition(
                    new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button),
                    new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Custom));
                AutomationElementCollection children = root.FindAll(TreeScope.Descendants, condition);
                int inspected = 0;
                foreach (AutomationElement element in children)
                {
                    if (++inspected > 300) break;
                    string name = element.Current.Name ?? "";
                    if (!WechatName.IsMatch(name) || !IsNotificationIcon(element, cls)) continue;
                    System.Windows.Rect bounds = element.Current.BoundingRectangle;
                    // Exclude wide taskbar buttons and all chat window content.
                    if (bounds.Width > 96 || bounds.Height > 96) continue;
                    IconCount++;
                    Match match = Unread.Match(name);
                    int value;
                    if (match.Success && Int32.TryParse(match.Groups[1].Success ? match.Groups[1].Value : match.Groups[2].Value, out value))
                        unread = Math.Max(unread, value);
                    if (element.Current.IsOffscreen || bounds.Width < 8 || bounds.Height < 8) continue;
                    Rectangle rectangle = new Rectangle((int)bounds.X, (int)bounds.Y, (int)bounds.Width, (int)bounds.Height);
                    string key = cls + ":" + rectangle.X + ":" + rectangle.Y;
                    if (keys.Add(key)) icons.Add(new Icon { Key = key, Bounds = rectangle, Root = handle });
                }
                Available = true;
            }
            catch { /* Explorer can rebuild its tray UI; try again next scan. */ }
        }
        if (unread >= 0)
        {
            if (hadCount && unread > previousCount) Emit("tray-unread-increase", unread);
            previousCount = unread;
            hadCount = true;
        }
        else hadCount = false;
        var stale = new List<string>();
        foreach (string key in patterns.Keys) if (!keys.Contains(key)) stale.Add(key);
        foreach (string key in stale) patterns.Remove(key);
    }

    public static void Poll()
    {
        try
        {
            DateTime now = DateTime.UtcNow;
            if ((now - lastScan).TotalMilliseconds >= 2000) { lastScan = now; Scan(); }
            if (!running) return;
            POINT cursor;
            bool cursorKnown = GetCursorPos(out cursor);
            foreach (Icon icon in icons)
            {
                // Ignore hover/tooltip effects to avoid treating them as a new message.
                if (!StillVisible(icon)) continue;
                if (cursorKnown && icon.Bounds.Contains(cursor.X, cursor.Y)) continue;
                BlinkPattern pattern;
                if (!patterns.TryGetValue(icon.Key, out pattern)) { pattern = new BlinkPattern(); patterns[icon.Key] = pattern; }
                double[] sample = Capture(icon.Bounds);
                if (sample != null && pattern.Observe(sample, now)) Emit("tray-icon-blink", -1);
            }
        }
        catch { /* Capturing is optional; native signals remain active. */ }
    }

    static double[] Capture(Rectangle bounds)
    {
        // Center 20x20 pixels is sufficient for icon/blank alternation, excludes most badge/hover borders.
        int width = Math.Min(20, bounds.Width);
        int height = Math.Min(20, bounds.Height);
        int x = bounds.X + (bounds.Width - width) / 2;
        int y = bounds.Y + (bounds.Height - height) / 2;
        try
        {
            using (Bitmap image = new Bitmap(width, height))
            {
                using (Graphics graphics = Graphics.FromImage(image)) graphics.CopyFromScreen(x, y, 0, 0, new Size(width, height), CopyPixelOperation.SourceCopy);
                double[] sample = new double[8 * 8 * 3];
                for (int row = 0; row < 8; row++) for (int col = 0; col < 8; col++)
                {
                    Color color = image.GetPixel(col * (width - 1) / 7, row * (height - 1) / 7);
                    int offset = (row * 8 + col) * 3;
                    sample[offset] = color.R; sample[offset + 1] = color.G; sample[offset + 2] = color.B;
                }
                return sample;
            }
        }
        catch { return null; }
    }

    // Require A-B-A-B-A to distinguish repetitive blinking from one avatar/theme change.
    public sealed class BlinkPattern
    {
        double[] current;
        double[] previous;
        DateTime lastTransition = DateTime.MinValue;
        int reversals;
        bool latched;
        static double Difference(double[] a, double[] b)
        {
            if (a == null || b == null || a.Length != b.Length) return Double.MaxValue;
            double sum = 0;
            for (int i = 0; i < a.Length; i++) sum += Math.Abs(a[i] - b[i]);
            return sum / a.Length;
        }
        public bool Observe(double[] value, DateTime now)
        {
            if ((now - lastTransition).TotalMilliseconds > 2600)
            {
                if (current != null) { previous = null; reversals = 0; latched = false; }
            }
            if (current == null) { current = value; return false; }
            if (Difference(current, value) < 14) return false;
            double elapsed = (now - lastTransition).TotalMilliseconds;
            bool returns = previous != null && Difference(previous, value) < 14 && elapsed >= 120 && elapsed <= 1800;
            reversals = returns ? reversals + 1 : 0;
            previous = current;
            current = value;
            lastTransition = now;
            if (reversals >= 3 && !latched) { latched = true; return true; }
            return false;
        }
    }
}
