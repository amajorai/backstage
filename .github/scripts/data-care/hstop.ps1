# The countdown of a recording can be cancelled at any moment (#263, #340), and
# the camera goes off with it when nothing that uses it is open (#339).
. "$PSScriptRoot\capture-toolbar.ps1"
python $helper video $data; Check 'the recorder is set up' ($LASTEXITCODE -eq 0); Visible
Check 'the webview has the test devices' (TestDevices); MainFront

# ---------- A take that nobody cancels, to compare with ----------
$was = @(Files); Combo '1'; $plain = Runs $was; Say "a take is up $([Math]::Round($plain, 1)) s after the keys"
Check 'a take that is not cancelled runs' ($plain -ge 0 -and [bool](Seek $live '' 10)); See '0-plain'; Check 'it is stopped and saved' (Finish)

# ---------- #263: the delete shortcut in the first moments ----------
foreach ($late in 0, 300, 700, 1200) {
  $was = @(Files); $n = Projects; Combo '1'; Start-Sleep -Milliseconds $late; Combo 'X'; Start-Sleep 9
  $runs = [bool](Look $live); See "1-after-$late"; Say "$late ms: recording controls=$runs countdown=$([bool](Look $counts)) ffmpeg=$(Ffmpegs)"
  Check "#263 deleted $late ms after the start keys: nine seconds later nothing records" (-not $runs -and -not (Look $counts) -and (Ffmpegs) -eq 0 -and (Projects) -eq $n)
  if ($runs) { [void](Finish) }
}
# The capture is not up yet when the shortcut comes, however fast this machine is.
$n = Projects; [Slow]::Start(); Combo '1'; $seen = [bool](Seek $counts '' 8); Start-Sleep -Milliseconds 800; $held = [Slow]::Count(); See '1-slow'
Combo 'X'; $took = Gone $counts 8; See '1-slow-after'; [Slow]::Free(); Say "slow start: countdown seen=$seen, ffmpeg held back=$held, countdown gone after $took s"
Check '#263 with a capture that is not up yet the delete shortcut ends the countdown' ($seen -and $held -gt 0 -and $took -ge 0 -and $took -lt 4)
Start-Sleep 9; $runs = [bool](Look $live); Check '#263 and nothing records once the capture could go on' (-not $runs -and (Ffmpegs) -eq 0 -and (Projects) -eq $n); if ($runs) { [void](Finish) }

# ---------- #340: Cancel does not wait for a slow start ----------
$n = Projects; [Slow]::Start(); Combo '1'; $seen = [bool](Seek $counts '' 8); Start-Sleep -Milliseconds 800; $held = [Slow]::Count(); See '2-slow'
$pressed = TapOn '^Cancel$' 'Button' 5; $took = Gone $counts 20; $again = [bool](Seek $idle '' 5); See '2-cancelled'; Say "Cancel pressed=$pressed, ffmpeg held back=$held, countdown gone after $took s, toolbar ready=$again, ffmpeg left=$(Ffmpegs)"
Check '#340 Cancel ends the countdown while the capture is not up yet' ($seen -and $pressed -and $held -gt 0 -and $took -ge 0 -and $took -lt 4 -and $again)
# The next take starts on a computer that is fast again. The one before is still held back.
[Slow]::Free(); $was = @(Files); Combo '1'; $next = Runs $was; $up = [bool](Seek $live '' 10); See '2-next'; Say "the next take is up after $([Math]::Round($next, 1)) s, one without a cancel took $([Math]::Round($plain, 1)) s"
Check '#340 the next take starts as fast as one without a cancel before it' ($up -and $next -ge 0 -and $next -lt $plain + 3)
Start-Sleep 3; $one = Ffmpegs; Check '#340 one capture runs, not the cancelled one as well' ($one -ge 1 -and @(Files | Where-Object { $_ -notin $was }).Count -eq 1); Say "ffmpeg processes: $one"
Check '#340 that take is saved' ((Finish) -and (Projects) -eq $n + 1); Start-Sleep 3; Check '#340 nothing records after it' ((Ffmpegs) -eq 0)

# ---------- #339: the camera goes off with a cancelled countdown ----------
# The webview has a process of its own for a camera in use.
function Camera { @(Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object CommandLine -match 'utility-sub-type=video_capture\.mojom\.').Count -gt 0 }
function CameraBecomes($on, $sec = 40) { $t = Get-Date; do { if ((Camera) -eq $on) { return ((Get-Date) - $t).TotalSeconds }; Start-Sleep 1 } while (((Get-Date) - $t).TotalSeconds -lt $sec); -1 }
if (-not (Toolbar)) { Combo 'T' }; $choice = Seek '^Camera$' 'ComboBox'
if ($choice) { $x, $y = Middle $choice; TapAt $x $y; Start-Sleep 1; Keys 'Default'; Keys '{ENTER}'; Start-Sleep 3 }; See '3-camera'
$on = CameraBecomes $true; Start-Sleep 20; Check 'the camera is on while the toolbar with a camera is open' ($on -ge 0 -and (Camera)); See '3-on'
Combo 'T'; $off = CameraBecomes $false; Say "the toolbar hidden: camera off after $off s"; Check 'the camera goes off when the toolbar is hidden' ($off -ge 0)
if ($on -ge 0 -and $off -ge 0) {
  Combo 'T'; $on = CameraBecomes $true; Start-Sleep 2; [Slow]::Start(); Combo '1'; $seen = [bool](Seek $counts '' 8); See '3-countdown'
  Combo 'T'; $hidden = Gone "$counts|$idle" 5; $held = [Slow]::Count(); See '3-hidden'; Combo 'R'; Start-Sleep 1; [Slow]::Free(); Say "countdown seen=$seen, toolbar hidden after $hidden s, camera on before=$on, ffmpeg held back=$held"
  $off = CameraBecomes $false; See '3-off'; Say "camera off $off s after the countdown was cancelled"
  Check '#339 the countdown ran with the camera and the toolbar was hidden in it' ($seen -and $hidden -ge 0 -and $on -ge 0)
  Check '#339 after the cancel the camera goes off' ($off -ge 0 -and -not (Look $live) -and -not (Toolbar))
  Combo 'T'; $on = CameraBecomes $true; Check '#339 the toolbar opened again has the camera back' ($on -ge 0 -and (Toolbar)); See '3-back'
  Combo '1'; $seen = [bool](Seek $counts '' 8); Combo 'R'; Start-Sleep 15; See '3-kept'; Check '#339 with the toolbar open the camera stays on after a cancelled countdown' ($seen -and (Toolbar) -and (Camera) -and -not (Look $live))
}
CloseApp
NotTested 'the camera light of a real camera (#339)' 'this machine has no camera, the built-in test camera of the webview stands in for it'
