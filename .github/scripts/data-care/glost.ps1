# What is lost during a recording is said at once: the screen capture (#280), a
# camera or microphone (#335), one that goes in the countdown (#312), and one
# that Restart has to open again (#283).
. "$PSScriptRoot\capture-devices.ps1"
python $helper video $data; Check 'the recorder is set up' ($LASTEXITCODE -eq 0); Visible; Check 'the webview has the test devices' (TestDevices)

# ---------- #280: the capture of the screen dies ----------
MainFront; $was = @(Files); Combo '1'; $up = Runs $was; $take = Newest $was; [void](Seek $live '' 10); Start-Sleep 5; See '1-running'
Get-Process ffmpeg -EA SilentlyContinue | Stop-Process -Force; $t = Get-Date; $e = Seek 'screen capture stopped' '' 10; $s = [Math]::Round(((Get-Date) - $t).TotalSeconds, 1); See '1-lost'; Say "after $s s: $($e.Current.Name)"
Check '#280 the capture dies: within five seconds the app says that it stopped and why' ($up -ge 0 -and $e -and $s -lt 5 -and $e.Current.Name -match 'because|for example')
Check '#280 it says that what was recorded is kept' ($e.Current.Name -match 'recorded so far is kept')
$n = Projects; Combo 'R'; $t = Get-Date; while ((Projects) -le $n -and ((Get-Date) - $t).TotalSeconds -lt 60) { Start-Sleep 1 }; Start-Sleep 3; $s = Sources $take
Check '#280 after Stop the part before it is saved and plays' ($s.display.durationMs -gt 2500 -and (Plays $take $s.display)); See '1-saved'

# ---------- #335: a device goes during a take ----------
Check 'a camera and a microphone are chosen' (WithDevices '2')
function TakeWithBoth($shot) { $was = @(Files); Combo '1'; $up = Runs $was; $script:take = Newest $was; $ok = $up -ge 0 -and (Grows $script:take 'camera') -and (Grows $script:take 'microphone'); Start-Sleep 3; See "$shot-running"; Check "${shot}: a take with camera and microphone runs" $ok; $ok }
function SetAway { foreach ($try in 1..3) { if (-not (Bar)) { return $true }; Combo 'T'; Start-Sleep 2 }; -not (Bar) }
foreach ($kind in 'camera', 'microphone') {
  if (-not (TakeWithBoth "2-$kind")) { if (Look $live) { [void](Finish) }; continue }
  $on = [bool](Look '^Microphone on$')
  # The app is out of sight: no toolbar, and another program in front.
  if ($kind -eq 'microphone') { $away = SetAway; $other = Start-Process notepad -PassThru; Start-Sleep 3; See '2-away'; Say "toolbar hidden: $away" }
  $had = Unplug $kind; $t = Get-Date; $e = Seek "The $kind was disconnected" '' 10; $s = [Math]::Round(((Get-Date) - $t).TotalSeconds, 1); Start-Sleep 1; See "2-$kind-gone"; Say "after $s s: $($e.Current.Name)"
  Check "#335 the $kind goes during a take: within five seconds the app says so and that the recording goes on" ($had -and $e -and $s -lt 5 -and $e.Current.Name -match "The $kind was disconnected.*goes on without it")
  if ($kind -eq 'microphone') {
    Check '#335 the hidden toolbar comes up to say it' ($away -and (Bar)); Check '#335 the microphone sign goes off' ($on -and [bool](Look '^No microphone$') -and -not (Look '^Microphone on$'))
    $front = [Windows.Automation.AutomationElement]::FocusedElement.Current.ProcessId; $name = (Get-Process -Id $front -EA SilentlyContinue).ProcessName; Say "the keyboard is with $name"; Check '#335 the other program keeps the keyboard' ($name -match 'notepad')
    Get-Process notepad -EA SilentlyContinue | Stop-Process -Force
  }
  $grows = (Get-Item (Files | Where-Object { $_ -like "$take*" } | Select-Object -Last 1)).Length; Start-Sleep 3; $later = (Get-Item (Files | Where-Object { $_ -like "$take*" } | Select-Object -Last 1)).Length
  Check "#335 the screen is still recorded without the $kind" ($later -gt $grows); [void](Finish); [void](Sources $take)
}

# ---------- #283: Restart after a device went ----------
foreach ($kind in 'camera', 'microphone') {
  if (-not (TakeWithBoth "3-$kind")) { if (Look $live) { [void](Finish) }; continue }
  $had = Unplug $kind; Start-Sleep 4; $was = @(Files); [void](TapOn '^Restart' 'Button' 5); Start-Sleep 1; See "3-$kind-ask"; [void](TapOn '^Restart$' 'Button' 5)
  $up = Runs $was; $take = Newest $was; $both = $up -ge 0 -and (Grows $take 'camera') -and (Grows $take 'microphone'); Start-Sleep 5; $still = Told; See "3-$kind-again"; Say "restarted after $up s, both grow=$both, said: $still"
  Check "#283 the $kind is back after Restart" ($had -and $both -and -not $still); [void](Finish); $s = Sources $take
  Check "#283 the restarted take has the $kind from start to end" ($s.$kind.durationMs -gt $s.display.durationMs - 2500 -and (Plays $take $s.$kind))
  if ($kind -eq 'microphone') { $loud = "$(& 'C:\data-care\ffmpeg.exe' -i "$take\$($s.microphone.path)" -af volumedetect -f null - 2>&1)"; $max = [double]([regex]::Match($loud, 'max_volume: (-?[\d.]+) dB').Groups[1].Value); Say "loudest sound $max dB"; Check '#283 and it is not silent' ($loud -match 'max_volume' -and $max -gt -50) }
}

# ---------- #312: a device goes in the countdown ----------
Check 'the countdown is five seconds' (InNew { [void](TapOn '^5 s$' 'Button' 5); See '4-set' })
foreach ($kind in 'camera', 'microphone') {
  $n = Projects; [void](SetToolbar $true); Start-Sleep 4
  # The processes are looked up first, so the plug is pulled within the countdown.
  $hold = @(Services $kind); Combo '1'; $seen = [bool](Seek $counts '' 8); Start-Sleep 1; if (-not $hold) { $hold = @(Services $kind) }; foreach ($p in $hold) { Stop-Process -Id $p.ProcessId -Force -EA SilentlyContinue }; $had = $hold.Count -gt 0; $still = [bool](Look $counts); Say "unplugged the ${kind}: $($hold.Count) process(es), countdown still on=$still"
  $gone = Gone $counts 8; $e = Seek "$kind was disconnected" '' 8; Start-Sleep 6; See "4-$kind"; $runs = [bool](Look $live); Say "countdown seen=$seen, gone after $gone s, recording=$runs, said: $($e.Current.Name)"
  if ($runs) { $named = [bool]$e; Check "#312 the $kind goes in the countdown: the recording that starts says that it is missing" ($seen -and $had -and $named); [void](Finish) }
  else { Check "#312 the $kind goes in the countdown: it stops and says which device went" ($seen -and $had -and $gone -ge 0 -and $e); Check "#312 nothing was recorded without the $kind" ((Projects) -eq $n -and (Ffmpegs) -eq 0) }
  [void](SetToolbar $false)
}
CloseApp; NotTested 'a real plug that is pulled (#283, #312, #335)' 'this machine has no camera or microphone, so the webview loses its test device instead, which reaches the app the same way'
