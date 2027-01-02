# What the toolbar says about missing video tools goes once it is not true any
# more (#342), and New recording is ready after the take it waited for (#337).
. "$PSScriptRoot\capture-toolbar.ps1"
$ask = '^Start recording( Enter)?$'; $says = 'needs its video tools'
Launch; CloseApp; Visible; Launch; MainFront

# ---------- #342: a new installation has no video tools ----------
function Refused($shot) { Combo 'R'; $e = Seek $says '' 12; Start-Sleep 1; See $shot; Say "the toolbar says: $($e.Current.Name)"; [bool]$e }
if (-not (Toolbar)) { Combo 'T'; [void](Seek $idle) }
Check '#342 a start without the video tools says why on the toolbar' (Refused '1-refused')
Combo 'T'; [void](Gone $idle 5); Start-Sleep 1; Combo 'T'; $back = [bool](Seek $idle); Start-Sleep 2; See '1-shown-again'
Check '#342 hidden and shown again the toolbar says nothing' ($back -and -not (Look $says))
Check '#342 a second refused start says it again' (Refused '1-again')
if (-not (Look '^Download ffmpeg$')) { MainFront }; [void](TapOn '^Download ffmpeg$' 'Button' 10); $ready = [bool](Seek $ask 'Button' 240); Start-Sleep 2; See '1-set-up'
Check '#342 the app downloads its video tools' $ready; Check '#342 once the setup is done the toolbar says nothing' ($ready -and (Toolbar) -and -not (Look $says))
# The tools go away under the running app, then come back before the next start.
$tool = Get-ChildItem $data, $cache -Recurse -Filter 'ffmpeg*.exe' -EA SilentlyContinue | Select-Object -First 1; Say "video tools: $($tool.Name), $($tool.Length) bytes"
Keys '{ESC}'; Start-Sleep 1
if ($tool) {
  Move-Item $tool.FullName "$($tool.FullName).away"; $said = Refused '1-gone'; Move-Item "$($tool.FullName).away" $tool.FullName
  if ($said) {
    $was = @(Files); Combo '1'; $up = Runs $was; Start-Sleep 1; See '1-take'; Check '#342 a take that starts from a shortcut clears it' ($up -ge 0 -and -not (Look $says)); Check '#342 that take is saved' (Finish)
    See '1-after-take'; Check '#342 it does not come back after the take' (-not (Look $says))
  } elseif (Look '^Download ffmpeg$') { Check '#342 tools that went away later: the refused start says why on the toolbar' $false }
  else { NotTested 'a take that starts after a refusal (#342)' 'the app still records after its video tools were moved away, so no start was refused' }
}
if (Toolbar) { Combo 'T'; Start-Sleep 1 }

# ---------- #337: New recording opened while the last take is saved ----------
CloseApp; python $helper video $data; Check 'the recorder is set up' ($LASTEXITCODE -eq 0); Launch; MainFront
# Opened from the menu, as the keys do nothing while a take is saved.
function OpenNew { GoHome; [void](TapOn '^(Add|Create)$' 'Button' 5); [void](TapOn '^New Recording$' 'MenuItem' 5) }
function Enabled { $e = Look $ask 'Button'; [bool]($e -and $e.Current.IsEnabled) }
function BecomesReady($sec = 60) { $t = Get-Date; do { if (Enabled) { return ((Get-Date) - $t).TotalSeconds }; Start-Sleep -Milliseconds 400 } while (((Get-Date) - $t).TotalSeconds -lt $sec); -1 }
foreach ($when in 'saving', 'running') {
  # Each round begins in a fresh app: a dialog that the round before left behind would pass for a new one.
  [Slow]::Free(); MainFront; if (Look $live) { [void](Finish) }; CloseApp; Launch; MainFront; GoHome; [void](SetToolbar $false)
  $n = Projects; $was = @(Files); MainFront; Combo '1'; $up = Runs $was; [void](Seek $live '' 15); Start-Sleep 4; if (Bar) { Combo 'T'; Start-Sleep 1 }; GoHome
  if ($when -eq 'saving') { $held = [Slow]::Now(); Combo 'R'; Start-Sleep -Milliseconds 300; OpenNew; $text = Seek 'last recording is being saved' '' 6; Say "ffmpeg held back=$held" }
  else { $old = Look 'A recording is running'; OpenNew; $text = if (-not $old) { Seek 'A recording is running' '' 6 } }
  See "2-$when"; $waits = [bool]$text -and -not (Enabled); Check "#337 New recording opened in the $when phase says so and has no Start" ($up -ge 0 -and $waits)
  if ($when -eq 'saving') { [Slow]::Free() } else { Combo 'R' }
  $took = BecomesReady; Start-Sleep 2; See "2-$when-ready"; Say "ready after $took s, takes saved: $((Projects) - $n)"
  Check "#337 opened in the $when phase: the take is saved and Start can be pressed" ($took -ge 0 -and (Enabled) -and (Projects) -eq $n + 1)
  $was = @(Files); [void](TapOn $ask 'Button' 3); $up = Runs $was; See "2-$when-next"; Check "#337 opened in the $when phase: Start records the next take" ($up -ge 0); Start-Sleep 3
  MainFront; if (Look $live) { Combo 'R' }; $t = Get-Date; while ((Projects) -lt $n + 2 -and ((Get-Date) - $t).TotalSeconds -lt 60) { Start-Sleep 1 }; Check "#337 opened in the $when phase: that take is saved too" ((Projects) -eq $n + 2); Start-Sleep 5; Keys '{ESC}'
}
CloseApp
