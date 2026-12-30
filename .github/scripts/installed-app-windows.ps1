# The installed app used as a user would, on a Windows test machine (called by
# installed-app-test.yml). A new installation, never a real one: it deletes the
# app's data folder. Each part looks at the files the app makes, see installed-app.py:
#   ffmpeg   the picker in the record window refuses two files that are no ffmpeg
#            and takes a real one; the app's own download works
#   image    an image from disk becomes a project, exported as PNG and as JPEG
#   video    a video from disk becomes a project, exported as MP4 and as GIF
#   capture  screenshots of the display and of an area
#   record   a recording of the display becomes a project with a playable video
# What a test machine cannot do is reported as "not tested here", never as a
# pass. Pictures, listings and logs go to $Out. Exit code 1 when a check fails.
param(
  [Parameter(Mandatory)][string]$Setup,
  [Parameter(Mandatory)][string]$Out,
  [Parameter(Mandatory)][ValidateSet('ffmpeg', 'image', 'video', 'capture', 'record')][string]$Part
)
$ErrorActionPreference = 'Continue'
. "$PSScriptRoot\windows-app-ui.ps1"
$files = 'C:\installed-app'; $shots = "$files\shots"; $made = "$files\made"

# One check of installed-app.py: prints what it found, true when that is right.
function Right { $text = python "$PSScriptRoot\installed-app.py" @args; $ok = $LASTEXITCODE -eq 0; Say "$($args -join ' '): $text"; $ok }
# An entry of the Add menu. An empty gallery has a Create button with the same menu.
function Add($entry) { Click '^(Add|Create)$'; Click "^$entry$" 'MenuItem' }

CloseApp; Remove-Item $data, $cache, $files -Recurse -Force -EA SilentlyContinue
New-Item -ItemType Directory -Force $shots, $made | Out-Null
[void](Right samples $files)
if (-not (Test-Path "$files\installed-video.mp4")) { Say 'the test files could not be made'; exit 1 }

Install (Resolve-Path $Setup).Path
$version = (Get-Item $app).VersionInfo.ProductVersion
Launch; if (Find 'Skip setup') { Click 'Skip setup' 'Button' }; Start-Sleep 3; Shot '01-first'; Dump '01-first'; CloseApp
Check 'the installed app starts and makes its database' (Test-Path "$data\gallery.db")
if ($Part -eq 'ffmpeg') { [void](Right prepare $data $shots) } else { [void](Right prepare $data $shots "$files\ffmpeg.exe") }
Launch; Shot '02-start'; Dump '02-start'

if ($Part -eq 'ffmpeg') {
Add 'New Recording'
Check 'without ffmpeg the record window asks for it' ([bool](WaitFor '^Use my own ffmpeg$' 30)); Shot 'ffmpeg-asked'; Dump 'ffmpeg-asked'
foreach ($file in 'notes.txt', 'other-tool.exe') {
  Click '^Use my own ffmpeg$'; Path "$files\$file"
  $why = Message "$([regex]::Escape($file)).* cannot be used as ffmpeg" "ffmpeg-$file"
  Check "$file is refused with a message" ($why -match 'cannot be used as ffmpeg: .+')
  Check "$file is not saved" (Right refused $data)
}
Click '^Use my own ffmpeg$'; Path "$files\ffmpeg.exe"
Check 'a real ffmpeg opens the recorder' ([bool](WaitFor '^Start recording( Enter)?$' 60)); Shot 'ffmpeg-taken'; Dump 'ffmpeg-taken'
Check 'the chosen ffmpeg is saved' (Right 'wait=10' chosen $data "$files\ffmpeg.exe")
CloseApp; Launch; Add 'New Recording'
Check 'after a restart the chosen ffmpeg is still used' ([bool](WaitFor '^Start recording( Enter)?$' 60)); Shot 'ffmpeg-restart'

CloseApp; [void](Right forget $data); Launch; Add 'New Recording'; Click '^Download ffmpeg$' '' 30
Check 'the download of ffmpeg opens the recorder' ([bool](WaitFor '^Start recording( Enter)?$' 300)); Shot 'ffmpeg-downloaded'; Dump 'ffmpeg-downloaded'
Check 'the downloaded ffmpeg starts' (Right tool "$data\bin\ffmpeg\*\ffmpeg.exe")
}

if ($Part -eq 'image') {
Add 'Add Image'; Path "$files\installed-photo.png"
Check 'the image is in the library, with its size and colors' (Right 'wait=30' imported-photo $data)
Check 'the image shows in the gallery' ([bool](WaitFor '^installed-photo\.png$' 20 'Image')); Shot 'image-imported'; Dump 'image-imported'
foreach ($format in 'PNG', 'JPEG') {
  $file = "$made\photo.$($format.ToLower())"
  Menu 'installed-photo\.png' 'Export'; [void](WaitFor '^Export Image$' 20); Click "^$format$"; Shot "image-$format"; Dump "image-$format"
  Click '^Export \(1\)$'; Path $file
  Check "the exported $format is the image" (Right 'wait=60' photo $file $format); Start-Sleep 3; Shot "image-$format-done"
}
}

if ($Part -eq 'video') {
Add 'Import Video to Edit'; Path "$files\installed-video.mp4"
Check 'the video is in the library, whole and with its sound' (Right 'wait=120' imported-video $data)
Check 'the video opens in the editor' ([bool](WaitFor '^Timeline$' 60)); Start-Sleep 5; Shot 'video-imported'; Dump 'video-imported'
# What the Export window offers first is 1080p with 30 pictures a second. A GIF is 720p at most and has no sound.
foreach ($export in @('MP4', 1920, 1080, 'sound'), @('GIF', 1280, 720, 'silent')) {
  $file = "$made\video.$($export[0].ToLower())"
  Click '^Export$' 'Button'; [void](WaitFor '^Export video$' 20); Click "^$($export[0])$"; Shot "video-$($export[0])"; Dump "video-$($export[0])"
  Click '^Export$'; Path $file
  $end = WaitFor '^(Export finished|The export failed)$' 300; Shot "video-$($export[0])-done"; Dump "video-$($export[0])-done"
  Check "the $($export[0]) export finishes" ($end -and $end.Current.Name -eq 'Export finished')
  Check "the exported $($export[0]) plays, with the right size and length" (Right video $file $export[1] $export[2] 30 6 $export[3])
  Click '^(Done|Close)$'; Start-Sleep 2
}
}

if ($Part -eq 'capture') {
Start-Sleep 2; Shot 'screen'; Keys '%+(f)'
Check 'a screenshot of the display is saved and shows the display' (Right 'wait=20' shot $shots 1 "$Out\screen.png")
Shot 'capture-display'; Start-Sleep 12
# The same area as in data-care-windows.ps1: from 500, 300 to 1100, 700.
[void][U]::SetCursorPos(500, 300); Start-Sleep 1; Shot 'screen'
Keys '%+(s)'; Start-Sleep 3; [void][U]::SetCursorPos(500, 300); Start-Sleep -Milliseconds 500; Shot 'capture-overlay'
[U]::mouse_event(2, 0, 0, 0, 0); Glide 1100 700; [U]::mouse_event(4, 0, 0, 0, 0)
Check 'a screenshot of an area is saved, has its size and shows it' (Right 'wait=20' shot $shots 2 "$Out\screen.png" 500 300 600 400); Shot 'capture-area'
Get-ChildItem $shots | Copy-Item -Destination $Out
}

if ($Part -eq 'record') {
$screen = [Windows.Forms.SystemInformation]::PrimaryMonitorSize; Say "screen $screen"
Keys '%+(1)'; $t = Get-Date; $running = $null
while (-not $running -and ((Get-Date) - $t).TotalSeconds -lt 60) { Start-Sleep 1; $running = Get-ChildItem "$data\recordings\*\display-*.ts" -EA SilentlyContinue | Where-Object Length -gt 0 }
Check 'the recording runs' ([bool]$running)
foreach ($i in 1..12) { Glide 400 300; Glide 1200 700 }; Shot 'record-running'
Keys '%+(r)'
Check 'the recording is in the library, with a video that plays' (Right 'wait=120' taken $data $screen.Width $screen.Height 5 60)
# The capture toolbar can be the window that Windows names first, so all of them are read.
Check 'the recording opens in the editor' ([bool](Anywhere '^Timeline$' 60)); Start-Sleep 5; Shot 'record-opened'; Dump 'record-opened'
CloseApp; Launch
Check 'the recording shows in the library after a restart' ([bool](WaitFor '^Open .+ in the video editor$' 30 'Button')); Shot 'record-library'; Dump 'record-library'

$cameras = @(Get-PnpDevice -PresentOnly -Class Camera, Image -EA SilentlyContinue).Count
$sounds = @(Get-PnpDevice -PresentOnly -Class AudioEndpoint -EA SilentlyContinue).Count
NotTested 'recording a camera' $(if ($cameras) { "the test does not choose the $cameras that this machine has" } else { 'this machine has no camera' })
NotTested 'recording a microphone and the sound of the computer' $(if ($sounds) { "the test does not choose the $sounds sound devices of this machine" } else { 'this machine has no sound device' })
NotTested 'the sign-in to YouTube' 'it needs a real account'
}

CloseApp; SaveLogs
Say "version $version, part ${Part}: $script:passes passed, $script:fails failed, $script:skipped not tested here"
if ($env:GITHUB_STEP_SUMMARY) { Add-Content $env:GITHUB_STEP_SUMMARY "Windows, ${Part}: Backstage $version, $script:passes passed, $script:fails failed, $script:skipped not tested here" }
if ($script:fails) { exit 1 } else { exit 0 }
