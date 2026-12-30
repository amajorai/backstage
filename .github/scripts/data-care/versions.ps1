# Versions, the recovery copy and AI sessions are written beside the old file and
# then take its place (#216). The app is killed at the first sign of such a write,
# on a project of about 60 MB: each file must be whole after that.
. "$PSScriptRoot\savea.ps1"
Add-Type @"
using System; using System.Collections.Generic; using System.Diagnostics; using System.IO; using System.Threading;
public class Writes : IDisposable {
  FileSystemWatcher w; Process p; double delay; int hit; public volatile bool Killed; public List<string> Seen = new List<string>();
  // ms below 0: only look, never kill.
  public Writes(string dir, double ms, int pid) {
    delay = ms; p = Process.GetProcessById(pid); IntPtr h = p.Handle;
    w = new FileSystemWatcher(dir); w.IncludeSubdirectories = true; w.InternalBufferSize = 65536; w.NotifyFilter = NotifyFilters.FileName | NotifyFilters.Size | NotifyFilters.LastWrite;
    w.Created += (s, e) => On(e, ""); w.Changed += (s, e) => On(e, ""); w.Renamed += (s, e) => On(e, " from " + Path.GetFileName(((RenamedEventArgs)e).OldFullPath));
    w.EnableRaisingEvents = true;
  }
  void On(FileSystemEventArgs e, string more) {
    if (Directory.Exists(e.FullPath)) return;
    lock (Seen) Seen.Add(e.ChangeType + " " + e.Name + more);
    if (delay < 0 || Interlocked.Exchange(ref hit, 1) == 1) return;
    var c = Stopwatch.StartNew(); while (c.Elapsed.TotalMilliseconds < delay) Thread.SpinWait(50);
    p.Kill(); p.WaitForExit(20000); Killed = true;
  }
  public void Dispose() { w.Dispose(); p.Dispose(); }
}
"@
function Plain($text) { $text -replace '[0-9a-f]{8}-[0-9a-f-]{27}', '<id>' }
function Whole($file) { python -c "import json,sys; json.load(open(sys.argv[1], encoding='utf-8'))" $file 2>$null; $LASTEXITCODE -eq 0 }
function Ready { $t = Get-Date; while (((Get-Date) - $t).TotalSeconds -lt 60) { if (-not (Tool 'get_projects').failed) { return $true }; Start-Sleep -Milliseconds 500 }; $false }
function OpenBig($shape) {
  Start-Process $app; if (-not (Ready)) { Shot "50-start-$shape" }
  [void](Tool 'open_project' @{ projectId = 'sv-big' }); if (-not (Holds 'SV Noise 6' 60)) { Shot "50-open-$shape" }; Start-Sleep 1; Front
  $script:offered = [bool](WaitFor '^Recover Unsaved Work\?$' 4); if ($script:offered) { Click '^Recover$' 'Button'; Start-Sleep 3 }
  $r = Tool 'add_shape_layer' @{ shapeType = 'rect'; name = $shape; x = 100; y = 100; width = 300; height = 200 }; if ($r.failed) { Say "no edit: $($r.text)" }
}
function Until([scriptblock]$done, $sec) { $t = Get-Date; while (((Get-Date) - $t).TotalSeconds -lt $sec) { if (& $done) { return $true }; Start-Sleep -Milliseconds 200 }; $false }
MakeProjects 7
$versions = "$data\revisions\sv-big"; $copies = "$data\recovery"; New-Item -ItemType Directory -Force $versions, $copies | Out-Null

# ---------- Versions ----------
$killed = 0; $cut = @(); $parts = 0
foreach ($ms in 0, 20, 60, 150, 0, 40) {
  OpenBig "version $ms"; $w = New-Object Writes $versions, $ms, (Proc).Id; Keys '^s'
  if (Until { $w.Killed } 40) { $killed++ } else { Say 'not killed'; Shot "50-alive-$ms"; CloseApp }
  Say "killed ${ms} ms after: $(Plain ($w.Seen | Select-Object -First 1))"; $w.Dispose(); Start-Sleep 1
  foreach ($f in Get-ChildItem $versions -File) { $ok = Whole $f.FullName; Say "  $(Plain $f.Name) $($f.Length) bytes whole=$ok"; if (-not $ok) { if ($f.Extension -eq '.json') { $cut += $f.Name } else { $parts++ } } }
  Remove-Item "$versions\*" -Force
}
Check 'versions: the app was killed while it wrote one, 6 times' ($killed -eq 6)
Check 'versions: after each kill there is no version that is cut off (#216)' (-not $cut); Say "cut off beside them, never used: $parts"
OpenBig 'whole version'; $w = New-Object Writes $versions, -1, (Proc).Id; Keys '^s'; [void](Until { Get-ChildItem $versions -Filter *.json } 40); Start-Sleep 4
$seen = @($w.Seen | ForEach-Object { Plain $_ } | Select-Object -Unique); $w.Dispose(); Say "a version: $($seen -join '; ')"
Check 'versions: a version is written beside its place, then gets its name (#216)' ($seen[0] -match '\.tmp$' -and ($seen -match '^Renamed .*\.json from .*\.tmp$'))
$made = Get-ChildItem $versions -Filter *.json | Select-Object -First 1; Check 'versions: it is whole' ($made -and (Whole $made.FullName))
CloseApp

# ---------- The recovery copy, written a minute after an edit ----------
$copy = "$copies\sv-big.json"; OpenBig 'first copy'; [void](Until { Test-Path $copy } 90); Start-Sleep 5
Check 'recovery copy: it is there and whole' ((Test-Path $copy) -and (Whole $copy)); Get-Process backstage | Stop-Process -Force; Start-Sleep 2
$killed = 0; $bad = @(); $offers = 0
foreach ($ms in 0, 30, 100) {
  $was = (Get-FileHash $copy).Hash; OpenBig "copy $ms"; if ($script:offered) { $offers++ }
  $w = New-Object Writes $copies, $ms, (Proc).Id; if (Until { $w.Killed } 90) { $killed++ } else { Say 'not killed'; Shot "51-alive-$ms"; CloseApp }
  Say "killed ${ms} ms after: $(Plain ($w.Seen | Select-Object -First 1))"; $w.Dispose(); Start-Sleep 1
  $ok = Whole $copy; $same = (Get-FileHash $copy).Hash -eq $was; Say "  the copy: whole=$ok, the old one=$same"; if (-not $ok) { $bad += $ms; break }
  Get-ChildItem $copies -Filter '*.tmp' | Remove-Item -Force
}
Check 'recovery copy: the app was killed while it wrote one, 3 times' ($killed -eq 3)
Check 'recovery copy: after each kill the copy is whole (#216)' (-not $bad)
Check 'recovery copy: the app offered it after each kill' ($offers -eq 3)
OpenBig 'end'; Check 'recovery copy: it brings the work back' ($script:offered -and (Names) -contains 'first copy'); Shot '51-recovered'; CloseApp

# ---------- AI sessions ----------
$sessions = "$data\ai-projects"; New-Item -ItemType Directory -Force $sessions | Out-Null
Launch; $w = New-Object Writes $sessions, -1, (Proc).Id
Click '^Open a new tab$' 'Button'; Click '^Sessions$' 'MenuItem'; Start-Sleep 3; Shot '52-sessions'; Dump '52-sessions'; Click '^New session$' 'Button'
[void](Until { Get-ChildItem $sessions -Recurse -Filter graph.json } 20); Start-Sleep 3; Shot '52-session'
$seen = @($w.Seen | ForEach-Object { Plain $_ } | Select-Object -Unique); $w.Dispose(); Say "a session: $($seen -join '; ')"
$made = Get-ChildItem $sessions -Recurse -Filter graph.json | Select-Object -First 1
Check 'AI session: it is written beside its place, then gets its name (#216)' ($seen[0] -match '\.tmp$' -and ($seen -match '^Renamed .*graph\.json from .*\.tmp$') -and $made -and (Whole $made.FullName))
CloseApp
