# Timeline of the video editor: titles that stay on their picture (#197) and a
# split without copied fades and transition (#199). Dot-sourced by
# data-care-windows.ps1; lineb.ps1 starts with the same project.
$mine = "$PSScriptRoot\linea.py"
function State { Start-Sleep 3; $text = python $mine state $data; Say "saved: $text"; $text | ConvertFrom-Json }
function Text($s) { $s | ConvertTo-Json -Depth 9 -Compress }
function Near($a, $b, $by = 40) { $null -ne $a -and [Math]::Abs($a - $b) -le $by }
function Length($s) { ($s.clips | ForEach-Object { ($_.to - $_.from) / $_.speed } | Measure-Object -Sum).Sum }
# A new cut is plain: one transition, one fade in and one fade out in all, the
# fade in on the first part and the fade out on the last.
function Plain($s) { @($s.clips | Where-Object transition).Count -eq 1 -and @($s.clips | Where-Object fadeIn).Count -eq 1 -and @($s.clips | Where-Object fadeOut).Count -eq 1 -and $s.clips[-1].fadeOut -eq 600 }
function OpenLine {
  $wav = 'C:\data-care\say.wav'
  # Windows PowerShell has the voice, PowerShell 7 does not.
  powershell -NoProfile -Command "Add-Type -AssemblyName System.Speech; `$v = New-Object System.Speech.Synthesis.SpeechSynthesizer; `$v.SetOutputToWaveFile('$wav'); `$v.Speak('This is a short sentence for the test.'); `$v.Dispose()"
  python $mine make $data $wav; Check 'a video with speech, titles and a transcript made' ($LASTEXITCODE -eq 0)
  Launch; Click '^Open DC Line in the video editor$' 'Button' 30
  Check 'the video opens with two clips and three titles' ((WaitFor '^Clip 2, ' 40 'Button') -and (Find '^Title "DC One"') -and (Find '^Title "DC Two"') -and (Find '^Title "DC Fixed"'))
  Start-Sleep 3; Shot '20-open'; Dump '20-open'
}
if ($Part -ne 'linea') { return }

OpenLine; $old = State

# ---------- Split (#199) ----------
Click '^Clip 2, ' 'Button'; Keys '{HOME}'; Keys '+{RIGHT 14}'; Keys 's'; $s = State; Shot '20-split'
Check 'S cuts the second clip in two' ($s.clips.Count -eq 3)
Check 'the first part keeps the transition and the fade in, and has no fade out (#199)' ($s.clips[1].transition -and $s.clips[1].fadeIn -eq 400 -and -not $s.clips[1].fadeOut)
Check 'the last part keeps the fade out, and has no transition and no fade in (#199)' (-not $s.clips[2].transition -and -not $s.clips[2].fadeIn -and $s.clips[2].fadeOut -eq 600)
Keys '^z'; Check 'one undo takes the split back' ((Text (State)) -eq (Text $old))

# ---------- Titles follow (#197) ----------
function Follows($what, $s) {
  Check "${what}: a later title stays on its picture (#197)" ((Near $s.titles.Two.picture 16500) -and -not (Near $s.titles.Two.start 16500))
  Check "${what}: a title on a locked lane stays at its time (#197)" ($s.titles.Fixed.start -eq 24000)
}
Click '^Clip 1, ' 'Button'; Click '^2x$' 'Button'; $s = State; Shot '20-speed'
Check 'the first clip plays at double speed' ($s.clips[0].speed -eq 2)
Follows 'speed' $s; Check 'speed: a title in the clip stays on its picture (#197)' ((Near $s.titles.One.picture 2000) -and (Near $s.titles.One.start 1000))
Keys '^z'; Check 'speed: one undo puts the titles back' ((Text (State)) -eq (Text $old))

Click '^Clip 1, ' 'Button'; Drag (Find '^Trim end of Clip 1$') -120 0 '20-trim'; $s = State
Check 'the end of the first clip is trimmed' ($s.clips[0].to -lt 9500)
Follows 'trim' $s
Keys '^z'; Check 'trim: one undo puts the titles back' ((Text (State)) -eq (Text $old))

Click '^Clip 1, ' 'Button'; Keys '{DELETE}'; $s = State; Shot '20-deleted'
Check 'the first clip is deleted' ($s.clips.Count -eq 1)
Follows 'delete' $s
Keys '^z'; Check 'delete: one undo puts the titles back' ((Text (State)) -eq (Text $old))
CloseApp
