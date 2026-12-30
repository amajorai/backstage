# The library, part a: adding images of which some are damaged (#220) and video
# frames that cannot be saved (#221). Each time the others have to be added, and
# a message names the ones that were not.
$mine = "$PSScriptRoot\librarya.py"; $pics = 'C:\data-care\pics'; $sign = 'C:\data-care\sign'

function Rows { python $mine rows $data | ConvertFrom-Json }
# Starts one of the helpers that hold something, and waits until it does.
function Hold { Remove-Item "$sign.*" -EA SilentlyContinue; $script:held = Start-Process python -ArgumentList (@("`"$mine`"") + $args) -PassThru -NoNewWindow; $t = Get-Date; while (-not (Test-Path "$sign.ready") -and ((Get-Date) - $t).TotalSeconds -lt 30) { Start-Sleep -Milliseconds 100 }; Say "holding: $($args[0]) $(Test-Path "$sign.ready")" }
function Free { Set-Content "$sign.stop" ''; if ($script:held) { [void]$script:held.WaitForExit(20000) } }
# Waits until so many projects are new, or the time is over, and answers the new ones.
function Added($before, $count, $sec = 20) {
  $t = Get-Date; do { Start-Sleep 1; $now = Rows; $new = @($now.projects | Where-Object id -notin $before.projects.id) } while ($new.Count -lt $count -and ((Get-Date) - $t).TotalSeconds -lt $sec)
  Say "new in the database: $(@($new.name | Sort-Object) -join ', '); new folders on disk: $(@($now.disk | Where-Object { $_ -notin $before.disk }).Count), without pictures: $(@($now.unfinished).Count) $($now.unfinished)"; $new
}
function OnlyWhole($before, $count) { $now = Rows; @($now.unfinished).Count -eq 0 -and @($now.disk).Count -eq @($before.disk).Count + $count }
function Dialog($text) { Start-Sleep 4; Set-Clipboard $text; Keys '%n'; Keys '^a'; Keys '^v'; Start-Sleep 1; Shot "dialog-$(Get-Date -Format HHmmss)"; Keys '{ENTER}' }
function Pictures($name) { @(python $mine pictures $pics $name) }
function AddImage($files) { Click '^Add$' 'Button'; Click '^Add Image$'; Dialog (($files | ForEach-Object { "`"$_`"" }) -join ' ') }
# Files dragged out of another window with the real mouse, as from the Explorer.
@'
param($list)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$f = New-Object Windows.Forms.Form; $f.Text = 'DC Files'; $f.TopMost = $true; $f.FormBorderStyle = 'None'; $f.StartPosition = 'Manual'; $f.BackColor = 'Orange'
$f.Location = New-Object Drawing.Point 1500, 250; $f.Size = New-Object Drawing.Size 160, 100
$f.Add_MouseDown({
  $files = New-Object Collections.Specialized.StringCollection; Get-Content $list | ForEach-Object { [void]$files.Add($_) }
  $what = New-Object Windows.Forms.DataObject; $what.SetFileDropList($files)
  Write-Host "dropped as: $($f.DoDragDrop($what, [Windows.Forms.DragDropEffects]'Copy, Move, Link'))"
})
$f.Add_Shown({ Set-Content "$list.ready" '' })
[Windows.Forms.Application]::Run($f)
'@ | Set-Content 'C:\data-care\drag.ps1'
function DropFiles($files, $x, $y, $shot) {
  $list = 'C:\data-care\files.txt'; Remove-Item "$list*" -EA SilentlyContinue; $files | Set-Content $list; Front
  $from = Start-Process pwsh -ArgumentList '-NoProfile', '-STA', '-File', 'C:\data-care\drag.ps1', $list -PassThru -NoNewWindow
  $t = Get-Date; while (-not (Test-Path "$list.ready") -and ((Get-Date) - $t).TotalSeconds -lt 30) { Start-Sleep -Milliseconds 200 }; Start-Sleep 1
  [void][U]::SetCursorPos(1580, 300); Start-Sleep -Milliseconds 300; [U]::mouse_event(2, 0, 0, 0, 0); Start-Sleep -Milliseconds 300
  Glide 1300 450; Glide $x $y; Start-Sleep -Milliseconds 700; Glide ($x + 10) ($y + 10); Shot $shot; [U]::mouse_event(4, 0, 0, 0, 0); Say "dropped $(@($files).Count) files"
  $script:source = $from
}
# What has to be true after any way of adding the five files.
function Faulty($how, $name, $before, $shot) {
  $text = Message "^$name-.*(was|were) not added" $shot 25; $new = @(Added $before 3)
  if ($script:source) { Stop-Process $script:source -Force -EA SilentlyContinue; $script:source = $null }
  Check "${how}: the message names the empty and the damaged file, and no good one (#220)" ($text -match "$name-empty\.png" -and $text -match "$name-damaged\.png" -and $text -notmatch 'good')
  Check "${how}: the three good images are in the gallery database (#220)" ((@($new.name | Sort-Object) -join ',') -eq "$name-good1.png,$name-good2.png,$name-good3.png")
  Check "${how}: nothing stays on disk for the two others (#220)" (OnlyWhole $before 3)
}

# ---------- Images, some of them damaged (#220) ----------
Launch; [void](WaitFor '^DC Alpha$' 30 'Image')
$files = Pictures 'pick'; Say "files: $(($files | ForEach-Object { "$(Split-Path $_ -Leaf) $((Get-Item $_).Length)" }) -join ', ')"
$before = Rows; AddImage $files; Faulty 'Add Image' 'pick' $before 'a1-pick'
Check 'Add Image: the good images show in the gallery (#220)' (@(1..3 | Where-Object { WaitFor "^pick-good$_\.png$" 5 'Image' }).Count -eq 3); Shot 'a1-gallery'

$before = Rows; DropFiles (Pictures 'drop') 900 560 'a2-over'; $said = WaitFor '^Added \d images? to gallery$' 15; Say "message: $($said.Current.Name)"
Faulty 'drop on the gallery' 'drop' $before 'a2-drop'
Check 'drop on the gallery: the message counts the good images (#220)' ("$($said.Current.Name)" -eq 'Added 3 images to gallery')
Check 'drop on the gallery: the good images show in the gallery (#220)' (@(1..3 | Where-Object { WaitFor "^drop-good$_\.png$" 5 'Image' }).Count -eq 3); Shot 'a2-gallery'

$id = @((Rows).projects | Where-Object name -eq 'pick-good1.png')[0].id
$tile = WaitFor '^pick-good1\.png$' 15 'Image'; if ($tile) { ClickEl $tile }; Check 'the image editor opens' ([bool](WaitFor '^Save$' 40 'Button')); Start-Sleep 3
$before = Rows; DropFiles (Pictures 'edit') 900 560 'a3-over'; Faulty 'drop in the image editor' 'edit' $before 'a3-drop'
Front; Keys '^s'; $t = Get-Date; do { Start-Sleep 1; $count = [int](python $mine layers $data $id) } while ($count -lt 4 -and ((Get-Date) - $t).TotalSeconds -lt 20); Shot 'a3-saved'; Dump 'a3-saved'
Say "pictures in the saved project, its own included: $count"; Check 'drop in the image editor: the three good images are layers of the saved project (#220)' ($count -eq 4)
CloseApp

# ---------- Video frames (#221) ----------
python $helper video $data; Copy-Item "$data\recordings\dc-video\display.mp4" 'C:\data-care\frames.mp4'; Check 'a video for the frames made' (Test-Path 'C:\data-care\frames.mp4')
# Opens the window, takes the video and adds a frame at three places. Answers their names.
# A message about a failure stays for long, so each time the places are other ones.
function Frames($shot, $places) {
  Click '^Add$' 'Button'; Click '^Extract Video Frames$'; Click '^Select Video$' 'Button'; Dialog 'C:\data-care\frames.mp4'
  if (-not (WaitFor '^Position in the video$' 20 'Slider')) { Say 'no video in the window' }; Start-Sleep 3
  foreach ($part in $places) {
    $bar = Find '^Position in the video$' 'Slider'; if ($bar) { $r = $bar.Current.BoundingRectangle; [void][U]::SetCursorPos([int]($r.X + $r.Width * $part), [int]($r.Y + $r.Height / 2)); Start-Sleep -Milliseconds 200; Press }; Start-Sleep 2
    Click '^Add Frame$' 'Button'
  }
  Shot $shot; Dump $shot
  $names = @(Els | Where-Object { $_.Current.Name -match '^Frame at ' -and $_.Current.ControlType.ProgrammaticName -match 'Image' } | Sort-Object { $_.Current.BoundingRectangle.X } | ForEach-Object { $_.Current.Name -replace '^Frame at', 'Frame' } | Select-Object -Unique); Say "frames: $($names -join ', ')"; $names
}
function Open { [bool](Find '^(Cancel|Importing.*|Import \d Frames?)$' 'Button') }
Launch; [void](WaitFor '^DC Alpha$' 30 'Image'); $before = Rows
$names = @(Frames 'a4-frames' 0.2, 0.5, 0.8); Check 'three frames are picked' ($names.Count -eq 3)
Hold block "`"$data`"" 2 $sign; Click '^Import 3 Frames$' 'Button'
$text = Message '^Frame .*(was|were) not added' 'a4-one-failed' 25; $new = @(Added $before 2); Start-Sleep 1
Check 'one frame cannot be saved: the message names only that one (#221)' ($text -match [regex]::Escape($names[1]) -and $text -notmatch [regex]::Escape($names[0]) -and $text -notmatch [regex]::Escape($names[2]))
Check 'one frame cannot be saved: the two others are in the gallery database (#221)' ((@($new.name | Sort-Object) -join ',') -eq "$($names[0]),$($names[2])")
Check 'one frame cannot be saved: the window does not hang on "Importing" (#221)' (-not (Open)); Shot 'a4-after'
if (Open) { Click '^Cancel$' 'Button' }; Free; $left = (Rows).unfinished; Check 'one frame cannot be saved: nothing of it is left on the disk (#221)' (-not $left)

$names = @(Frames 'a5-frames' 0.3, 0.6, 0.9); Check 'after that the window can be used again (#221)' ($names.Count -eq 3)
$before = Rows; icacls "$data\thumbnails" /deny '*S-1-1-0:(AD)' | Out-Null; Say "no new folders allowed: $LASTEXITCODE"
Click '^Import 3 Frames$' 'Button'; $text = Message "$($names[0]).*(was|were) not added" 'a5-all-failed' 25; Start-Sleep 1
Check 'no frame can be saved: the message names all three (#221)' (@($names | Where-Object { $text -match [regex]::Escape($_) }).Count -eq 3)
$button = Find '^Import 3 Frames$' 'Button'; Check 'no frame can be saved: the frames stay and can be imported again (#221)' ($button -and $button.Current.IsEnabled -and -not (Find '^Importing')); Shot 'a5-after'
Check 'no frame can be saved: no project and no folder is left (#221)' (@((Rows).projects).Count -eq @($before.projects).Count -and @((Rows).disk).Count -eq @($before.disk).Count)
icacls "$data\thumbnails" /remove:d '*S-1-1-0' | Out-Null; Say "new folders allowed: $LASTEXITCODE"
Click '^Import 3 Frames$' 'Button'; $new = @(Added $before 3)
Check 'the second try adds all three and closes the window (#221)' ((@($new.name | Sort-Object) -join ',') -eq ($names -join ',') -and -not (Open)); Shot 'a5-second-try'
if (Open) { Click '^Cancel$' 'Button' }; CloseApp

# ---------- An image whose entry the database refuses ----------
$lost = (Pictures 'lost')[0]; Launch; [void](WaitFor '^DC Alpha$' 30 'Image'); $before = Rows; python $mine fail $data insert
AddImage @($lost); $text = Message 'could not|not added|failed' 'a6-refused' 10; $shown = [bool](Find '^lost-good1\.png$' 'Image'); $now = Rows; python $mine heal $data; CloseApp
Launch; [void](WaitFor '^DC Alpha$' 30 'Image'); Start-Sleep 2; Shot 'a6-restart'
Check 'the database refuses an image: the app says that the library could not be saved (#253)' ($text -match 'could not be (read or )?saved')
Say "SEEN: an image whose database entry is refused: message '$text', shown in the gallery $shown, in the database $(@($now.projects | Where-Object name -eq 'lost-good1.png').Count), folders without an entry $(@($now.disk | Where-Object { $_ -notin $now.projects.id }).Count), shown after a restart $([bool](Find '^lost-good1\.png$' 'Image'))"
CloseApp
