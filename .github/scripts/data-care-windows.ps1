# Backup, trash and wipe on an installed copy with throwaway data (called by
# data-care-test.yml). A new installation on a test machine, never a real one:
# it deletes the app's data folder.
#
# 1. Old release: install, make the data (data-care.py), open it.
# 2. New build over it: the data is still there, Settings shows the version.
# 3. A damaged project is not duplicated flat, a whole one is.
# 4. Trash: a file in use stops a move, a restore and a delete with a message
#    and keeps the entry. Deleted for good takes versions and recovery along.
# 5. Backup: past every limit of the old restore, recordings included.
# 6. Wipe: a file in use is reported. After it only recordings and presets stay.
# 7. Restore into an empty data folder, as on a new computer: every file by hash.
# 8. Video editor and recorder: drags that end outside their row, keys in an
#    open dialog, a recording cut off by a crash, a screenshot folder that is gone.
# 9. Image editor: a background behind a text, undo, a locked background.
# Every part does 1 and 2. Then "projects" does 3 and 4, "backup" 5 and 7 (with
# gigabytes of recordings), "wipe" 6, "video" 8, "image" 9, so that they can run side by side.
# Screenshots and control listings go to $Out. Exit code 1 when a check fails.
param(
  [Parameter(Mandatory)][string]$OldSetup,
  [Parameter(Mandatory)][string]$NewSetup,
  [Parameter(Mandatory)][string]$Out,
  [Parameter(Mandatory)][ValidateSet('projects', 'backup', 'wipe', 'video', 'image')][string]$Part
)
$ErrorActionPreference = 'Continue'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing, UIAutomationClient, UIAutomationTypes
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class U { [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
[DllImport("user32.dll")] public static extern void mouse_event(int f, int x, int y, int d, int e);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); }
"@
New-Item -ItemType Directory -Force $Out | Out-Null; $Out = (Resolve-Path $Out).Path
$AE = [Windows.Automation.AutomationElement]; $DESC = [Windows.Automation.TreeScope]::Descendants
$app = "$env:LOCALAPPDATA\Backstage\backstage.exe"
$data = "$env:APPDATA\com.backstage.desktop"
$cache = "$env:LOCALAPPDATA\com.backstage.desktop"
$helper = "$PSScriptRoot\data-care.py"
$zip = 'C:\data-care\backup.zip'
$mark = 'data-care-throwaway'
$script:fails = 0

function Say($s) { Write-Host "[$(Get-Date -Format HH:mm:ss)] $s" }
function Check($n, $ok) { if ($ok) { Say "PASS $n" } else { $script:fails++; Say "FAIL $n"; Shot "fail-$script:fails"; Dump "fail-$script:fails" } }
function Proc { Get-Process backstage -EA SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1 }
function Win { $p = Proc; if ($p) { $AE::FromHandle($p.MainWindowHandle) } }
function Els { $w = Win; if ($w) { foreach ($e in $w.FindAll($DESC, [Windows.Automation.Condition]::TrueCondition)) { try { if ($e.Current.Name) { $e } } catch {} } } }
# The last match: a dialog or menu is drawn after the page it covers.
function Find($rx, $type = '') { Els | Where-Object { $_.Current.Name -match $rx -and (-not $type -or $_.Current.ControlType.ProgrammaticName -match $type) } | Select-Object -Last 1 }
function WaitFor($rx, $sec = 20, $type = '') { $t = Get-Date; while (((Get-Date) - $t).TotalSeconds -lt $sec) { $e = Find $rx $type; if ($e) { return $e }; Start-Sleep -Milliseconds 300 }; $null }
function Front { $p = Proc; if ($p) { [void][U]::ShowWindow($p.MainWindowHandle, 3); [void][U]::SetForegroundWindow($p.MainWindowHandle) } }
function ClickEl($e, [switch]$Right) {
  Front; Start-Sleep -Milliseconds 200
  try { $e.GetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern).ScrollIntoView(); Start-Sleep -Milliseconds 300 } catch {}
  $r = $e.Current.BoundingRectangle
  [void][U]::SetCursorPos([int]($r.X + $r.Width / 2), [int]($r.Y + $r.Height / 2)); Start-Sleep -Milliseconds 200
  if ($Right) { [U]::mouse_event(8, 0, 0, 0, 0); [U]::mouse_event(16, 0, 0, 0, 0) } else { [U]::mouse_event(2, 0, 0, 0, 0); [U]::mouse_event(4, 0, 0, 0, 0) }
  Start-Sleep -Milliseconds 700
}
function Click($rx, $type = '', $sec = 15) { $e = WaitFor $rx $sec $type; if ($e) { ClickEl $e; Say "click $rx" } else { Say "no element to click: $rx"; Shot "missing-$($rx -replace '\W', '')"; Dump "missing-$($rx -replace '\W', '')" } }
function Menu($project, $item) { $e = WaitFor "^$project$" 15 'Image'; if ($e) { ClickEl $e -Right }; Click "^$item$" 'MenuItem' }
function Shot($n) { $s = [Windows.Forms.SystemInformation]::VirtualScreen; $b = New-Object Drawing.Bitmap $s.Width, $s.Height; $g = [Drawing.Graphics]::FromImage($b); $g.CopyFromScreen($s.Left, $s.Top, 0, 0, $b.Size); $b.Save("$Out\$n.png"); $g.Dispose(); $b.Dispose() }
function Dump($n) { Els | ForEach-Object { "$($_.Current.ControlType.ProgrammaticName -replace 'ControlType.','') $($_.Current.Name)" } | Set-Content "$Out\$n.txt" }
# Waits for a message, takes its picture and answers its text.
function Message($rx, $shot, $sec = 20) { $e = WaitFor $rx $sec; $text = if ($e) { $e.Current.Name }; Shot $shot; Dump $shot; Say "message: $text"; "$text" }
# While Settings is open, Windows does not list the messages under it, so they
# are read from pictures. Takes one each second until $done, then four more.
function Toast($rx, $shot, [scriptblock]$done, $sec = 60) {
  $t = Get-Date; $n = 0
  while (((Get-Date) - $t).TotalSeconds -lt $sec) { Shot "ring-$($n++ % 8)"; if (& $done) { break }; Start-Sleep 1 }
  foreach ($i in 1..4) { Shot "ring-$($n++ % 8)"; Start-Sleep -Milliseconds 400 }
  $pictures = Get-ChildItem "$Out\ring-*.png" | Sort-Object LastWriteTime -Descending | ForEach-Object FullName
  $read = python $helper read $rx @pictures | ConvertFrom-Json
  if ($read.found) { Copy-Item $read.picture "$Out\$shot.png" }; Remove-Item $pictures
  Say "message after $([int]((Get-Date) - $t).TotalSeconds) s: $($read.text)"; if ($read.found) { $read.text -replace ' ', '' } else { '' }
}
function ToastClick($text) {
  foreach ($try in 1..4) {
    Shot 'toast'; $read = python $helper read $text "$Out\toast.png" | ConvertFrom-Json
    if ($read.found) { [void][U]::SetCursorPos($read.x, $read.y); Start-Sleep -Milliseconds 200; [U]::mouse_event(2, 0, 0, 0, 0); [U]::mouse_event(4, 0, 0, 0, 0); Say "click $text"; return }
    Start-Sleep 1
  }
  Say "no message to click: $text"
}
function CloseApp { Get-Process backstage -EA SilentlyContinue | ForEach-Object { [void]$_.CloseMainWindow() }; Start-Sleep 6; Get-Process backstage -EA SilentlyContinue | Stop-Process -Force; Start-Sleep 2 }
function Launch { Start-Process $app; [void](WaitFor '.' 60 'Document'); Start-Sleep 8; Front }
function Restarted($id) { foreach ($i in 1..60) { $p = Proc; if ($p -and $p.Id -ne $id) { Start-Sleep 8; return $true }; Start-Sleep 1 }; $false }
function Install($f) { $p = Start-Process $f -ArgumentList '/S' -Wait -PassThru; Start-Sleep 5; Say "installed $(Split-Path $f -Leaf) exit=$($p.ExitCode) version=$((Get-Item $app -EA SilentlyContinue).VersionInfo.ProductVersion)" }
function Lock($path) { Say "in use: $path"; [IO.File]::Open("$data\$path", 'Open', 'Read', 'None') }
function Db { python $helper db $data | ConvertFrom-Json }
function Hash($n) { python $helper hash $data "$Out\$n.json" }
function Same($a, $b) { $text = python $helper compare "$Out\$a.json" "$Out\$b.json" @args; $ok = $LASTEXITCODE -eq 0; Say "$a and ${b}: $text"; $ok }
function Marked($file) { [bool](Select-String -Path "$data\$file" -SimpleMatch $mark -Quiet -EA SilentlyContinue) }
function Storage { Click '^Settings$' 'Button'; Start-Sleep 2; Click '^Storage$' 'TabItem'; Start-Sleep 2 }
function Trash { Click '^Trash$' 'Button'; Start-Sleep 2 }
function Path($path) { Start-Sleep 4; [Windows.Forms.SendKeys]::SendWait('^a'); [Windows.Forms.SendKeys]::SendWait($path); Start-Sleep 1; Shot "dialog-$(Get-Date -Format HHmmss)"; [Windows.Forms.SendKeys]::SendWait('{ENTER}'); Start-Sleep 1 }
function Confirm($button) { Click "^$button$" 'Button'; Start-Sleep 1; Click "^$button$" 'Button' }

# Dragging with the real mouse: $dx and $dy from the middle of $e, held for a moment at $via.
function Glide($x, $y) { $p = [Windows.Forms.Cursor]::Position; foreach ($i in 1..25) { [void][U]::SetCursorPos([int]($p.X + ($x - $p.X) * $i / 25), [int]($p.Y + ($y - $p.Y) * $i / 25)); Start-Sleep -Milliseconds 15 } }
function Middle($e) { $r = $e.Current.BoundingRectangle; @([int]($r.X + $r.Width / 2), [int]($r.Y + $r.Height / 2)) }
function Drag($e, $dx, $toY = 0, $shot = '') {
  Front; Start-Sleep -Milliseconds 300; $x, $y = Middle $e; if (-not $toY) { $toY = $y }
  [void][U]::SetCursorPos($x, $y); Start-Sleep -Milliseconds 200; [U]::mouse_event(2, 0, 0, 0, 0); Start-Sleep -Milliseconds 100
  Glide ($x + $dx / 2) (($y + $toY) / 2); Start-Sleep -Milliseconds 200; Glide ($x + $dx) $toY; if ($shot) { Shot $shot }
  [U]::mouse_event(4, 0, 0, 0, 0); Start-Sleep 3; Say "drag by $dx to height $toY"
}
function Edit { $text = python $helper edit $data; Say "saved edit: $text"; $text | ConvertFrom-Json }
function Keys($keys) { [Windows.Forms.SendKeys]::SendWait($keys); Start-Sleep -Milliseconds 400 }
# Looks in every window of the app: the capture toolbar is one of its own.
function Anywhere($rx, $sec = 15) {
  $t = Get-Date
  while (((Get-Date) - $t).TotalSeconds -lt $sec) {
    foreach ($id in (Get-Process backstage -EA SilentlyContinue).Id) {
      $mine = New-Object Windows.Automation.PropertyCondition $AE::ProcessIdProperty, $id
      foreach ($w in $AE::RootElement.FindAll([Windows.Automation.TreeScope]::Children, $mine)) { foreach ($e in $w.FindAll($DESC, [Windows.Automation.Condition]::TrueCondition)) { try { if ($e.Current.Name -match $rx) { return $e.Current.Name } } catch {} } }
    }
    Start-Sleep -Milliseconds 300
  }
  ''
}
function Colors($shot) { Start-Sleep 1; Shot $shot; $text = python $helper colors "$Out\$shot.png"; Say "colors: $text"; $text | ConvertFrom-Json }
function At($box) { [void][U]::SetCursorPos([int](($box.left + $box.right) / 2), [int](($box.top + $box.bottom) / 2)); Start-Sleep -Milliseconds 300 }
function Press([switch]$Right) { if ($Right) { [U]::mouse_event(8, 0, 0, 0, 0); [U]::mouse_event(16, 0, 0, 0, 0) } else { [U]::mouse_event(2, 0, 0, 0, 0); Start-Sleep -Milliseconds 60; [U]::mouse_event(4, 0, 0, 0, 0) }; Start-Sleep -Milliseconds 900 }
function Behind($c) { $c.red -and $c.green -and $c.red.left -le $c.green.left -and $c.red.right -ge $c.green.right -and $c.red.top -le $c.green.top -and $c.red.bottom -ge $c.green.bottom }
# Whether the menu of the text on the canvas says that it is locked.
function Locked { At (Colors '09-menu').red; Press -Right; $found = [bool](WaitFor '^Unlock Layer$' 3); Keys '{ESC}'; $found }
function Takes { Get-ChildItem "$data\recordings" -Directory | Where-Object Name -notlike 'dc-*' }

try { Set-DisplayResolution -Width 1920 -Height 1080 -Force -EA Stop } catch { Say "screen size not changed: $_" }
Say "screen $([Windows.Forms.SystemInformation]::VirtualScreen.Size)"
python -m pip install --quiet --disable-pip-version-check pillow rapidocr-onnxruntime
CloseApp; Remove-Item $data, $cache, (Split-Path $zip) -Recurse -Force -EA SilentlyContinue
New-Item -ItemType Directory -Force (Split-Path $zip) | Out-Null

# ---------- 1. Old release with data ----------
Install (Resolve-Path $OldSetup).Path
Launch; if (Find 'Skip setup') { Click 'Skip setup' 'Button' }; Start-Sleep 3; CloseApp
Check 'old release made its database' (Test-Path "$data\gallery.db")
python $helper seed $data $(if ($Part -eq 'backup') { 'big' } else { 'small' }); Check 'throwaway data made' ($LASTEXITCODE -eq 0)
Launch; Check 'old release shows the projects' ([bool](WaitFor '^DC Alpha$' 30 'Image')); Shot '01-old'; Dump '01-old'; CloseApp
Hash 'h1-old'

# ---------- 2. New build over it ----------
Install (Resolve-Path $NewSetup).Path
$version = (Get-Item $app).VersionInfo.ProductVersion
Launch
Check 'after the update the projects are there' ([bool](WaitFor '^DC Alpha$' 30 'Image') -and [bool](Find '^DC Beta$' 'Image')); Shot '02-updated'; Dump '02-updated'
Click '^Settings$' 'Button'; Start-Sleep 2; Click '^Updates$' 'TabItem'
Check "Settings shows version $version" ([bool](WaitFor "Current version: $([regex]::Escape($version))" 15)); Shot '02-version'
CloseApp; Hash 'h2-updated'
Check 'the update left every file as it was' (Same 'h1-old' 'h2-updated')
Check 'the update kept settings, license and presets' ((Marked 'settings.json') -and (Marked 'license.json') -and (Marked 'presets.json'))
Check 'the update kept the recording in the list' ((Db).recordings -contains 'dc-recording')

if ($Part -eq 'projects') {
# ---------- 3. Duplicate (#217) ----------
Launch
Menu 'DC Damaged' 'Duplicate'
Check 'a damaged project says there is no copy' ((Message 'could not be read' '03-damaged') -match 'no copy')
Check 'a damaged project got no copy' ((Db).thumbnails.Count -eq 3 -and (Get-ChildItem "$data\thumbnails").Count -eq 3)
Menu 'DC Beta' 'Duplicate'; Start-Sleep 3; Shot '03-copy'
$copy = (Db).thumbnails | Where-Object { $_ -notlike 'dc-*' } | Select-Object -First 1
Check 'a whole project got a copy with its layers' ($copy -and (Get-FileHash "$data\thumbnails\$copy\layers.json").Hash -eq (Get-FileHash "$data\thumbnails\dc-beta\layers.json").Hash)

# ---------- 4. Trash (#214, #215) ----------
$busy = Lock 'thumbnails\dc-alpha\layers.json'
Menu 'DC Alpha' 'Delete'; Click '^Delete$' 'Button'
Check 'move to trash with a file in use shows a message' ((Message 'Could not move the project' '04-move-busy') -ne '')
Check 'the project is still in the gallery' ((Db).thumbnails -contains 'dc-alpha' -and (Test-Path "$data\thumbnails\dc-alpha\full.webp"))
$busy.Dispose()
Menu 'DC Alpha' 'Delete'; Click '^Delete$' 'Button'; Start-Sleep 3
Check 'the project is in the trash' ((Db).trash -contains 'dc-alpha' -and (Test-Path "$data\trash\dc-alpha\full.webp") -and -not (Test-Path "$data\thumbnails\dc-alpha"))
Trash
$busy = Lock 'trash\dc-alpha\layers.json'
Confirm 'Restore All'
Check 'restore with a file in use shows a message' ((Message 'could not be moved or deleted' '04-restore-busy') -ne '')
$rows = Db; Check 'only the project in use is still in the trash' (($rows.trash -join ',') -eq 'dc-alpha' -and $rows.thumbnails -contains 'dc-trashed' -and (Test-Path "$data\trash\dc-alpha\full.webp"))
$busy.Dispose(); Start-Sleep 2
Confirm 'Restore All'; Start-Sleep 3; Shot '04-restored'
$rows = Db; Check 'the second restore brings it back' ($rows.trash.Count -eq 0 -and $rows.thumbnails -contains 'dc-alpha' -and (Test-Path "$data\thumbnails\dc-alpha\full.webp"))
Check 'its versions and recovery copy are still there' ((Test-Path "$data\revisions\dc-alpha\dc-alpha-rev1.json") -and (Test-Path "$data\recovery\dc-alpha.json"))
CloseApp; Launch
Menu 'DC Alpha' 'Delete'; Click '^Delete$' 'Button'; Start-Sleep 3; Trash
$busy = Lock 'trash\dc-alpha\layers.json'
Confirm 'Empty Trash'
Check 'delete for good with a file in use shows a message' ((Message 'could not be moved or deleted' '04-delete-busy') -ne '')
Check 'the entry is still in the trash' ((Db).trash -contains 'dc-alpha')
$busy.Dispose(); Start-Sleep 2
Confirm 'Empty Trash'; Start-Sleep 3; Shot '04-deleted'
$rows = Db
Check 'deleted for good: entry and files are gone' ($rows.trash.Count -eq 0 -and -not (Test-Path "$data\trash\dc-alpha"))
Check 'deleted for good: versions and recovery copy are gone too' (-not (Test-Path "$data\revisions\dc-alpha") -and -not (Test-Path "$data\recovery\dc-alpha.json") -and -not ($rows.project_revisions -like 'dc-alpha*'))
Check 'the other project keeps its versions and recovery copy' ((Test-Path "$data\revisions\dc-beta\dc-beta-rev1.json") -and (Test-Path "$data\recovery\dc-beta.json") -and @($rows.project_revisions -like 'dc-beta*').Count -eq 2)
CloseApp
}

if ($Part -eq 'backup') {
# ---------- 5. Backup (#211, #212) ----------
Launch; Storage; Start-Sleep 5; Say "before the backup: $((Find '^All projects, images').Current.Name)"; Shot '05-storage'; Dump '05-storage'
Click '^Export$' 'Button'; Path $zip
Check 'the backup is made' ((Toast 'Full backup exported|Export failed' '05-backup' { Find '^Export$' 'Button' } 900) -match 'exported')
$held = python $helper zip $zip; Say "backup: $held"; $held = $held | ConvertFrom-Json
Check 'the backup holds the recordings' ($held.recordingFiles -gt 10000 -and $held.recordingBytes -gt 2GB)
Check 'the backup is past every limit of the old restore' ($held.archiveBytes -gt 512MB -and $held.files -gt 10000 -and $held.largestFile -gt 256MB -and $held.totalBytes -gt 2GB)
CloseApp; Hash 'h5-backup'; $rows5 = Db | ConvertTo-Json -Compress

# ---------- 7. Restore on an empty computer (#211) ----------
Remove-Item $data, $cache -Recurse -Force; Check 'the data folder is gone' (-not (Test-Path $data))
Launch; if (Find 'Skip setup') { Click 'Skip setup' 'Button' }; Start-Sleep 3
Storage; $id = (Proc).Id; Click '^Import$' 'Button'; Path $zip; Start-Sleep 2; ToastClick 'Yes, restore backup'
Check 'the backup is restored' ((Toast 'Backup restored|Import failed' '07-restore' { (Find '^Import$' 'Button') -or (Proc).Id -ne $id } 900) -match 'restored')
Check 'the restore restarts the app' (Restarted $id)
Check 'the restored projects show' ([bool](WaitFor '^DC Beta$' 30 'Image')); Shot '07-restored'; Dump '07-restored'
CloseApp; Hash 'h7-restored'
Check 'every restored file is the same (sha256)' (Same 'h5-backup' 'h7-restored')
$rows7 = Db | ConvertTo-Json -Compress; Say "database: $rows7"; Check 'the database has the same entries' ($rows7 -eq $rows5)
Check 'settings, license and presets are back' ((Marked 'settings.json') -and (Marked 'license.json') -and (Marked 'presets.json'))
}

if ($Part -eq 'wipe') {
# ---------- 6. Wipe (#218) ----------
Launch; Storage; $busy = Lock 'thumbnails\dc-beta\layers.json'
Click '^Wipe$' 'Button'; ToastClick 'Yes, delete everything'
Check 'a wipe with a file in use says that it failed' ((Toast 'Wipe failed|Workspace wiped' '06-wipe-busy' { Find '^Wipe$' 'Button' } 40) -match 'Wipefailed.*thumbnails')
$busy.Dispose(); CloseApp; Hash 'h6-busy'; $rows = Db
Check 'the wipe that failed left every file' (Same 'h2-updated' 'h6-busy')
Check 'the wipe that failed left the projects, settings and license' ($rows.thumbnails -contains 'dc-beta' -and (Marked 'settings.json') -and (Marked 'license.json'))
Launch; Check 'the projects still show' ([bool](WaitFor '^DC Beta$' 30 'Image')); Storage; $id = (Proc).Id
Click '^Wipe$' 'Button'; ToastClick 'Yes, delete everything'
Check 'the wipe restarts the app' (Restarted $id); Shot '06-wiped'; Dump '06-wiped'
Check 'the app starts as new' ([bool](WaitFor 'Skip setup' 30))
foreach ($when in 'after the restart', 'after it closed') {
  $rows = Db; $left = foreach ($d in 'thumbnails', 'trash', 'revisions', 'recovery', 'ai-projects') { Get-ChildItem "$data\$d" -Recurse -File -EA SilentlyContinue }
  Check "wiped, ${when}: no project files" (-not $left)
  Check "wiped, ${when}: no projects, trash or versions in the database" (-not ($rows.thumbnails + $rows.trash + $rows.project_revisions))
  Check "wiped, ${when}: settings and license are gone" (-not (Marked 'settings.json') -and -not (Marked 'license.json'))
  if ($when -eq 'after the restart') { CloseApp }
}
Hash 'h6-wiped'
Check 'the wipe kept recordings and presets' ((Same 'h2-updated' 'h6-wiped' 'recordings/' 'preset-images/') -and (Marked 'presets.json'))
}

if ($Part -eq 'video') {
# ---------- 8a. Video editor (#198, #201, #202) ----------
python $helper video $data; Check 'video tools and a video made' ($LASTEXITCODE -eq 0)
Launch; Click '^Open DC Video in the video editor$' 'Button' 30
$zoom = WaitFor '^Zoom 2\.0x, part 1' 40 'Button'; Start-Sleep 3; Shot '08-editor'; Dump '08-editor'
Check 'the video opens with its zoom and titles' ($zoom -and (Find '^Title "DC One"') -and (Find '^Title "DC Two"'))
$x, $y = Middle $zoom; $old = (Edit).zooms[0]
Drag $zoom 150 ($y - 350) '08-zoom-drag'; $new = (Edit).zooms[0]
Check 'a zoom let go above its row stays there and is saved' ($new.start -gt $old.start + 500 -and [Math]::Abs(($new.end - $new.start) - ($old.end - $old.start)) -lt 1)
Glide ($x - 100) $y; Glide ($x + 60) $y; Start-Sleep 3
Check 'the zoom does not follow the pointer that comes back' ((Edit).zooms[0].start -eq $new.start)
$bottom = [Windows.Forms.SystemInformation]::VirtualScreen.Height - 3
Drag (Find '^Resize end of Zoom 2\.0x') 80 $bottom '08-zoom-edge'; $edge = (Edit).zooms[0]
Check 'the edge of a zoom let go below the window stays there and is saved' ($edge.end -gt $new.end + 300 -and $edge.start -eq $new.start)
Glide ($x - 100) $y; Glide ($x + 60) $y; Start-Sleep 3
Check 'the edge does not follow the pointer that comes back' ((Edit).zooms[0].end -eq $edge.end)

$one = Find '^Title "DC One"'; $two = Find '^Title "DC Two"'
$second = ($two.Current.BoundingRectangle.X - $one.Current.BoundingRectangle.X) / 4; Say "one second is $second px"
Drag $one ([int]($second * 9)) 0 '08-title-past'; $lanes = @((Edit).lanes)
Check 'a title passes another one and stays on its lane' ($lanes.Count -eq 1 -and [Math]::Abs((@($lanes[0]) | Where-Object id -eq 'DC One').start - 10000) -lt 500)
Drag (Find '^Title "DC One"') ([int]($second * -4)) 0 '08-title-on'
Check 'only a title let go on a taken spot gets another lane' (@((Edit).lanes).Count -eq 2); Shot '08-titles'

Click '^Title "DC Two"' 'Button'; Start-Sleep 2; $old = Edit | ConvertTo-Json -Depth 9
Click '^Export$' 'Button'; Check 'the Export window is open' ([bool](WaitFor '^Export video$' 15)); Shot '08-export'; Dump '08-export'
foreach ($key in '{DELETE}', '{BACKSPACE}', 's', 't', 'z', '{LEFT}', '{RIGHT}') { Keys $key }; Start-Sleep 3; Shot '08-export-keys'
Check 'keys in the Export window leave the video as it was' ((Edit | ConvertTo-Json -Depth 9) -eq $old)
Keys '{ESC}'; Start-Sleep 2; Keys '{DELETE}'; Start-Sleep 3
Check 'the same key works again once the window is closed' (-not ((Edit).lanes | ForEach-Object { $_ } | Where-Object id -eq 'DC Two')); Shot '08-deleted'
CloseApp

# ---------- 8b. A recording cut off by a crash (#184) ----------
Launch; Keys '%+(1)'; $t = Get-Date; $take = $null
while (-not $take -and ((Get-Date) - $t).TotalSeconds -lt 45) { Start-Sleep 1; $take = Takes | Where-Object { (Test-Path "$_\recording.json") -and (Get-ChildItem "$_\display-*.ts" -EA SilentlyContinue | Where-Object Length -gt 0) } | Select-Object -First 1 }
foreach ($i in 1..5) { Glide 400 300; Glide 1200 700 }; Shot '08-recording'
Check 'the recording runs' ([bool]$take); Get-ChildItem "$take" -EA SilentlyContinue | ForEach-Object { Say "  $($_.Name) $($_.Length)" }
Get-Process backstage | Stop-Process -Force; Start-Sleep 5
Check 'the crash left no project and no ffmpeg' ($take -and -not (Test-Path "$take\project.json") -and -not (Get-Process ffmpeg -EA SilentlyContinue))
Start-Process $app
Check 'the next start says that the recording is recovered' ((Message '^Recording recovered' '08-recovered' 90) -ne '')
Start-Sleep 5; $name = if ($take) { (Get-Content "$take\project.json" -Raw -EA SilentlyContinue | ConvertFrom-Json).name }
Check 'the recovered recording is in the library with its video' ($name -and (Db).recordings -contains $take.Name -and (Get-Item "$take\display.mp4" -EA SilentlyContinue).Length -gt 10000 -and (Find "^Open $([regex]::Escape($name)) in the video editor$"))
Front; Click "^Open $([regex]::Escape("$name")) in the video editor$" 'Button'; Start-Sleep 8; Shot '08-recovered-open'; Dump '08-recovered-open'
Check 'the recovered recording opens in the editor' ([bool](Find '^Timeline$')); CloseApp
Launch; $card = WaitFor "^Open $([regex]::Escape("$name")) in the video editor$" 20 'Button'; if ($card) { ClickEl $card -Right }; Click '^Delete$' 'MenuItem'; Click '^Delete$' 'Button'; Start-Sleep 3; CloseApp
Launch; Start-Sleep 5; Shot '08-after-delete'
Check 'a deleted recording does not come back' ($take -and (Db).recordings -notcontains $take.Name -and -not (Takes))
Check 'the other recordings are still there' ((Db).recordings -contains 'dc-video' -and (Db).recordings -contains 'dc-recording')
CloseApp

# ---------- 8c. Screenshots into a folder that is gone (#210) ----------
$shots = 'C:\data-care\shots'
foreach ($folder in 'Q:\gone\Screenshots', $shots) {
  python $helper capture $data $folder; Launch
  foreach ($kind in @('an area', '%+(s)'), @('a window', '%+(5)')) {
    Keys $kind[1]; Start-Sleep 3; [void][U]::SetCursorPos(500, 300); Start-Sleep -Milliseconds 500
    $label = "08-shot-$(if ($folder -eq $shots) { 'good' } else { 'gone' })-$($kind[0] -replace ' ', '-')"; Shot "$label-overlay"
    [U]::mouse_event(2, 0, 0, 0, 0); if ($kind[0] -eq 'an area') { Glide 1100 700 }; [U]::mouse_event(4, 0, 0, 0, 0)
    if ($folder -eq $shots) { Start-Sleep 6; Shot $label; Check "a screenshot of $($kind[0]) is saved into a folder that is there" (@(Get-ChildItem $shots -Filter *.png -EA SilentlyContinue).Count -eq $(if ($kind[0] -eq 'an area') { 1 } else { 2 })) }
    else { $why = Anywhere 'screenshot folder|screenshot could not'; Shot $label; Say "message: $why"; Check "a screenshot of $($kind[0]) into a folder that is gone says why" ($why -ne ''); Start-Sleep 12 }
  }
  CloseApp
}
}

if ($Part -eq 'image') {
# ---------- 9. Image editor (#192, #195, #196) ----------
python $helper text $data; Check 'a project with a text made' ($LASTEXITCODE -eq 0)
Launch; $tile = WaitFor '^DC Text$' 30 'Image'; if ($tile) { ClickEl $tile }
Check 'the project opens' ([bool](WaitFor 'DC Caption$' 30 'Button')); Start-Sleep 3; Dump '09-editor'; $c = Colors '09-editor'
Check 'the color behind the text is around the text' (Behind $c)
At $c.green; Press; Start-Sleep 1; Dump '09-selected'
$size = (Win).FindAll($DESC, [Windows.Automation.Condition]::TrueCondition) | Where-Object { try { $_.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).Current.Value -eq '60' } catch {} } | Select-Object -First 1
if ($size) { ClickEl $size; Keys '^a'; Keys '140'; Keys '{TAB}' }; $big = Colors '09-bigger'
Check 'after a new font size the color is still around the text (#195)' ($size -and ($big.green.bottom - $big.green.top) -gt 1.5 * ($c.green.bottom - $c.green.top) -and (Behind $big))

At $big.blue; Press; At $big.green; Press; Keys 'i'; At $big.blue; Press; Start-Sleep 3; $picked = Colors '09-picked'
Check 'the eyedropper gives the text the color of the box' (-not $picked.green -and $picked.red)
Keys '^z'; Check 'one undo takes the color back (#196)' ([bool](Colors '09-picked-undo').green)
At $big.red; Press -Right; Click '^Lock Layer$'; Check 'the text is locked' (Locked)
Click 'DC Caption$' 'Button'; Keys 'i'; At $big.blue; Press; Start-Sleep 3; Check 'the eyedropper leaves a locked text as it is (#196)' ([bool](Colors '09-picked-locked').green)
Keys '^z'; Start-Sleep 1; Check 'one undo unlocks the text (#196)' (-not (Locked))
# The name is in the left half of its row; a double click on it starts the rename.
$row = Find 'DC Caption$' 'Button'; if ($row) { $r = $row.Current.BoundingRectangle; [void][U]::SetCursorPos([int]($r.X + 130), [int]($r.Y + $r.Height / 2)); Start-Sleep -Milliseconds 300; [U]::mouse_event(2, 0, 0, 0, 0); [U]::mouse_event(4, 0, 0, 0, 0); Start-Sleep -Milliseconds 80; Press; Shot '09-rename'; Keys '^a'; Keys 'DC Renamed{ENTER}' }
Check 'a layer gets a new name' ([bool](WaitFor 'DC Renamed$' 5 'Button')); Shot '09-renamed'
Keys '^z'; Start-Sleep 1; Check 'one undo gives the old name back (#196)' ([bool](Find 'DC Caption$' 'Button') -and -not (Find 'DC Renamed$'))

$c = Colors '09-before-box'
# From the grey around the page, over all of it: a press on the page's own Background only selects it.
[void][U]::SetCursorPos(120, $c.back.top - 30); Start-Sleep -Milliseconds 300; [U]::mouse_event(2, 0, 0, 0, 0); Glide ($c.back.right + 60) ($c.back.bottom + 20); [U]::mouse_event(4, 0, 0, 0, 0); Start-Sleep 1; Shot '09-box'
At $c.red; $p = [Windows.Forms.Cursor]::Position; [U]::mouse_event(2, 0, 0, 0, 0); Glide ($p.X + 90) ($p.Y + 40); [U]::mouse_event(4, 0, 0, 0, 0); $moved = Colors '09-moved'
Check 'the layers in the selection box move together' ($moved.red.left -gt $c.red.left + 60 -and $moved.blue.left -gt $c.blue.left + 60)
Check 'the locked background stays where it is (#192)' ($moved.back.left -eq $c.back.left -and $moved.back.top -eq $c.back.top -and $moved.back.right -eq $c.back.right)
CloseApp
}

foreach ($d in @(@('local', "$cache\logs"), @('roaming', "$data\logs"))) { if (Test-Path $d[1]) { Copy-Item $d[1] "$Out\app-logs-$($d[0])" -Recurse -Force -EA SilentlyContinue } }
Say "version $version, failures: $script:fails"
if ($script:fails) { exit 1 } else { exit 0 }
