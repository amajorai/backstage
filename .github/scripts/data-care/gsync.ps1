# Camera and microphone stay in step with the screen over five pauses (#282),
# measured in the files: a clock on the screen, the clock in the test picture of
# the camera and the beeps of the test microphone.
. "$PSScriptRoot\capture-devices.ps1"
python $helper video $data; Check 'the recorder is set up' ($LASTEXITCODE -eq 0); Visible; Check 'the webview has the test devices' (TestDevices); Check 'a camera and a microphone are chosen' (WithDevices '1')
$clock = Start-Process python -ArgumentList "`"$PSScriptRoot\gsync.py`" clock" -PassThru -WindowStyle Hidden; Start-Sleep 6
$n = Projects; $was = @(Files); Combo '1'; $up = Runs $was; $take = Newest $was; Start-Sleep 7; See '2-running'; $pauses = 0
foreach ($i in 1..5) { Combo 'P'; if (Seek '^Resume' 'Button' 10) { $pauses++ }; Start-Sleep -Milliseconds (1700 + 230 * $i); Combo 'P'; [void](Seek '^Pause' 'Button' 15); Start-Sleep 6 }
See '2-last'; $saved = Finish; Stop-Process $clock -Force -EA SilentlyContinue; $s = Sources $take; Check "the take with $pauses pauses is saved with camera and microphone" ($up -ge 0 -and $pauses -eq 5 -and $saved -and $s.camera.path -and $s.microphone.path)
Get-ChildItem $take -File | ForEach-Object { Say "  $($_.Name) $($_.Length)" }
$text = python "$PSScriptRoot\gsync.py" measure $take 'C:\data-care\ffmpeg.exe' $Out 2>&1; $text | ForEach-Object { Say "$_" }; $r = "$($text | Select-Object -Last 1)" | ConvertFrom-Json
Check "#282 after five pauses the camera is in step with the screen, moved by $($r.camera) ms at most" ($r.stretches -ge 6 -and $r.cameraParts -ge 5 -and $r.camera -le 120)
Check "#282 after five pauses the microphone is in step with the screen, moved by $($r.microphone) ms at most" ($r.stretches -ge 6 -and $r.microphoneParts -ge 5 -and $r.microphone -le 120)
CloseApp
