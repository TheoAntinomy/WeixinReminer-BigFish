$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$policy=[IO.File]::ReadAllText((Join-Path $root 'IncomingPolicy.cs'),[Text.Encoding]::UTF8)
$storage=[IO.File]::ReadAllText((Join-Path $root 'StorageWatcher.cs'),[Text.Encoding]::UTF8)
$test=@'
public static class IncomingPolicyRegression {
 static void Require(bool ok,string message){if(!ok)throw new Exception(message);}
 public static void Run(string directory){
  var policy=new IncomingPolicy();DateTime now=DateTime.UtcNow;
  Require(!policy.ObserveUnread("alice",0,now),"baseline triggered");
  Require(!policy.ObserveStorageActivity(),"outgoing storage activity triggered");
  Require(!policy.ObserveUnconfirmedSignal("shell-flash"),"unconfirmed flash triggered");
  Require(!policy.ObserveUnconfirmedSignal("win-event-alert"),"generic alert triggered");
  Require(policy.ObserveUnread("alice",1,now.AddSeconds(1)),"incoming unread increment missed");
  Require(!policy.ObserveUnread("alice",1,now.AddSeconds(3)),"duplicate unread triggered");
  Require(!policy.ObserveUnread("alice",0,now.AddSeconds(4)),"read/reset triggered");
  Require(policy.ObserveUnread("alice",1,now.AddSeconds(6)),"new unread after reset missed");
  Require(!policy.ObserveUnread("old",9,now),"initial existing unread replayed");
  Require(IncomingPolicy.SafeSender(" Alice ")=="Alice","sender trim failed");
  Require(IncomingPolicy.SafeSender("Alice\nprivate body")==null,"body accepted as sender");
  Require(IncomingPolicy.SafeSender(new String('x',65))==null,"long sender accepted");
  Require(IncomingPolicy.SafeSender("WeChat")==null,"app name accepted");
  int count;Require(IncomingPolicy.TryBadge("3",out count)&&count==3,"numeric badge failed");
  Require(!IncomingPolicy.TryBadge("10:30",out count),"timestamp counted as unread");
  Require(!IncomingPolicy.TryBadge("invoice 123",out count),"message preview counted as unread");
  string file=Path.Combine(directory,"MSG0.db-wal");File.WriteAllText(file,"synthetic outgoing baseline");
  int popups=0,activity=0;
  StorageWatcher.InitForDirectories(delegate(string source,int value){activity++;if(policy.ObserveStorageActivity())popups++;},true,new string[]{directory},false);
  try {File.AppendAllText(file,"synthetic outgoing write");DateTime until=DateTime.UtcNow.AddSeconds(3);while(DateTime.UtcNow<until&&activity==0){StorageWatcher.Poll();System.Threading.Thread.Sleep(50);}Require(activity>0,"synthetic db activity was not observed");Require(popups==0,"outgoing db write produced popup");}
  finally {StorageWatcher.Stop();}
  Console.WriteLine("Incoming-only policy passed: outgoing DB write=0 popups; unread increments=2; duplicates/reset suppressed; sender/body safeguards passed.");
 }
}
'@
$source=$storage+"`n"+[regex]::Replace($policy,'(?m)^using [^;]+;\r?\n','')+"`n"+$test
Add-Type -TypeDefinition $source
$testDirectory=Join-Path $env:TEMP ('weixin-incoming-policy-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $testDirectory|Out-Null
try {[IncomingPolicyRegression]::Run($testDirectory)} finally {
 $resolved=(Resolve-Path -LiteralPath $testDirectory).Path
 if((Split-Path -Parent $resolved)-eq $env:TEMP.TrimEnd('\') -and (Split-Path -Leaf $resolved)-like 'weixin-incoming-policy-*'){Remove-Item -LiteralPath $resolved -Recurse -Force}else{throw 'Unexpected synthetic cleanup path'}
}
