$ErrorActionPreference = 'Stop'
Add-Type -Path (Join-Path (Split-Path -Parent $PSScriptRoot) 'StorageWatcher.cs')
foreach ($name in @('MSG0.db','MSG15.db-wal','message_0.db','message_25.db-wal')) {
    if (-not [StorageWatcher]::IsMessageFile($name)) { throw ('Expected message-write candidate: ' + $name) }
}
foreach ($name in @('MSG0.db-shm','MicroMsg.db','contact.db','my-MSG1.db','message_1.db.tmp','')) {
    if ([StorageWatcher]::IsMessageFile($name)) { throw ('Unexpected write candidate: ' + $name) }
}
Write-Output 'Storage candidate filtering passed; no database contents were opened.'
