# Shared helpers for the tests that drive the installed app on a Windows runner
# (data-care-windows.ps1, installed-app-windows.ps1). Dot-source this file after
# setting $Out, the folder for screenshots, listings and logs. It makes the
# screen 1920x1080 and installs what reads and measures the pictures.
Add-Type -AssemblyName System.Windows.Forms, System.Drawing, UIAutomationClient, UIAutomationTypes
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class U { [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
[DllImport("user32.dll")] public static extern void mouse_event(int f, int x, int y, int d, int e);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); }
"@
New-Item -ItemType Directory -Force $Out | Out-Null; $Out = (Resolve-Path $Out).Path
$AE = [Windows.Automation.AutomationElement]; $DESC = [Windows.Automation.TreeScope]::Descendants
$app = "$env:LOCALAPPDATA\Backstage\backstage.exe"
$data = "$env:APPDATA\com.backstage.desktop"
$cache = "$env:LOCALAPPDATA\com.backstage.desktop"
$helper = "$PSScriptRoot\data-care.py"
$script:passes = 0; $script:fails = 0; $script:skipped = 0

function Say($s) { Write-Host "[$(Get-Date -Format HH:mm:ss)] $s" }
function Check($n, $ok) { if ($ok) { $script:passes++; Say "PASS $n" } else { $script:fails++; Say "FAIL $n"; Shot "fail-$script:fails"; Dump "fail-$script:fails" } }
# Something this machine cannot do: never a pass and never a failure of the app.
function NotTested($n, $why) {
  $script:skipped++; Say "NOT TESTED HERE $n, because $why"; Write-Host "::warning title=Not tested here::$n, because $why"
  if ($env:GITHUB_STEP_SUMMARY) { Add-Content $env:GITHUB_STEP_SUMMARY "- Not tested here: $n, because $why" }
}
function Proc { Get-Process backstage -EA SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1 }
function Win { $p = Proc; if ($p) { $AE::FromHandle($p.MainWindowHandle) } }
function Els { $w = Win; if ($w) { foreach ($e in $w.FindAll($DESC, [Windows.Automation.Condition]::TrueCondition)) { try { if ($e.Current.Name) { $e } } catch {} } } }
# The last match: a dialog or menu is drawn after the page it covers.
function Find($rx, $type = '') { Els | Where-Object { $_.Current.Name -match $rx -and (-not $type -or $_.Current.ControlType.ProgrammaticName -match $type) } | Select-Object -Last 1 }
function WaitFor($rx, $sec = 20, $type = '') { $t = Get-Date; while (((Get-Date) - $t).TotalSeconds -lt $sec) { $e = Find $rx $type; if ($e) { return $e }; Start-Sleep -Milliseconds 300 }; $null }
function Front { $p = Proc; if ($p) { [void][U]::ShowWindow($p.MainWindowHandle, 3); [void][U]::SetForegroundWindow($p.MainWindowHandle) } }
function ClickEl($e, [switch]$Right) {
  Front; Start-Sleep -Milliseconds 200
  try { $e.GetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern).ScrollIntoView(); Start-Sleep -Milliseconds 300 } catch {}
  $r = $e.Current.BoundingRectangle
  [void][U]::SetCursorPos([int]($r.X + $r.Width / 2), [int]($r.Y + $r.Height / 2)); Start-Sleep -Milliseconds 200
  if ($Right) { [U]::mouse_event(8, 0, 0, 0, 0); [U]::mouse_event(16, 0, 0, 0, 0) } else { [U]::mouse_event(2, 0, 0, 0, 0); [U]::mouse_event(4, 0, 0, 0, 0) }
  Start-Sleep -Milliseconds 700
}
function Click($rx, $type = '', $sec = 15) { $e = WaitFor $rx $sec $type; if ($e) { ClickEl $e; Say "click $rx" } else { Say "no element to click: $rx"; Shot "missing-$($rx -replace '\W', '')"; Dump "missing-$($rx -replace '\W', '')" } }
function Menu($project, $item) { $e = WaitFor "^$project$" 15 'Image'; if ($e) { ClickEl $e -Right }; Click "^$item$" 'MenuItem' }
function Shot($n) { $s = [Windows.Forms.SystemInformation]::VirtualScreen; $b = New-Object Drawing.Bitmap $s.Width, $s.Height; $g = [Drawing.Graphics]::FromImage($b); $g.CopyFromScreen($s.Left, $s.Top, 0, 0, $b.Size); $b.Save("$Out\$n.png"); $g.Dispose(); $b.Dispose() }
function Dump($n) { Els | ForEach-Object { "$($_.Current.ControlType.ProgrammaticName -replace 'ControlType.','') $($_.Current.Name)" } | Set-Content "$Out\$n.txt" }
# Waits for a message, takes its picture and answers its text.
function Message($rx, $shot, $sec = 20) { $e = WaitFor $rx $sec; $text = if ($e) { $e.Current.Name }; Shot $shot; Dump $shot; Say "message: $text"; "$text" }
# While Settings is open, Windows does not list the messages under it, so they
# are read from pictures. Takes one each second until $done, then four more.
function Toast($rx, $shot, [scriptblock]$done, $sec = 60) {
  $t = Get-Date; $n = 0
  while (((Get-Date) - $t).TotalSeconds -lt $sec) { Shot "ring-$($n++ % 8)"; if (& $done) { break }; Start-Sleep 1 }
  foreach ($i in 1..4) { Shot "ring-$($n++ % 8)"; Start-Sleep -Milliseconds 400 }
  $pictures = Get-ChildItem "$Out\ring-*.png" | Sort-Object LastWriteTime -Descending | ForEach-Object FullName
  $read = python $helper read $rx @pictures | ConvertFrom-Json
  if ($read.found) { Copy-Item $read.picture "$Out\$shot.png" }; Remove-Item $pictures
  Say "message after $([int]((Get-Date) - $t).TotalSeconds) s: $($read.text)"; if ($read.found) { $read.text -replace ' ', '' } else { '' }
}
function ToastClick($text) {
  foreach ($try in 1..4) {
    Shot 'toast'; $read = python $helper read $text "$Out\toast.png" | ConvertFrom-Json
    if ($read.found) { [void][U]::SetCursorPos($read.x, $read.y); Start-Sleep -Milliseconds 200; [U]::mouse_event(2, 0, 0, 0, 0); [U]::mouse_event(4, 0, 0, 0, 0); Say "click $text"; return }
    Start-Sleep 1
  }
  Say "no message to click: $text"
}
function CloseApp { Get-Process backstage -EA SilentlyContinue | ForEach-Object { [void]$_.CloseMainWindow() }; Start-Sleep 6; Get-Process backstage -EA SilentlyContinue | Stop-Process -Force; Start-Sleep 2 }
function Launch { Start-Process $app; [void](WaitFor '.' 60 'Document'); Start-Sleep 8; Front }
function Restarted($id) { foreach ($i in 1..60) { $p = Proc; if ($p -and $p.Id -ne $id) { Start-Sleep 8; return $true }; Start-Sleep 1 }; $false }
function Install($f) { $p = Start-Process $f -ArgumentList '/S' -Wait -PassThru; Start-Sleep 5; Say "installed $(Split-Path $f -Leaf) exit=$($p.ExitCode) version=$((Get-Item $app -EA SilentlyContinue).VersionInfo.ProductVersion)" }
function Db { python $helper db $data | ConvertFrom-Json }
# The path is pasted: typed letters can get lost while the dialog loads.
function Path($path) {
  Start-Sleep 4
  # A paste can get lost, so what the box holds is copied back and compared.
  foreach ($try in 1..5) {
    Set-Clipboard $path; [Windows.Forms.SendKeys]::SendWait('^a'); [Windows.Forms.SendKeys]::SendWait('^v'); Start-Sleep 1
    Set-Clipboard 'nothing copied'; [Windows.Forms.SendKeys]::SendWait('^a'); [Windows.Forms.SendKeys]::SendWait('^c'); Start-Sleep -Milliseconds 500
    $held = "$(Get-Clipboard)"; if ($held -eq $path) { break }; Say "try $try, the file name box holds: $held"
  }
  Shot "dialog-$(Get-Date -Format HHmmss)"; [Windows.Forms.SendKeys]::SendWait('{ENTER}'); Start-Sleep 1
}

# Dragging with the real mouse: $dx and $dy from the middle of $e, held for a moment at $via.
function Glide($x, $y) { $p = [Windows.Forms.Cursor]::Position; foreach ($i in 1..25) { [void][U]::SetCursorPos([int]($p.X + ($x - $p.X) * $i / 25), [int]($p.Y + ($y - $p.Y) * $i / 25)); Start-Sleep -Milliseconds 15 } }
function Middle($e) { $r = $e.Current.BoundingRectangle; @([int]($r.X + $r.Width / 2), [int]($r.Y + $r.Height / 2)) }
function Drag($e, $dx, $toY = 0, $shot = '') {
  Front; Start-Sleep -Milliseconds 300; $x, $y = Middle $e; if (-not $toY) { $toY = $y }
  [void][U]::SetCursorPos($x, $y); Start-Sleep -Milliseconds 200; [U]::mouse_event(2, 0, 0, 0, 0); Start-Sleep -Milliseconds 100
  Glide ($x + $dx / 2) (($y + $toY) / 2); Start-Sleep -Milliseconds 200; Glide ($x + $dx) $toY; if ($shot) { Shot $shot }
  [U]::mouse_event(4, 0, 0, 0, 0); Start-Sleep 3; Say "drag by $dx to height $toY"
}
function Keys($keys) { [Windows.Forms.SendKeys]::SendWait($keys); Start-Sleep -Milliseconds 400 }
# Looks in every window of the app: the capture toolbar is one of its own.
function Anywhere($rx, $sec = 15) {
  $t = Get-Date
  while (((Get-Date) - $t).TotalSeconds -lt $sec) {
    foreach ($id in (Get-Process backstage -EA SilentlyContinue).Id) {
      $mine = New-Object Windows.Automation.PropertyCondition $AE::ProcessIdProperty, $id
      foreach ($w in $AE::RootElement.FindAll([Windows.Automation.TreeScope]::Children, $mine)) { foreach ($e in $w.FindAll($DESC, [Windows.Automation.Condition]::TrueCondition)) { try { if ($e.Current.Name -match $rx) { return $e.Current.Name } } catch {} } }
    }
    Start-Sleep -Milliseconds 300
  }
  ''
}
function At($box) { [void][U]::SetCursorPos([int](($box.left + $box.right) / 2), [int](($box.top + $box.bottom) / 2)); Start-Sleep -Milliseconds 300 }
function Press([switch]$Right) { if ($Right) { [U]::mouse_event(8, 0, 0, 0, 0); [U]::mouse_event(16, 0, 0, 0, 0) } else { [U]::mouse_event(2, 0, 0, 0, 0); Start-Sleep -Milliseconds 60; [U]::mouse_event(4, 0, 0, 0, 0) }; Start-Sleep -Milliseconds 900 }
# The logs of the app, for the artifact.
function SaveLogs { foreach ($d in @(@('local', "$cache\logs"), @('roaming', "$data\logs"))) { if (Test-Path $d[1]) { Copy-Item $d[1] "$Out\app-logs-$($d[0])" -Recurse -Force -EA SilentlyContinue } } }

try { Set-DisplayResolution -Width 1920 -Height 1080 -Force -EA Stop } catch { Say "screen size not changed: $_" }
Say "screen $([Windows.Forms.SystemInformation]::VirtualScreen.Size)"
python -m pip install --quiet --disable-pip-version-check pillow rapidocr-onnxruntime
