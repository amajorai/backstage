# Video export: 600 pieces of sound (#213) and a very wide recording (#217).
. "$PSScriptRoot\sounda.ps1"
MakeVideos
$file = 'C:\data-care\wide.mp4'
Check 'a very wide recording is exported (#217)' ((Export 'DC Wide' $file) -eq 'Export finished'); CloseApp
$found = Told 'measure' $file
Check 'it has the shape of the recording and plays (#217)' ($found.plays -and $found.width -gt 0 -and $found.width -le 8192 -and [Math]::Abs($found.width / [Math]::Max(1, $found.height) - 8) -lt 0.2)

$file = 'C:\data-care\pieces.mp4'
Check 'a video with 600 pieces of sound is exported (#213)' ((Export 'DC Pieces' $file) -eq 'Export finished'); CloseApp
$found = Told 'measure' $file
Check 'it plays to its end and is as long as the timeline' ($found.plays -and $found.sound -and [Math]::Abs($found.seconds - 48) -le 0.3)
$found = Told 'pieces' $file
Check 'both sounds are heard at their time from start to end (#213)' ($found.checked -eq 60 -and -not $found.wrong)
