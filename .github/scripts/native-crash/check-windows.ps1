# Real crashes of the installed app on a Windows test machine: use it as the
# `windows-walk` of try.yml with the part `installer`. A new installation,
# never a real one: it deletes the app's data folder. It checks:
#   1. a crash of the app leaves a note, Windows still makes its own report and
#      the exit code stays, and the next start turns the note into one report,
#   2. a kill and a normal quit leave nothing,
#   3. when the process of the main window's page dies, that is reported and
#      the page comes back, also while a recording runs, which can be stopped,
#   4. a kill of that process brings the page back without a report,
#   5. the end of the whole web view is reported once.
# Nothing is sent: the site's name leads to this machine. Exit code 1 when a
# check fails.
param([Parameter(Mandatory)][string]$Setup, [Parameter(Mandatory)][string]$Out)
$ErrorActionPreference = 'Continue'
. "$PSScriptRoot\..\windows-app-ui.ps1"
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class C {
[DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr GetModuleHandleW(string name);
[DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, int id);
[DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr CreateRemoteThread(IntPtr process, IntPtr security, UIntPtr stack, IntPtr start, IntPtr value, uint flags, IntPtr id);
// A thread that starts in the header of ntdll.dll, which is no code.
public static bool Crash(int id) {
IntPtr process = OpenProcess(0x1F0FFF, false, id);
return process != IntPtr.Zero && CreateRemoteThread(process, IntPtr.Zero, UIntPtr.Zero, IntPtr.Add(GetModuleHandleW("ntdll.dll"), 16), IntPtr.Zero, 0, IntPtr.Zero) != IntPtr.Zero; } }
"@
$files = 'C:\installed-app'; $shots = "$files\shots"; $notes = "$data\crash-notes"; $kept = "$data\problem-reports"
$private = "$data\private\settings.json"; $ready = 'Open a new tab'
Add-Content "$env:SystemRoot\System32\drivers\etc\hosts" "`n127.0.0.1 backstage.amajor.ai"

function Reports { @(Get-ChildItem "$kept\*.json" -EA SilentlyContinue | ForEach-Object { Get-Content $_ -Raw }) }
function Show($title) { $all = Reports; Say "$title`: $($all.Count) reports"; $all | ForEach-Object { Say $_ }; $all | Set-Content "$Out\$title.json" }
function Forget { Remove-Item "$kept\*" -Force -EA SilentlyContinue }
# The processes of the web view that belong to the running app.
function Web($type) {
  $all = @(Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'"); $id = (Proc).Id
  $browser = @($all | Where-Object ParentProcessId -EQ $id | Where-Object CommandLine -NotMatch '--type=')
  if ($type -eq 'browser') { return $browser.ProcessId }
  @($all | Where-Object { $_.ParentProcessId -in $browser.ProcessId -and $_.CommandLine -match "--type=$type" }).ProcessId
}
# Ends every page process there is now, and waits for the main page. While a
# recording runs, Windows can name the capture toolbar first, so all windows
# are read.
function EndPages([scriptblock]$end) {
  $before = @(Web 'renderer'); Say "page processes: $($before -join ', ')"
  foreach ($id in $before) { Say "ended ${id}: $(& $end $id)" }
  Start-Sleep 3; Shot "ended-$(Get-Date -Format HHmmss)"
  $back = Anywhere $ready 40; $now = @(Web 'renderer'); Say "page processes now: $($now -join ', ')"
  [bool]$back -and @($now | Where-Object { $_ -notin $before }).Count -gt 0
}

CloseApp; Remove-Item $data, $cache, $files -Recurse -Force -EA SilentlyContinue
New-Item -ItemType Directory -Force $shots | Out-Null
python "$PSScriptRoot\..\installed-app.py" samples $files
Install (Resolve-Path $Setup).Path
Launch; if (Find 'Skip setup') { Click 'Skip setup' 'Button' }; Start-Sleep 3; CloseApp
python "$PSScriptRoot\..\installed-app.py" prepare $data $shots "$files\ffmpeg.exe"
Forget

# ---------- 1. A crash of the app ----------
$since = Get-Date; Launch; Shot '1-running'; $p = Proc; [void]$p.Handle
Check 'the running app has one empty note' (@(Get-ChildItem $notes).Count -eq 1 -and (Get-ChildItem $notes)[0].Length -eq 0)
Check 'the crash is made' ([C]::Crash($p.Id))
Check 'the app ends' ($p.WaitForExit(60000)); $code = '0x{0:x8}' -f $p.ExitCode
Say "exit code $code"; Check 'the exit code is the one of the crash' ($code -eq '0xc0000005')
$note = Get-ChildItem $notes | Get-Content -Raw; Say "note:`n$note"; $note | Set-Content "$Out\1-note.txt"
Check 'the note names the error, the module, the offset and the thread' ($note -match '(?s)code 0xc0000005\nthread another\nmodule ntdll\.dll\noffset 0x10\n')
Start-Sleep 5
$events = @(Get-WinEvent -FilterHashtable @{ LogName = 'Application'; ProviderName = 'Application Error'; StartTime = $since } -EA SilentlyContinue | Where-Object Message -Match 'backstage\.exe')
Check 'Windows made its own report too' ($events.Count -ge 1)
Launch; Show '1-reports'; $all = @(Reports)
Check 'the next start has one report of the crash' ($all.Count -eq 1 -and $all[0] -match '"kind":"crash"' -and $all[0] -match 'access violation \(0xc0000005\)' -and $all[0] -match 'ntdll\.dll\+0x10')
Check 'the report has no path and no name' (-not ($all -match [regex]::Escape($env:USERNAME)) -and -not ($all -match '\\\\'))

# ---------- 2. A kill and a normal quit ----------
Forget; Get-Process backstage | Stop-Process -Force; Start-Sleep 2; Launch
Check 'a kill is not reported' ((Reports).Count -eq 0)
Get-Process backstage | Stop-Process -Force; Start-Sleep 2
python -c "import json,sys; p=sys.argv[1]; s=json.load(open(p,encoding='utf-8')); s['capture']={**(s.get('capture') or {}),'keepInTray':False}; json.dump(s,open(p,'w',encoding='utf-8'))" $private
Launch; $p = Proc; [void]$p.Handle; [void]$p.CloseMainWindow()
Check 'the app quits by itself' ($p.WaitForExit(30000)); Say "exit code $($p.ExitCode)"
Launch; Check 'a normal quit is not reported' ((Reports).Count -eq 0)

# ---------- 3. The page of the main window ----------
Forget; Check 'the page comes back after its process crashed' (EndPages { [C]::Crash($args[0]) })
Shot '3-back'; Show '3-reports'
Check 'its end is reported with the window and the reason' (@(Reports | Where-Object { $_ -match '"kind":"crash"' -and $_ -match 'The page of the window main ended: \w+' -and $_ -match '"page":"main"' }).Count -eq 1)
CloseApp; Get-Process backstage -EA SilentlyContinue | Stop-Process -Force; Forget; Launch
function Size { (Get-ChildItem "$data\recordings\*\display-*.ts" -EA SilentlyContinue | Measure-Object Length -Sum).Sum }
Keys '%+(1)'; $t = Get-Date; while (-not (Size) -and ((Get-Date) - $t).TotalSeconds -lt 60) { Start-Sleep 1 }
Check 'a recording runs' ([bool](Size)); Start-Sleep 5; $size = Size
$back = EndPages { [C]::Crash($args[0]) }; Start-Sleep 5; Say "recorded $size, now $(Size)"
Check 'the page comes back while the recording runs on' ($back -and (Size) -gt $size); Shot '3-recording'
Keys '%+(r)'; Start-Sleep 20; $size = Size; Start-Sleep 5; Shot '3-stopped'; Dump '3-stopped'
Check 'the recording can be stopped' ((Size) -eq $size)
python "$PSScriptRoot\..\installed-app.py" 'wait=120' taken $data 1920 1080 5 120
Check 'the recording is in the library and plays' ($LASTEXITCODE -eq 0)

# ---------- 4. A kill of the page's process ----------
CloseApp; Forget; Launch
Check 'the page comes back after a kill of its process' (EndPages { taskkill /F /PID $args[0] })
Show '4-reports'; Check 'a kill of its process is not reported' ((Reports).Count -eq 0)

# ---------- 5. The whole web view ----------
CloseApp; Forget; Launch; foreach ($id in Web 'browser') { Say "browser ${id}: $([C]::Crash($id))" }
Start-Sleep 8; Shot '5-ended'; Show '5-reports'
Check 'the end of the web view is reported once' (@(Reports | Where-Object { $_ -match 'The web view of all windows ended' }).Count -eq 1)
Check 'the app itself still runs' ([bool](Get-Process backstage -EA SilentlyContinue))
Get-Process backstage -EA SilentlyContinue | Stop-Process -Force

SaveLogs
Say "$script:passes passed, $script:fails failed"
if ($script:fails) { exit 1 }
