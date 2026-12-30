# A camera or microphone that breaks off during a recording (#209).
# Dot-sourced by data-care-windows.ps1. This machine has no camera and no
# microphone, so the webview of the installed app gets the test devices that
# Chromium has built in. A released app takes no browser switches from the
# environment (src-tauri/src/webview_args.rs), so this throwaway machine gets
# them as a WebView2 policy, which only an administrator can set. Everything
# after them is the released app.
python $helper video $data; Check 'the recorder is set up' ($LASTEXITCODE -eq 0)
$switches = '--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required --use-fake-device-for-media-stream --use-fake-ui-for-media-stream'
foreach ($hive in 'HKLM:', 'HKCU:') {
  $policy = "$hive\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments"
  New-Item -Force $policy | Out-Null; Set-ItemProperty $policy 'backstage.exe' $switches
}
Launch; $given = @(Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object CommandLine -match 'use-fake-device-for-media-stream').Count; CloseApp
Check 'the webview has the test devices' ($given -gt 0)
if (-not $given) { return }
$known = @(Takes | ForEach-Object Name)

function Choose($label, $text) {
  $e = WaitFor "^$label$" 15 'ComboBox'; if (-not $e) { Say "no choice $label"; return }
  $e.SetFocus(); Start-Sleep -Milliseconds 300; Keys $text; Start-Sleep 3; Say "$label chosen"
}
function Raw($take, $kind) { Get-ChildItem "$take\$kind-raw.*" -EA SilentlyContinue | Select-Object -First 1 }
# Starts a recording with both devices and answers its folder once all three files grow.
function Start-Take($shot) {
  Launch; Click '^(Add|Create)$'; Click '^New Recording$' 'MenuItem'; [void](WaitFor '^Start recording( Enter)?$' 60 'Button')
  Choose 'Camera' 'Default'; Choose 'Microphone' 'Default'; Shot "$shot-setup"; Dump "$shot-setup"
  Click '^Start recording( Enter)?$' 'Button'; $t = Get-Date
  while (((Get-Date) - $t).TotalSeconds -lt 60) {
    Start-Sleep 1; $take = Takes | Where-Object Name -notin $known | Select-Object -First 1
    if ($take -and (Raw $take 'camera').Length -gt 0 -and (Raw $take 'microphone').Length -gt 0) { break }
  }
  Check "${shot}: a recording with camera and microphone runs" ($take -and (Raw $take 'camera').Length -gt 0 -and (Raw $take 'microphone').Length -gt 0)
  $script:known += "$($take.Name)"; Start-Sleep 7; Shot "$shot-running"; "$take"
}
# Stops the recording and answers every message about it.
function Stop-Take($take, $shot) {
  Keys '%+(r)'; $t = Get-Date; $told = @(); $n = 0
  while (((Get-Date) - $t).TotalSeconds -lt 45) {
    $new = @(Els | ForEach-Object { $_.Current.Name } | Where-Object { $_ -match 'stopped early|is missing|could not be saved|^Recording saved' -and $told -notcontains $_ } | Select-Object -Unique)
    if ($new) { $told += $new; Shot "$shot-message-$($n++)"; $new | ForEach-Object { Say "message: $_" } }
    if ($told -match 'saved' -and (Test-Path "$take\project.json") -and ((Get-Date) - $t).TotalSeconds -gt 15) { break }
    Start-Sleep -Milliseconds 300
  }
  Dump "$shot-stopped"; Get-ChildItem $take -File | ForEach-Object { Say "  $($_.Name) $($_.Length)" }
  $told -join "`n"
}
function Sources($take) { $s = (Get-Content "$take\project.json" -Raw -EA SilentlyContinue | ConvertFrom-Json).sources; foreach ($k in 'display', 'camera', 'microphone') { Say "  ${k}: $($s.$k.path) $($s.$k.durationMs) ms from $($s.$k.offsetMs) ms" }; $s }
function Plays($take, $source) {
  if (-not $source.path) { return $false }
  $text = & 'C:\data-care\ffmpeg.exe' -v error -xerror -i "$take\$($source.path)" -f null - 2>&1; $ok = $LASTEXITCODE -eq 0; Say "  $($source.path) plays: $ok $text"; $ok
}
# Kept from about the start up to the problem: more than 4 seconds, and shorter than the take.
function Part-Kept($s, $kind) { $s.$kind.durationMs -gt 4000 -and $s.$kind.durationMs -lt $s.display.durationMs - 4000 }

# ---------- The microphone file cannot be written any more ----------
$take = Start-Take 'write'; $file = Raw $take 'microphone'; $file.Refresh()
$hold = [IO.File]::Open($file.FullName, 'Open', 'ReadWrite', 'ReadWrite, Delete'); $hold.Lock($file.Length, 1GB); Say "no more writes to $($file.Name) after $($file.Length) bytes"
Start-Sleep 5; $hold.Unlock($file.Length, 1GB); $hold.Dispose(); Start-Sleep 5
$told = Stop-Take $take 'write'; $s = Sources $take
Check 'failed write: the project keeps the microphone up to the error (#209)' (Part-Kept $s 'microphone')
Check 'failed write: what was kept plays without an error (#209)' (Plays $take $s.microphone)
Check 'failed write: a message says that the microphone stopped early (#209)' ($told -match 'microphone recording stopped early')
Check 'failed write: the camera has the whole take' ($s.camera.durationMs -gt $s.display.durationMs - 3000 -and (Plays $take $s.camera))
Check 'failed write: nothing is said about the camera' ($told -notmatch 'camera recording')
CloseApp

# ---------- The camera and the microphone are gone ----------
$take = Start-Take 'gone'
$services = @(Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object CommandLine -match 'utility-sub-type=(video_capture|audio)\.mojom\.')
foreach ($p in $services) { Say "stopped: $([regex]::Match($p.CommandLine, 'utility-sub-type=(\S+)').Groups[1].Value)"; Stop-Process -Id $p.ProcessId -Force }
$text = "$($services.CommandLine)"; $lost = @(); if ($text -match 'video_capture\.mojom') { $lost += 'camera' }; if ($text -match '=audio\.mojom') { $lost += 'microphone' }
Start-Sleep 10; $told = Stop-Take $take 'gone'; $s = Sources $take
foreach ($kind in 'camera', 'microphone') {
  if ($lost -notcontains $kind) { NotTested "a $kind that is unplugged (#209)" 'its process was not found on this machine'; continue }
  Check "unplugged: the project keeps the $kind up to then (#209)" ((Part-Kept $s $kind) -and (Plays $take $s.$kind))
  Check "unplugged: a message says that the $kind stopped early (#209)" ($told -match "$kind recording stopped early")
}
Check 'unplugged: the picture of the screen has the whole take' ($s.display.durationMs -gt 14000 -and (Plays $take $s.display))
CloseApp
