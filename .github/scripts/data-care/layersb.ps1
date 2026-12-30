# Image editor: paste (#194), the page of an AI result (#193), one AI edit at a
# time and undo of Auto-rename (#217). Dot-sourced by data-care-windows.ps1.
# Remove Background runs with the local model that the app downloads by itself:
# no account and no key.
$mine = "$PSScriptRoot\layersa.py"; $png = 'C:\data-care\clip.png'
function Stack($id, $page = 0) { $text = python $mine stack $data $id $page; Say "saved $id page $($page + 1): $text"; $text | ConvertFrom-Json }
function Rows { @(Els | Where-Object { $_.Current.ControlType.ProgrammaticName -match 'Button' -and $_.Current.Name -match '(DC \w+|Background|Image)$' -and $_.Current.BoundingRectangle.X -ge 1560 -and $_.Current.BoundingRectangle.Y -gt 125 } | Sort-Object { $_.Current.BoundingRectangle.Y } | ForEach-Object { $_.Current.Name }) }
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
Keys '^v'
# The first paste asks "http://tauri.localhost wants to see text and images copied to the clipboard".
# That window is not in the list of the app's controls. Without it, the click is on the empty edge of the canvas.
Start-Sleep 3; Shot '20-ask'; $named = New-Object Windows.Automation.PropertyCondition $AE::NameProperty, 'Allow'
$ask = $AE::RootElement.FindFirst($DESC, $named); Say "the window asks for the clipboard: $([bool]$ask)"
if ($ask) { $x, $y = Middle $ask; [void][U]::SetCursorPos($x, $y); Start-Sleep -Milliseconds 300; Press } else { ClickAt 269 170 }
Start-Sleep 4; Shot '20-pasted'; Dump '20-pasted'; Say "rows: $((Rows) -join ', ')"
Save 'dc-paste'; $s = Stack 'dc-paste'
Check 'Ctrl+V after the copy of a layer brings the layer, not the picture (#194)' (Eq $s.layers ('Background', 'DC Box', 'DC Box'))
Check 'the paste of a layer adds no project (#194)' ((Db).thumbnails.Count -eq $projects)
Check 'the copied layer took the place of the picture on the Windows clipboard (#194)' (-not $board.image)
# The same with the menu on the canvas: the DC Box just pasted is at 270, 210 of the page, which starts at 172, 172.
CopyPicture; ClickAt 540 445 -Right; Click '^Copy$'; Start-Sleep 1
ClickAt 1200 750 -Right; Click '^Paste$'; Start-Sleep 4; Shot '21-pasted-menu'; Save 'dc-paste'; $s = Stack 'dc-paste'
Check 'Copy and Paste in the canvas menu bring the layer, and no project (#194)' ((Eq $s.layers ('Background', 'DC Box', 'DC Box', 'DC Box')) -and (Db).thumbnails.Count -eq $projects)
# The other way round: the picture is copied last.
CopyPicture; Keys '^v'; Start-Sleep 5; Shot '22-picture'; Dump '22-picture'; Save 'dc-paste'; $s = Stack 'dc-paste'
Check 'a picture copied after the layer is pasted as a picture (#194)' ($s.layers.Count -eq 5 -and $s.types[-1] -eq 'image')
Say "projects: $projects before, $((Db).thumbnails.Count) after the picture"
CloseApp

# ---------- An AI edit and a page change (#193), one edit at a time (#217) ----------
# Upscale runs on this machine, without an account. It needs Vulkan: a runner has no
# graphics card, so Windows gets the software one that comes with WebView2.
$view = Get-ChildItem "${env:ProgramFiles(x86)}\Microsoft\EdgeWebView\Application\*\vk_swiftshader_icd.json" -EA SilentlyContinue | Select-Object -Last 1
if ($view) {
  $env:PATH += ";$($view.DirectoryName)"; New-Item 'HKLM:\SOFTWARE\Khronos\Vulkan\Drivers' -Force | Out-Null
  New-ItemProperty 'HKLM:\SOFTWARE\Khronos\Vulkan\Drivers' -Name $view.FullName -Value 0 -PropertyType DWord -Force | Out-Null
}
Say "software Vulkan: $($view.FullName)"
$running = '^(Downloading upscaler|Upscaling)'
OpenProject 'DC Pages' 'DC Other'; ClickAt 807 938; Check 'page 2 with its picture opens' ([bool](WaitFor 'DC Photo$' 10 'Button')); Shot '23-pages'
Click 'DC Photo$' 'Button'; Click '^Upscale Layer$' 'Button'; Start-Sleep 1; Click '^2. Photo$' 'MenuItem'; $start = Get-Date
Check 'Upscale runs' ([bool](WaitFor $running 15)); Shot '23-running'
ClickAt 572 512 -Right; Click '^Remove Background$'; $second = Message 'Another AI edit is still running' '23-second' 6
# This message takes the place of the message of the running edit, so the end of the first edit shows that it still ran.
$still = -not (Find '^Upscaled|ailed|rror')
if ($still) { Check 'a second edit from the canvas menu is refused with a message while the first runs (#217)' ($second -ne '') } else { Check 'the first edit runs long enough for a second one' $false }
ClickAt 691 938; $there = [bool](WaitFor 'DC Other$' 10 'Button'); $still = -not (Find '^Upscaled|ailed|rror'); Shot '23-other-page'; Dump '23-other-page'
Check 'page 1 is on the screen while the edit of the picture on page 2 runs' ($there -and $still)
$end = WaitFor '^Upscaled|ailed|rror' 900; Say "end after $([int]((Get-Date) - $start).TotalSeconds) s: $(if ($end) { $end.Current.Name })"; Start-Sleep 2; Shot '23-done'; Dump '23-done'
Check 'the edit ended well' ([bool](Find '^Upscaled'))
$rows = Rows; Check "page 1 is still on the screen, without the result: $($rows -join ', ') (#193)" (Eq $rows ('DC Other', 'Background'))
Save 'dc-pages'; $one = Stack 'dc-pages' 0; $two = Stack 'dc-pages' 1
Check 'saved: page 1 has nothing new (#193)' (Eq $one.layers ('Background', 'DC Other'))
Check 'saved: the result is on page 2, over its picture, and only once (#193)' (Eq $two.layers ('Background', 'DC Photo', 'Image'))
$a, $b = $two.boxes[1], $two.boxes[-1]
Check 'the result lies on its picture (#193)' ($two.layers.Count -eq 3 -and $a.x -eq $b.x -and $a.y -eq $b.y -and $a.width -eq $b.width -and $a.height -eq $b.height)
ClickAt 807 938; if (-not (WaitFor 'DC Photo$' 5 'Button')) { Start-Sleep 6; ClickAt 807 938; [void](WaitFor 'DC Photo$' 5 'Button') }
Shot '23-page-two'; $rows = Rows; Check "page 2 shows the result above its picture: $($rows -join ', ') (#193)" (Eq $rows ('Image', 'DC Photo', 'Background'))
Keys '^z'; Start-Sleep 2; Shot '23-undone'; Save 'dc-pages'
Check 'one undo takes the result off page 2 (#193)' (Eq (Stack 'dc-pages' 1).layers ('Background', 'DC Photo'))
CloseApp

# Remove Background with the model that the app downloads by itself, as it is set at first.
OpenProject 'DC Pages' 'DC Other'; ClickAt 807 938; [void](WaitFor 'DC Photo$' 10 'Button'); Click 'DC Photo$' 'Button'; Keys 'x'
$end = WaitFor '^Background removed|ailed|rror' 240; $said = if ($end) { $end.Current.Name }; Shot '24-removed'; Dump '24-removed'
Check "Remove Background with the local model ends well: $said" ($said -match '^Background removed')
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
