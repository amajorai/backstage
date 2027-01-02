# A display that goes or changes during a recording (#280, #284).
. "$PSScriptRoot\second-display.ps1"
. "$PSScriptRoot\capture-devices.ps1"
if (-not $script:ready) { return }
function Screen($w, $h) { Set-DisplayResolution -Width $w -Height $h -Force -EA SilentlyContinue | Out-Null; Start-Sleep 4; $s = (Displays)[0]; Say "the main display is $($s[2]) x $($s[3])"; $s[2] -eq $w }
function StopTake($n) { Combo 'R'; $t = Get-Date; while ((Projects) -le $n -and ((Get-Date) - $t).TotalSeconds -lt 60) { Start-Sleep 1 }; Start-Sleep 4; (Projects) -gt $n }
function Sizes($file) { $text = & 'C:\data-care\ffmpeg.exe' -hide_banner -i $file -vf showinfo -f null - 2>&1 | Select-String -Pattern ' s:(\d+x\d+) ' | ForEach-Object { $_.Matches[0].Groups[1].Value } | Group-Object; ($text | ForEach-Object { "$($_.Name)" }) -join ', ' }
if (-not (Test-Path 'C:\data-care\ffmpeg.exe')) { Copy-Item "$files\ffmpeg.exe" 'C:\data-care\ffmpeg.exe' }
$wide = $script:one[2]; $high = $script:one[3]

# ---------- #284: the size changes while the take is paused ----------
foreach ($back in $false, $true) {
  $name = if ($back) { 'changed and changed back' } else { 'changed' }
  Point 1 300 500; $n = Projects; $was = @(Files); Combo '1'; $up = Runs $was; $take = Newest $was; Start-Sleep 5; Combo 'P'; $paused = [bool](Seek '^Resume' 'Button' 10); See "1-$back-paused"
  $ok = Screen 1280 1024; if ($back) { [void](Screen $wide $high) }; Combo 'P'; Start-Sleep 5; $told = Told; $resumed = [bool](Look '^Pause' 'Button'); See "1-$back-resume"; Say "${name}: changed=$ok resumed=$resumed said: $told"
  if ($back) { Check '#284 a display with its old size again: the take resumes' ($ok -and $paused -and $resumed -and -not $told); Start-Sleep 4 }
  else { Check '#284 the display has another size: Resume says why it cannot go on and that the part before is kept' ($ok -and $paused -and -not $resumed -and $told -match 'changed its size or position.*kept') }
  $saved = StopTake $n; $s = Sources $take; $sizes = Sizes "$take\$($s.display.path)"; Say "picture sizes in the file: $sizes"
  Check "#284 ${name}: the saved take plays with one picture size" ($saved -and (Plays $take $s.display) -and $sizes -eq "${wide}x$high"); if (-not $back) { [void](Screen $wide $high) } else { Check '#284 both parts are in the file' ($s.display.durationMs -gt 7000) }
}

# ---------- #280: the size changes, then the display goes, during a take ----------
Point 1 300 500; $n = Projects; $was = @(Files); Combo '1'; [void](Runs $was); $take = Newest $was; Start-Sleep 5; $ok = Screen 1280 1024; $e = Seek 'capture stopped' '' 12; See '2-size'; $told = Told; Say "said: $told, still recording: $([bool](Look '^Pause' 'Button'))"
if ($told) { Check '#280 the display changes its size during a take: the app says that the capture stopped and why' ($ok -and $told -match 'stopped.*(changed|driver)') } else { Say 'the capture goes on over the change' }
$saved = StopTake $n; [void](Screen $wide $high); $s = Sources $take; Check '#280 the take with the changed display is saved and plays' ($saved -and (Plays $take $s.display))

Point 2 300 500; $n = Projects; $was = @(Files); Combo '1'; $up = Runs $was; $take = Newest $was; Start-Sleep 5; See '3-running'
$device = Get-PnpDevice -Class Display -PresentOnly | Where-Object FriendlyName -match 'Virtual Display|MttVDD|IddSampleDriver' | Select-Object -First 1; Say "display adapter: $($device.FriendlyName) $($device.InstanceId)"
pnputil /disable-device "$($device.InstanceId)" | Out-Host; $one = DisplaysBecome 1 20; $e = Seek 'capture stopped' '' 15; See '3-gone'; $told = Told; Say "one display left=$one, said: $told"
Check '#280 the recorded display is disconnected: the app says that the capture stopped because of it' ($up -ge 0 -and $one -and $told -match 'no longer connected')
Combo 'P'; Start-Sleep 5; $resumed = [bool](Look '^Pause' 'Button'); $told = Told; See '3-resume'; Check '#284 Resume without the display records nothing else and says why' (-not $resumed -and $told -match 'no longer connected')
$saved = StopTake $n; $s = Sources $take; Check '#280 what was recorded before it went is saved and plays' ($saved -and $s.display.durationMs -gt 2500 -and (Plays $take $s.display)); See '3-saved'; CloseApp
