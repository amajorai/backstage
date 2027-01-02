# In-app update proof on Windows (called by update-proof-windows.yml).
#
# Installs a released build with its NSIS setup, starts it and lets it find
# the newer release by itself. Waits for the app's own prompt, clicks its
# button as a user would (UI Automation finds it, the mouse clicks) and
# checks that the app comes back on the new version with no installer
# window on the way and the user's data folder in place. A screenshot every
# 3 seconds and the list of all windows on screen go to $Out\timeline.
# Exit code 1 when a check fails.
param(
  [Parameter(Mandatory)][string]$OldSetup,
  [Parameter(Mandatory)][string]$FromVersion,
  [Parameter(Mandatory)][string]$ToVersion,
  [Parameter(Mandatory)][string]$Out,
  [string]$Prompt = 'Update ready',
  [string]$Button = 'Restart',
  [string]$UpdateEndpoint = ''
)
$ErrorActionPreference = 'Continue'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing, UIAutomationClient, UIAutomationTypes
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class U { [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
[DllImport("user32.dll")] public static extern void mouse_event(int f, int x, int y, int d, int e);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); }
'@
New-Item -ItemType Directory -Force $Out | Out-Null; $Out = (Resolve-Path $Out).Path
$timeline = "$Out\timeline"; New-Item -ItemType Directory -Force $timeline | Out-Null
$AE = [Windows.Automation.AutomationElement]; $DESC = [Windows.Automation.TreeScope]::Descendants
$app = "$env:LOCALAPPDATA\Backstage\backstage.exe"
$data = "$env:APPDATA\com.backstage.desktop"
$localData = "$env:LOCALAPPDATA\com.backstage.desktop"
$script:fails = 0

function Say($s) { "[$(Get-Date -Format HH:mm:ss)] $s" }
function Check($n, $ok) { if ($ok) { Say "PASS $n" } else { $script:fails++; Say "FAIL $n" } }
function Version { (Get-Item $app -EA SilentlyContinue).VersionInfo.ProductVersion }
function Proc { Get-Process backstage -EA SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1 }
function Win { $p = Proc; if ($p) { $AE::FromHandle($p.MainWindowHandle) } }
function Els { $w = Win; if ($w) { foreach ($e in $w.FindAll($DESC, [Windows.Automation.Condition]::TrueCondition)) { try { if ($e.Current.Name) { $e } } catch {} } } }
function Find($rx, $type = '') { Els | Where-Object { $_.Current.Name -match $rx -and (-not $type -or $_.Current.ControlType.ProgrammaticName -match $type) } | Select-Object -First 1 }
function WaitFor($rx, $sec = 20, $type = '') { $t = Get-Date; while (((Get-Date) - $t).TotalSeconds -lt $sec) { $e = Find $rx $type; if ($e) { return $e }; Start-Sleep -Milliseconds 500 }; $null }
function Front { $p = Proc; if ($p) { [void][U]::ShowWindow($p.MainWindowHandle, 3); [void][U]::SetForegroundWindow($p.MainWindowHandle) } }
function ClickEl($e) {
  Front; Start-Sleep -Milliseconds 200
  $r = $e.Current.BoundingRectangle; $screen = [Windows.Forms.SystemInformation]::VirtualScreen
  if (-not $r.IsEmpty -and $r.Width -gt 0 -and $screen.Contains([int]($r.X + $r.Width / 2), [int]($r.Y + $r.Height / 2))) {
    [void][U]::SetCursorPos([int]($r.X + $r.Width / 2), [int]($r.Y + $r.Height / 2)); Start-Sleep -Milliseconds 150
    [U]::mouse_event(2, 0, 0, 0, 0); [U]::mouse_event(4, 0, 0, 0, 0)
  } else {
    try { $e.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke() } catch { Say "could not click $($e.Current.Name)" }
  }
  Start-Sleep -Milliseconds 900
}
function Shot($n) { $s = [Windows.Forms.SystemInformation]::VirtualScreen; $b = New-Object Drawing.Bitmap $s.Width, $s.Height; $g = [Drawing.Graphics]::FromImage($b); $g.CopyFromScreen($s.Left, $s.Top, 0, 0, $b.Size); $b.Save("$Out\$n.png"); $g.Dispose(); $b.Dispose() }
function Dump($n) { Els | ForEach-Object { "$($_.Current.ControlType.ProgrammaticName -replace 'ControlType.','') $($_.Current.Name)" } | Set-Content "$Out\$n.txt" }
function CloseApp { Get-Process backstage -EA SilentlyContinue | ForEach-Object { [void]$_.CloseMainWindow() }; Start-Sleep 5; Get-Process backstage -EA SilentlyContinue | Stop-Process -Force; Start-Sleep 2 }
# The user's files: everything in the data folders except logs and files a
# running app makes and drops by itself.
# Each run of the app keeps an empty crash-notes\run-<process>-<id>.txt and the next
# start takes it away, so that file is no data of the user.
function DataFiles {
  foreach ($d in $data, $localData) {
    Get-ChildItem $d -Recurse -File -Force -EA SilentlyContinue |
      Where-Object { $_.FullName -notmatch '\\(logs|EBWebView|cache|Cache)\\|\\crash-notes\\run-' -and $_.Name -notmatch '(\.tmp|\.lock|-journal|-wal|-shm|\.log)$' } |
      ForEach-Object { $_.FullName }
  }
}

Say "update proof $FromVersion -> $ToVersion (prompt `"$Prompt`", button `"$Button`"), screen $([Windows.Forms.SystemInformation]::VirtualScreen.Size)"
CloseApp
foreach ($d in $data, $localData) { Remove-Item $d -Recurse -Force -EA SilentlyContinue }
$p = Start-Process (Resolve-Path $OldSetup).Path -ArgumentList '/S' -Wait -PassThru; Start-Sleep 5
Say "installed $(Split-Path $OldSetup -Leaf) exit=$($p.ExitCode)"
Check "installed version is $FromVersion" ((Version) -eq $FromVersion)
if ($UpdateEndpoint) { $env:BACKSTAGE_UPDATE_ENDPOINT = $UpdateEndpoint; Say "update endpoint $UpdateEndpoint" }

# A screenshot and the windows on screen every 3 seconds until stopped.
$stop = "$Out\stop-timeline"
$job = Start-Job -ArgumentList $timeline, $stop, $app -ScriptBlock {
  param($dir, $stop, $app)
  Add-Type -AssemblyName System.Windows.Forms, System.Drawing
  $i = 0
  while (-not (Test-Path $stop)) {
    $i++; $n = '{0:d3}' -f $i
    try { $s = [Windows.Forms.SystemInformation]::VirtualScreen; $b = New-Object Drawing.Bitmap $s.Width, $s.Height; $g = [Drawing.Graphics]::FromImage($b); $g.CopyFromScreen($s.Left, $s.Top, 0, 0, $b.Size); $b.Save("$dir\$n.png"); $g.Dispose(); $b.Dispose() } catch {}
    $v = (Get-Item $app -EA SilentlyContinue).VersionInfo.ProductVersion
    $w = (Get-Process | Where-Object { $_.MainWindowTitle } | ForEach-Object { "$($_.ProcessName): $($_.MainWindowTitle)" }) -join '; '
    $setup = (Get-Process | Where-Object { $_.ProcessName -match 'setup|install' } | ForEach-Object { $_.ProcessName }) -join ','
    Add-Content "$dir\windows.log" "[$(Get-Date -Format HH:mm:ss)] $n v$v | windows: $w | setup processes: $setup"
    Start-Sleep 3
  }
}

Start-Process $app; [void](WaitFor '.' 60 'Document'); Start-Sleep 8; Front
Shot "01-started-$FromVersion"; Dump "01-started-$FromVersion"
# A fresh install opens on the onboarding, and the app looks for updates only
# once that is done, so the test skips it the way a user can.
$skip = WaitFor '^Skip setup$' 10
if ($skip) { ClickEl $skip; Say 'click Skip setup'; Start-Sleep 4; Shot '01b-after-onboarding'; Dump '01b-after-onboarding' }
$before = @(DataFiles | Sort-Object)
$before | Set-Content "$Out\data-before.txt"
Say "data files before the update: $($before.Count)"

# From here the app checks for updates and downloads by itself; nothing is
# clicked until its prompt shows. The prompt of 2.0.9 and 2.0.10 is one button
# whose name is the whole message.
$found = $null; $t = Get-Date
while (((Get-Date) - $t).TotalSeconds -lt 400) { $found = Find "^(Sileo Notification .*)?$([regex]::Escape($Prompt))( Backstage .*)?$"; if ($found) { break }; Start-Sleep 2 }
# The prompt slides in; the screenshot waits for it to settle (it stays 20 s).
Start-Sleep -Milliseconds 1500
Shot '02-prompt'; Dump '02-prompt'
Check "the app shows `"$Prompt`" by itself" ([bool]$found)
Check "the prompt names $ToVersion" ([bool](Find "Backstage $([regex]::Escape($ToVersion)) is ready"))
Check "the installed app is still $FromVersion before the restart" ((Version) -eq $FromVersion)

# Up to 2.0.16 the prompt came from another toast library, with a link as its button.
$btn = Find "^$([regex]::Escape($Button))$" 'Button|Hyperlink'
if ($btn) { ClickEl $btn; Say "click $Button" } else {
  # When the prompt's button is not found, the test takes the other way a user
  # has: Settings, Updates.
  Say "no $Button button in the prompt; Settings, Updates instead"
  $e = WaitFor '^Settings$' 12 'Button'; if ($e) { ClickEl $e }; Start-Sleep 2
  $e = WaitFor '^Updates$' 12 'TabItem'; if ($e) { ClickEl $e }
  $btn = WaitFor '^Restart to update$' 15 'Button'; Shot '02b-settings-restart'; Dump '02b-settings-restart'
  if ($btn) { ClickEl $btn; Say 'click Restart to update' }
}
Check 'the update could be started' ([bool]$btn)
$back = $false; $t = Get-Date
while (((Get-Date) - $t).TotalSeconds -lt $(if ($btn) { 300 } else { 5 })) {
  if ((Version) -eq $ToVersion -and (Proc)) { $back = $true; break }
  Start-Sleep 2
}
Start-Sleep 12
# Other windows (the runner's console) can open on top; put the app in front.
Get-Process -EA SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 -and $_.ProcessName -ne 'backstage' } | ForEach-Object { [void][U]::ShowWindow($_.MainWindowHandle, 6) }
Start-Sleep 1; Front; Start-Sleep 2
Shot "03-after-restart-$(Version)"; Dump '03-after-restart'
# Settings, Updates shows the version the running app reports.
$e = WaitFor '^Settings$' 12 'Button'; if ($e) { ClickEl $e }; Start-Sleep 2
$e = WaitFor '^Updates$' 12 'TabItem'; if ($e) { ClickEl $e }; Start-Sleep 2
$shown = [bool](WaitFor "Current version: $([regex]::Escape($ToVersion))$" 15)
Shot '04-settings-updates'; Dump '04-settings-updates'
New-Item -ItemType File $stop -Force | Out-Null; Wait-Job $job -Timeout 30 | Out-Null; Remove-Job $job -Force
$after = @(DataFiles | Sort-Object)
$after | Set-Content "$Out\data-after.txt"
$missing = @($before | Where-Object { $after -notcontains $_ })
if ($missing) { Say "missing after the update: $($missing -join ', ')" }

Check "the installed app is $ToVersion after the restart" ((Version) -eq $ToVersion)
Check 'the app is running again with a window' $back
Check "Settings, Updates shows Current version: $ToVersion" $shown
Check "the user's data files are all still there ($($before.Count) before, $($after.Count) after)" ($before.Count -gt 0 -and $missing.Count -eq 0)
$log = Get-Content "$timeline\windows.log" -Raw -EA SilentlyContinue
Check 'no installer or UAC window was on screen' ($log -and $log -notmatch 'windows: [^|]*(Setup|Install|User Account Control|consent)')

CloseApp
foreach ($d in @(@('local', "$localData\logs"), @('roaming', "$data\logs"))) { if (Test-Path $d[1]) { Copy-Item $d[1] "$Out\app-logs-$($d[0])" -Recurse -Force -EA SilentlyContinue } }
Say "version before $FromVersion, after $(Version); failures: $script:fails"
if ($script:fails) { exit 1 } else { exit 0 }
