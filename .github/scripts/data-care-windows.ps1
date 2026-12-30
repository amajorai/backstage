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
# Every part does 1 and 2. Then "projects" does 3 and 4, "backup" 5 and 7 (with
# gigabytes of recordings), "wipe" 6, so that they can run side by side.
# Screenshots and control listings go to $Out. Exit code 1 when a check fails.
param(
  [Parameter(Mandatory)][string]$OldSetup,
  [Parameter(Mandatory)][string]$NewSetup,
  [Parameter(Mandatory)][string]$Out,
  [Parameter(Mandatory)][ValidateSet('projects', 'backup', 'wipe')][string]$Part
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
$busy.Dispose(); $id = (Proc).Id; Start-Sleep 5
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

foreach ($d in @(@('local', "$cache\logs"), @('roaming', "$data\logs"))) { if (Test-Path $d[1]) { Copy-Item $d[1] "$Out\app-logs-$($d[0])" -Recurse -Force -EA SilentlyContinue } }
Say "version $version, failures: $script:fails"
if ($script:fails) { exit 1 } else { exit 0 }
