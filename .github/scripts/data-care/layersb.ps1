# Image editor: paste (#194), the page of an AI result (#193), one AI edit at a
# time and undo of Auto-rename (#217). Dot-sourced by data-care-windows.ps1.
# Remove Background runs with the local model that the app downloads by itself:
# no account and no key.
$mine = "$PSScriptRoot\layersa.py"; $png = 'C:\data-care\clip.png'
function Stack($id, $page = 0) { $text = python $mine stack $data $id $page; Say "saved $id page $($page + 1): $text"; $text | ConvertFrom-Json }
function Rows { @(Els | Where-Object { $_.Current.ControlType.ProgrammaticName -match 'Button' -and $_.Current.Name -match '(DC \w+|Background|Image)$' -and $_.Current.BoundingRectangle.X -ge 1560 } | Sort-Object { $_.Current.BoundingRectangle.Y } | ForEach-Object { $_.Current.Name }) }
function OpenProject($name, $row) { Launch; $tile = WaitFor "^$name$" 30 'Image'; if ($tile) { ClickEl $tile }; [void](WaitFor "$row$" 30 'Button'); Start-Sleep 3 }
function Save($id) {
  $file = "$data\thumbnails\$id\layers.json"; $old = (Get-Item $file).LastWriteTimeUtc; Keys '^s'
  foreach ($i in 1..30) { if ((Get-Item $file).LastWriteTimeUtc -ne $old) { Start-Sleep 2; return }; Start-Sleep -Milliseconds 500 }
  Say "nothing saved for $id"
}
function Eq($a, $b) { (@($a) -join ',') -eq (@($b) -join ',') }
function ClickAt($x, $y, [switch]$Right) { Front; [void][U]::SetCursorPos($x, $y); Start-Sleep -Milliseconds 300; Press -Right:$Right }
# Another program copies a picture; what is on the Windows clipboard now.
function CopyPicture { powershell -NoProfile -STA -Command "Add-Type -AssemblyName System.Windows.Forms, System.Drawing; [Windows.Forms.Clipboard]::SetImage([Drawing.Image]::FromFile('$png'))"; Say "copied a picture: $(Board | ConvertTo-Json -Compress)" }
function Board { powershell -NoProfile -STA -Command "Add-Type -AssemblyName System.Windows.Forms, System.Drawing; @{ image = [Windows.Forms.Clipboard]::ContainsImage(); text = [Windows.Forms.Clipboard]::GetText() } | ConvertTo-Json -Compress" | ConvertFrom-Json }

python $mine pictures $data $png; Check 'projects with pictures made' ($LASTEXITCODE -eq 0)

# ---------- Paste (#194) ----------
OpenProject 'DC Paste' 'DC Box'; $projects = (Db).thumbnails.Count
CopyPicture; Check 'a picture is on the Windows clipboard' (Board).image
Click 'DC Box$' 'Button'; Keys '^c'; Start-Sleep 1; $board = Board; Say "after the copy of a layer: $($board | ConvertTo-Json -Compress)"
Keys '^v'; Start-Sleep 4; Shot '20-pasted'; Dump '20-pasted'; Say "rows: $((Rows) -join ', ')"
Save 'dc-paste'; $s = Stack 'dc-paste'
Check 'Ctrl+V after the copy of a layer brings the layer, not the picture (#194)' (Eq $s.layers ('Background', 'DC Box', 'DC Box'))
Check 'the paste of a layer adds no project (#194)' ((Db).thumbnails.Count -eq $projects)
Check 'the copied layer took the place of the picture on the Windows clipboard (#194)' (-not $board.image)
# The same with the menu on the canvas: DC Box is at 250, 190 of the page, which starts at 172, 172.
CopyPicture; ClickAt 440 380 -Right; Click '^Copy$' 'MenuItem'; Start-Sleep 1
ClickAt 1200 750 -Right; Click '^Paste$' 'MenuItem'; Start-Sleep 4; Shot '21-pasted-menu'; Save 'dc-paste'; $s = Stack 'dc-paste'
Check 'Copy and Paste in the canvas menu bring the layer, and no project (#194)' ((Eq $s.layers ('Background', 'DC Box', 'DC Box', 'DC Box')) -and (Db).thumbnails.Count -eq $projects)
# The other way round: the picture is copied last.
CopyPicture; Keys '^v'; Start-Sleep 5; Shot '22-picture'; Dump '22-picture'; Save 'dc-paste'; $s = Stack 'dc-paste'
Check 'a picture copied after the layer is pasted as a picture (#194)' ($s.layers.Count -eq 5 -and $s.types[-1] -eq 'image')
Say "projects: $projects before, $((Db).thumbnails.Count) after the picture"
CloseApp

# ---------- Remove Background and a page change (#193), one edit at a time (#217) ----------
OpenProject 'DC Pages' 'DC Photo'; Shot '23-pages'
Click 'DC Photo$' 'Button'; Keys 'x'; $start = Get-Date
$busy = [bool](WaitFor '^Removing background' 15); Shot '23-running'; Dump '23-running'; Check 'Remove Background runs with the local model' $busy
ClickAt 572 512 -Right; Click '^Remove Background$' 'MenuItem'
Check 'a second edit from the canvas menu is refused with a message while the first runs (#217)' ((Message 'Another AI edit is still running' '23-second' 6) -ne '')
$running = [bool](Find '^Removing background'); ClickAt 807 938; $there = [bool](WaitFor 'DC Other$' 10 'Button'); $still = [bool](Find '^Removing background'); Shot '23-other-page'; Dump '23-other-page'
Say "running before the page change: $running, page 2 on the screen: $there, still running there: $still"
$end = WaitFor '^(Background removed|Failed to remove background)|(rror|ailed)' 240; Say "end after $([int]((Get-Date) - $start).TotalSeconds) s: $(if ($end) { $end.Current.Name })"; Start-Sleep 2; Shot '23-done'; Dump '23-done'
if ($there -and $still -and (Find '^Background removed$')) {
  $rows = Rows
  Check "page 2 is still on the screen, without the result: $($rows -join ', ') (#193)" ($rows.Count -eq 2 -and -not ($rows -match 'Image|DC Photo'))
  Save 'dc-pages'; $one = Stack 'dc-pages' 0; $two = Stack 'dc-pages' 1
  Check 'saved: the result is on page 1, over its picture, and only once (#193, #217)' (Eq $one.layers ('Background', 'DC Photo', 'Image'))
  Check 'saved: page 2 has nothing new (#193)' (Eq $two.layers ('Background', 'DC Other'))
  $a, $b = $one.boxes[1], $one.boxes[-1]
  Check 'the result lies on its picture: same left side and width, same middle (#193)' ($a.x -eq $b.x -and $a.width -eq $b.width -and [Math]::Abs($a.y + $a.height / 2 - $b.y - $b.height / 2) -lt 1)
  ClickAt 691 938; [void](WaitFor 'DC Photo$' 10 'Button'); Start-Sleep 1; Shot '23-page-one'; $rows = Rows; Check "page 1 shows the result: $($rows -join ', ') (#193)" ([bool]($rows -match 'Image$'))
  Keys '^z'; Start-Sleep 2; Shot '23-undone'; Save 'dc-pages'
  Check 'one undo takes the result off page 1 (#193)' (Eq (Stack 'dc-pages' 0).layers ('Background', 'DC Photo'))
} else { Check 'the edit ran on after the page change and ended well (#193)' $false }
CloseApp

# ---------- Auto-rename (#217) ----------
# Texts and shapes get their names without AI, through the same step that takes the names of an AI.
function Rename($item) { ClickAt 1675 495; Start-Sleep 1; Shot "24-menu-$($item -replace '\W', '')"; Click "^$item$" 'MenuItem'; Start-Sleep 2 }
$old = 'Background', 'DC Box', 'DC Caption'
OpenProject 'DC Names' 'DC Caption'
Rename 'All layers'; Shot '24-all'; Dump '24-all'; Save 'dc-names'; $s = Stack 'dc-names'
Check "Auto-rename of all layers gives new names: $($s.layers -join ', ') (#217)" (Eq $s.layers ('#ffffff rect', '#3060c0 rect', 'Hello there'))
Click 'Hello there$' 'Button'; Keys '^z'; Start-Sleep 1; Shot '24-all-undone'; Save 'dc-names'
Check 'one undo gives all the old names back (#217)' (Eq (Stack 'dc-names').layers $old)
Click 'DC Box$' 'Button'; Rename 'Active layer'; Shot '24-one'; Save 'dc-names'
Check 'Auto-rename of the active layer changes only that one (#217)' (Eq (Stack 'dc-names').layers ('Background', '#3060c0 rect', 'DC Caption'))
Keys '^z'; Start-Sleep 1; Save 'dc-names'
Check 'one undo gives its old name back (#217)' (Eq (Stack 'dc-names').layers $old)
NotTested 'a name that an AI makes for a picture layer, and its undo (#217)' 'it needs an AI provider'
CloseApp
