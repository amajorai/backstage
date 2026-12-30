# Video export: 20 sound files (#206) and a file that is open in a player (#205).
# Dot-sourced by data-care-windows.ps1; soundb.ps1 starts with the same projects.
$mine = "$PSScriptRoot\sounda.py"
function Told($what, $file) { $text = python $mine $what $file; Say "${what}: $text"; $text | ConvertFrom-Json }
# Exports a video as MP4 with the settings the window opens with, and answers how it ended.
function Export($name, $file, [switch]$Over) {
  Launch; Click "^Open $name in the video editor$" 'Button' 30
  Check "$name opens" ([bool](WaitFor '^Timeline$' 60)); Start-Sleep 5; Shot "30-$name"
  Click '^Export$' 'Button'; Check 'the Export window is open' ([bool](WaitFor '^Export video$' 20)); Click '^MP4$'
  $t = Get-Date; Click '^Export$' 'Button'; Path $file
  # Windows asks before it lets go of a file that is there.
  if ($Over) { Start-Sleep 2; Shot "30-$name-replace"; Keys '%y' }
  $end = WaitFor '^(Export finished|The export failed)$' 900; $end = if ($end) { $end.Current.Name }
  Say "$name after $([int]((Get-Date) - $t).TotalSeconds) s: $end"; Start-Sleep 1; Shot "30-$name-end"; Dump "30-$name-end"
  Get-Content "$Out\30-$name-end.txt" | Where-Object { $_ -match 'sound files|pieces of sound|replaced|saved as|failed|could not|not support' } | ForEach-Object { Say "  $_" }
  "$end"
}
function MakeVideos { python $mine make $data; Check 'the videos made' ($LASTEXITCODE -eq 0) }
if ($Part -ne 'sounda') { return }

MakeVideos
# ---------- 20 sound files (#206) ----------
$file = 'C:\data-care\files.mp4'
Check 'a video with 20 sound files is exported (#206)' ((Export 'DC Files' $file) -eq 'Export finished'); CloseApp
$found = Told 'measure' $file
Check 'it plays to its end and is as long as the timeline' ($found.plays -and $found.sound -and [Math]::Abs($found.seconds - 20) -le 0.3)
$found = Told 'files' $file
Check 'each of the 20 sounds is heard at its time (#206)' ($found.checked -eq 20 -and -not $found.wrong)

# ---------- The old file is open in a player (#205) ----------
$file = 'C:\data-care\held.mp4'; Copy-Item "$data\recordings\dc-video\display.mp4" $file; $was = (Get-FileHash $file).Hash
# A player lets others read and write, but not replace.
$player = [IO.File]::Open($file, 'Open', 'Read', 'ReadWrite')
Check 'an export over an open file says that it failed' ((Export 'DC Short' $file -Over) -eq 'The export failed')
$text = "$((Find 'could not be replaced').Current.Name)"; Say "message: $text"
Check 'the message names the file that has the new video (#205)' ($text -match 'saved as .*held \(2\)\.mp4')
$player.Dispose(); CloseApp
Check 'the old video is as it was' ((Get-FileHash $file).Hash -eq $was)
Get-ChildItem 'C:\data-care' -Filter '*held*' | ForEach-Object { Say "  $($_.Name) $($_.Length)" }
$found = if (Test-Path 'C:\data-care\held (2).mp4') { Told 'measure' 'C:\data-care\held (2).mp4' }
Check 'the new video is beside it and plays (#205)' ($found.plays -and [Math]::Abs($found.seconds - 3) -le 0.3)
