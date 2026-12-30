# Saving in the image editor, part c: the app is killed or the disk is blocked during a save (#187).
#
# A kill at a random moment nearly always misses. So the kill comes from a watcher
# in this process at the first sign of a chosen file of the save, or a few
# milliseconds later, on a project of about 60 MB. After every kill each
# file must be the old one (sha256) or a whole new one, and the project must open.
. "$PSScriptRoot\savea.ps1"
Add-Type @"
using System; using System.Collections.Generic; using System.Diagnostics; using System.IO; using System.Text.RegularExpressions; using System.Threading;
public class Killer : IDisposable {
  FileSystemWatcher w; Process p; Regex rx; bool renamed; double delay; int hit; public volatile bool Done; public string Seen = "";
  public Killer(string dir, string name, bool onRename, double ms, int pid) {
    rx = new Regex(name); renamed = onRename; delay = ms; p = Process.GetProcessById(pid); IntPtr h = p.Handle;
    w = new FileSystemWatcher(dir); w.InternalBufferSize = 65536;
    w.NotifyFilter = NotifyFilters.FileName | NotifyFilters.Size | NotifyFilters.LastWrite;
    w.Created += (s, e) => On(e, false); w.Changed += (s, e) => On(e, false); w.Renamed += (s, e) => On(e, true);
    w.EnableRaisingEvents = true;
  }
  void On(FileSystemEventArgs e, bool isRename) {
    if (isRename != renamed || !rx.IsMatch(e.Name) || Interlocked.Exchange(ref hit, 1) == 1) return;
    var c = Stopwatch.StartNew(); while (c.Elapsed.TotalMilliseconds < delay) Thread.SpinWait(50);
    p.Kill(); p.WaitForExit(20000); Seen = e.ChangeType + " " + e.Name; Done = true;
  }
  public void Now() { if (Interlocked.Exchange(ref hit, 1) == 0) { p.Kill(); p.WaitForExit(20000); Seen = "by the clock"; Done = true; } }
  public void Dispose() { w.Dispose(); p.Dispose(); }
}
// Looks at the size of each file without a pause, and keeps every size it sees (-1: no file) and every event.
public class Eye {
  volatile bool stop; Thread t; FileSystemWatcher w; public long Looks; public double Gap;
  public Dictionary<string, List<long>> Sizes = new Dictionary<string, List<long>>(); public List<string> Events = new List<string>();
  public Eye(string dir, string[] names) {
    foreach (var n in names) Sizes[n] = new List<long>();
    w = new FileSystemWatcher(dir); w.InternalBufferSize = 65536; w.NotifyFilter = NotifyFilters.FileName | NotifyFilters.Size | NotifyFilters.LastWrite;
    FileSystemEventHandler h = (s, e) => { lock (Events) Events.Add(e.ChangeType + " " + e.Name); };
    w.Created += h; w.Changed += h; w.Deleted += h; w.Renamed += (s, e) => { lock (Events) Events.Add("Renamed " + e.Name); }; w.EnableRaisingEvents = true;
    t = new Thread(() => { var c = Stopwatch.StartNew(); double last = 0;
      while (!stop) { foreach (var n in names) { var i = new FileInfo(Path.Combine(dir, n)); long size = -1; try { size = i.Length; } catch (IOException) {} var l = Sizes[n]; if (l.Count == 0 || l[l.Count - 1] != size) l.Add(size); }
        Looks++; double now = c.Elapsed.TotalMilliseconds; if (now - last > Gap) Gap = now - last; last = now; } });
    t.Priority = ThreadPriority.Highest; t.Start();
  }
  public void Stop() { stop = true; t.Join(); w.Dispose(); }
}
"@
MakeProjects 7
$folder = "$data\thumbnails\sv-big"; $random = New-Object Random 187
$mine = 'full.webp', 'preview.webp', 'layers.json'
function State { python $maker state $data 'sv-big' | ConvertFrom-Json -AsHashtable }
# old, new or PART for each of the three files, compared with $was.
function Verdict($was, $now) {
  $o = [ordered]@{}
  foreach ($f in $mine) { $o[$f] = if (-not $now[$f]) { 'GONE' } elseif ($now[$f].sha -eq $was[$f].sha) { 'old' } elseif ($now[$f].whole) { 'new' } else { "PART($($now[$f].bytes) bytes)" } }
  if ($o['layers.json'] -eq 'new' -and $now['layers.json'].pictures -ne $was['layers.json'].pictures) { $o['layers.json'] = 'PART(pictures)' }
  $o
}
function Ready { $t = Get-Date; while (((Get-Date) - $t).TotalSeconds -lt 60) { if (-not (Tool 'get_projects').failed) { return $true }; Start-Sleep -Milliseconds 500 }; $false }

# ---------- Killed during Save ----------
$cycles = if ($version -like '2.0.23*') { 16 } else { 24 }
$kinds = @(
  @{ name = 'full picture appears'; file = '^full\.webp'; rename = $false; max = 0 }, @{ name = 'preview appears'; file = '^preview\.webp'; rename = $false; max = 0 },
  @{ name = 'layers appear'; file = '^layers\.json'; rename = $false; max = 0 }, @{ name = 'layers appear, a little later'; file = '^layers\.json'; rename = $false; max = 40 },
  @{ name = 'layers appear, later'; file = '^layers\.json'; rename = $false; max = 250 }, @{ name = 'full picture appears, later'; file = '^full\.webp'; rename = $false; max = 400 },
  @{ name = 'layers get their name'; file = '^layers\.json'; rename = $true; max = 0 }, @{ name = 'any moment'; file = ''; rename = $false; max = 5000 })
$killed = 0; $inside = 0; $tmp = 0; $cut = 0; $mixed = 0; $bad = @(); $unopened = @(); $tally = @{}
$was = State; Say "before: $(($mine | ForEach-Object { "$_ $($was[$_].bytes)" }) -join ', ')"
foreach ($i in 1..$cycles) {
  $kind = $kinds[($i - 1) % $kinds.Count]; $ms = $random.NextDouble() * $kind.max
  Start-Process $app; if (-not (Ready)) { $unopened += "$i (app)"; Shot "c1-start-$i"; CloseApp; continue }
  [void](Tool 'open_project' @{ projectId = 'sv-big' }); $opened = Holds 'SV Noise 7' 60; Start-Sleep 1; $names = Names
  if (-not $opened -or ($names -join '|') -ne ($was['layers.json'].names -join '|')) { $unopened += "$i"; Say "cycle ${i}: in the editor $($names -join ', ')"; Shot "c1-open-$i" }
  [void](Tool 'add_shape_layer' @{ shapeType = 'rect'; name = "cycle-$i"; x = 30 * $i; y = 15 * $i; width = 200; height = 150 })
  if ((Names) -notcontains "cycle-$i") { Say "cycle ${i}: no edit made" }
  Front; Start-Sleep -Milliseconds 500; $killer = New-Object Killer $folder, $(if ($kind.file) { $kind.file } else { '^never$' }), $kind.rename, $ms, (Proc).Id
  [Windows.Forms.SendKeys]::SendWait('^s'); if (-not $kind.file) { Start-Sleep -Milliseconds ([int]$ms); $killer.Now() }
  $t = Get-Date; while (-not $killer.Done -and ((Get-Date) - $t).TotalSeconds -lt 25) { Start-Sleep -Milliseconds 50 }
  $ok = $killer.Done; $seen = $killer.Seen; $killer.Dispose(); if (-not $ok) { Say "cycle ${i}: not killed"; Shot "c1-alive-$i"; CloseApp } else { $killed++ }
  Start-Sleep 2; $now = State; $v = Verdict $was $now; $left = @($now.Keys | Where-Object { $_ -notin $mine })
  $text = ($mine | ForEach-Object { "$_=$($v[$_])" }) -join ' '; $tally[$text] = 1 + $tally[$text]
  $leftText = ($left | ForEach-Object { "$($_ -replace '\.[0-9a-f-]{36}') $($now[$_].bytes) bytes whole=$($now[$_].whole)" }) -join ', '
  Say "cycle ${i}: $($kind.name) +$([int]$ms) ms, $($seen -replace '\.[0-9a-f-]{36}') -> $text; left: $leftText"
  if ($ok -and ($left -or @($v.Values | Select-Object -Unique).Count -gt 1)) { $inside++ }
  if ($left) { $tmp++; if ($left | Where-Object { -not $now[$_].whole }) { $cut++ } }
  if ($v['full.webp'] -ne $v['layers.json'] -and "$($v.Values)" -notmatch 'PART|GONE') { $mixed++ }
  if ("$($v.Values)" -match 'PART|GONE') { $bad += "$i $text"; if (-not $now['layers.json'].whole) { break } }
  $left | ForEach-Object { Remove-Item "$folder\$_" -Force }; Remove-Item "$data\revisions\sv-big\*" -Force -EA SilentlyContinue
  $was = State
}
Say "killed $killed of $cycles, $inside with the save half done; $tmp left an unfinished .tmp file beside them, $cut of these cut off; $mixed with a new picture and old layers"
$tally.GetEnumerator() | ForEach-Object { Say "  $($_.Value) x $($_.Key)" }
Check "killed during Save: at least a third of $cycles kills were in the middle of it" ($inside -ge $cycles / 3)
Check "killed during Save: after each kill every file is the old one (sha256) or a whole new one" (-not $bad); if ($bad) { Say "PART: $($bad -join '; ')" }
Check 'killed during Save: after each kill the project opens with the layers of its file' (-not $unopened); if ($unopened) { Say "not opened as saved: $($unopened -join ', ')" }

$script:edits = 0
function OpenBig($name) { Launch; [void](Tool 'open_project' @{ projectId = 'sv-big' }); [void](Holds 'SV Noise 7' 60); Start-Sleep 1; $r = Tool 'add_shape_layer' @{ shapeType = 'rect'; name = $name; x = 100 * ++$script:edits; y = 60 * $script:edits; width = 500; height = 300 }; if ($r.failed) { Say "no edit: $($r.text)" } }
if ($bad) { python $maker seed "$data" 7 2>&1 | Select-Object -Last 1 }

# ---------- Watched without a pause during Save ----------
foreach ($try in 1..3) {
  OpenBig "watched $try"; $was = State; $eye = New-Object Eye $folder, ([string[]]$mine); $saved = Save 'sv-big'; Start-Sleep 3; $eye.Stop(); $now = State
  $wrong = @(); $direct = @()
  foreach ($f in $mine) {
    $sizes = @($eye.Sizes[$f]); $own = @($eye.Events | Where-Object { $_ -match " $([regex]::Escape($f))$" }); Say "watched ${try}: $f sizes $($sizes -join ' -> '); events: $(($own | Select-Object -First 4) -join ', ')"
    if (@($sizes | Where-Object { $_ -ne $was[$f].bytes -and $_ -ne $now[$f].bytes }).Count) { $wrong += $f }
    # Windows reports a rename over a file as Deleted and Renamed. A write into the file itself is Changed or Created.
    if (-not ($own -match '^Renamed') -or ($own -match '^(Changed|Created)')) { $direct += $f }
  }
  Say "watched ${try}: $($eye.Looks) looks, at most $([Math]::Round($eye.Gap, 1)) ms apart"
  Check "watched during Save, try ${try}: each file goes from the old size to the new one with nothing between" ($saved -and "$((Verdict $was $now).Values)" -eq 'new new new' -and -not $wrong)
  Check "watched during Save, try ${try}: each file comes into place finished, by a rename" ($saved -and -not $direct); CloseApp
}

# ---------- What a kill leaves behind ----------
OpenBig 'left behind'; $killer = New-Object Killer $folder, '^layers\.json', $false, 0, (Proc).Id; Front; Keys '^s'; $t = Get-Date; while (-not $killer.Done -and ((Get-Date) - $t).TotalSeconds -lt 25) { Start-Sleep -Milliseconds 50 }; $killer.Dispose(); Start-Sleep 2
$left = @(Get-ChildItem $folder -Filter '*.tmp'); OpenBig 'after the kill'; $saved = Save 'sv-big'; CloseApp; Launch; Start-Sleep 15; CloseApp
Say "unfinished files after the kill: $(@($left | ForEach-Object { "$($_.Name) $($_.Length) bytes" }) -join ', '); after another save ($saved) and two restarts still there: $(@($left | Where-Object { Test-Path $_.FullName }).Count) of $($left.Count)"
$left | Remove-Item -Force -EA SilentlyContinue

# ---------- The disk is full ----------
$fill = 'C:\data-care\fill.bin';
Remove-Item "$data\revisions\sv-big" -Recurse -Force -EA SilentlyContinue
$was = State; Say "whole before: $($was['layers.json'].whole)"; OpenBig 'full disk'
$free = (Get-PSDrive C).Free; $size = $free - 30MB; fsutil file createnew $fill $size | Out-Null; Say "free on C: $([int]($free / 1MB)) MB, now $([int]((Get-PSDrive C).Free / 1MB)) MB"
Front; Keys '^s'; $why = (WaitFor '^(Failed to save|Project saved)' 30).Current.Name; Shot 'c2-full'; $now = State; Remove-Item $fill -Force; Dump 'c2-full'; Shot 'c2-full'
$v = Verdict $was $now; Say "message: $why; files: $(($mine | ForEach-Object { "$_=$($v[$_])" }) -join ' '); others: $(@($now.Keys | Where-Object { $_ -notin $mine }) -join ', ')"
Check 'full disk: the app says that it did not save' ($why -eq 'Failed to save')
Check 'full disk: layers.json is the old one (sha256)' ($v['layers.json'] -eq 'old')
Check 'full disk: no file is a part' ("$($v.Values)" -notmatch 'PART|GONE')
Check 'full disk: no unfinished file is left' (@($now.Keys).Count -eq 3)
Check 'full disk: the edit is still open and unsaved' ((Names) -contains 'full disk' -and (Asks 'c2-asks' -Cross))
$saved = Save 'sv-big'; $now = State; Check 'full disk: with room again the same Save works' ($saved -and "$((Verdict $was $now).Values)" -eq 'new new new' -and $now['layers.json'].names -contains 'full disk'); CloseApp

# ---------- layers.json is held by another program ----------
$was = State; OpenBig 'file in use'; $busy = Lock 'thumbnails\sv-big\layers.json'
Front; Keys '^s'; $why = Message '^(Failed to save|Project saved)' 'c3-busy' 30; $busy.Dispose(); $now = State; $v = Verdict $was $now; Say "files: $(($mine | ForEach-Object { "$_=$($v[$_])" }) -join ' ')"
Check 'file in use: the app says that it did not save' ($why -eq 'Failed to save')
Check 'file in use: layers.json is the old one (sha256), no file is a part and none is left over' ($v['layers.json'] -eq 'old' -and "$($v.Values)" -notmatch 'PART|GONE' -and @($now.Keys).Count -eq 3)
Start-Sleep 6; $saved = Save 'sv-big'; $now = State; Say "files: $((Verdict $was $now).Values)"; Check 'file in use: once it is free the same Save works' ($saved -and "$((Verdict $was $now).Values)" -eq 'new new new' -and $now['layers.json'].names -contains 'file in use'); CloseApp

# ---------- The folder cannot be written ----------
$was = State; OpenBig 'no access'; icacls $folder /deny '*S-1-1-0:(WD,AD)' | Out-Null
Front; Keys '^s'; $why = Message '^(Failed to save|Project saved)' 'c4-denied' 30; icacls $folder /remove:d '*S-1-1-0' | Out-Null; $now = State; $v = Verdict $was $now; Say "files: $(($mine | ForEach-Object { "$_=$($v[$_])" }) -join ' ')"
Check 'no access: the app says that it did not save' ($why -eq 'Failed to save')
Check 'no access: every file is the old one (sha256)' ("$($v.Values)" -eq 'old old old' -and @($now.Keys).Count -eq 3)
CloseApp
