$ErrorActionPreference = 'Stop'
$storageSource = [IO.File]::ReadAllText((Join-Path (Split-Path -Parent $PSScriptRoot) 'StorageWatcher.cs'))
# All callbacks run inside C# Poll, not on a PowerShell event thread.
$testSource = @'

public static class StorageCallbackTest
{
    static int callbacks;
    static void WaitFor(int expected, int timeout)
    {
        DateTime end = DateTime.UtcNow.AddMilliseconds(timeout);
        while (DateTime.UtcNow < end && callbacks < expected) { StorageWatcher.Poll(); Thread.Sleep(40); }
        if (callbacks != expected) throw new Exception("callback mismatch: expected " + expected + " actual " + callbacks + " " + StorageWatcher.StatusFields());
    }
    public static void Run(string directory, bool events)
    {
        callbacks = 0;
        string path = Path.Combine(directory, "MSG0.db-wal");
        File.WriteAllText(path, "synthetic baseline");
        StorageWatcher.InitForDirectories(delegate(string source, int count) {
            if (source != "message-storage-write" || count != -1) throw new Exception("unexpected callback");
            callbacks++;
        }, true, new string[] { directory }, events);
        try
        {
            StorageWatcher.Poll();
            if (callbacks != 0) throw new Exception("initial metadata caused false callback");
            File.AppendAllText(Path.Combine(directory, "contact.db"), "ignored");
            Thread.Sleep(850); StorageWatcher.Poll();
            if (callbacks != 0) throw new Exception("non-message file caused callback");
            DateTime start = DateTime.UtcNow;
            File.AppendAllText(path, "first synthetic write");
            WaitFor(1, 2500);
            if ((DateTime.UtcNow - start).TotalSeconds >= 8) throw new Exception("startup activity was delayed");
            string first = StorageWatcher.StatusFields();
            if (events && first.Contains("\"storageEventChangeCount\":0")) throw new Exception("no real notification observed");
            if (!events && first.Contains("\"storageMetadataChangeCount\":0")) throw new Exception("metadata fallback not observed");
            File.AppendAllText(path, "second synthetic write during cooldown");
            Thread.Sleep(850); StorageWatcher.Poll();
            if (callbacks != 1) throw new Exception("cooldown failed");
            WaitFor(2, 4500);
            Console.WriteLine((events ? "notification" : "poll-only") + " write->callback passed (startup + trailing cooldown): " + StorageWatcher.StatusFields());
        }
        finally { StorageWatcher.Stop(); }
    }
}
'@
Add-Type -TypeDefinition ("using System.Threading;`n" + $storageSource + "`n" + $testSource)
$testDir = Join-Path $env:TEMP ('weixin-storage-callback-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $testDir | Out-Null
try {
    [StorageCallbackTest]::Run($testDir, $true)
    [StorageCallbackTest]::Run($testDir, $false)
} finally {
    # Only remove the exact uniquely generated synthetic directory, never a WeChat directory.
    $resolved = (Resolve-Path -LiteralPath $testDir).Path
    if ((Split-Path -Parent $resolved) -eq $env:TEMP.TrimEnd('\') -and (Split-Path -Leaf $resolved) -like 'weixin-storage-callback-*') {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    } else { throw 'Refusing unexpected cleanup target' }
}
