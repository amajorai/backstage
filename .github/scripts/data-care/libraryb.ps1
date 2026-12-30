# The library, part b: folders. Deleting one (#222), what comes back into one and
# what is copied in one (#223), and archiving while the database cannot be written (#224).
$mine = "$PSScriptRoot\librarya.py"; $sign = 'C:\data-care\sign'

function Rows { python $mine rows $data | ConvertFrom-Json }
function Row($name) { @((Rows).projects | Where-Object name -eq $name)[0] }
function InFolder($names, $folder) { $rows = (Rows).projects; $bad = @($names | Where-Object { $n = $_; $r = @($rows | Where-Object name -eq $n); $r.Count -ne 1 -or $r[0].folderId -ne $folder -or $r[0].archivedAt }); if ($bad) { Say "not in folder '$folder' in the database: $($bad -join ', ')" }; -not $bad }
function Freeze {
  Remove-Item "$sign.*" -EA SilentlyContinue; $script:held = Start-Process python -ArgumentList "`"$mine`"", 'lock', "`"$data`"", $sign -PassThru -NoNewWindow
  $t = Get-Date; while (-not (Test-Path "$sign.ready") -and ((Get-Date) - $t).TotalSeconds -lt 30) { Start-Sleep -Milliseconds 100 }; Say "the database cannot be written: $(Test-Path "$sign.ready")"
}
function Free { $ran = -not $script:held.HasExited; Set-Content "$sign.stop" ''; [void]$script:held.WaitForExit(20000); Say "the database can be written again, it was held all the time: $ran"; $ran }
function Chip($name) { Find "^$name\s*\d+$" 'Button' }
# The number on a chip of the folder bar, waited for because the list can still be drawing.
function Count($name, $want, $sec = 6) { $t = Get-Date; do { $e = Chip $name; $n = if ($e) { [int]($e.Current.Name -replace '^.*?(\d+)$', '$1') } else { -1 }; if ($n -eq $want) { break }; Start-Sleep -Milliseconds 300 } while (((Get-Date) - $t).TotalSeconds -lt $sec); Say "chip ${name}: $n"; $n -eq $want }
# Shows one folder: whether these projects are in it, and the others are not.
function Shows($chip, $names, $others, $shot) {
  $e = Chip $chip; if (-not $e) { Say "no chip $chip"; return $false }; ClickEl $e; Start-Sleep 1
  $seen = @(Els | Where-Object { $_.Current.ControlType.ProgrammaticName -match 'Image' } | ForEach-Object { $_.Current.Name }); Shot $shot; Say "in ${chip}: $(@($seen | Where-Object { $_ -match '^DC ' }) -join ', ')"
  $e = Chip 'All'; if ($e) { ClickEl $e }
  -not ($names | Where-Object { $_ -notin $seen }) -and -not ($others | Where-Object { $_ -in $seen })
}
function Tiles($names) { $seen = @(Els | Where-Object { $_.Current.ControlType.ProgrammaticName -match 'Image' } | ForEach-Object { $_.Current.Name }); $gone = @($names | Where-Object { $_ -notin $seen }); if ($gone) { Say "not in the gallery: $($gone -join ', ')" }; -not $gone }
function Choose($names) { Click '^Select$' 'Button'; foreach ($n in $names) { $e = WaitFor "^$n$" 10 'Image'; if ($e) { ClickEl $e } } }
function Folder($name, $item) { $e = Chip $name; if ($e) { ClickEl $e -Right }; Click "^$item$" 'MenuItem' }
function Archive { Click '^Archive$' 'Button'; Start-Sleep 2 }
function Back { Click '^Back to Gallery$' 'Button'; [void](WaitFor '^DC Alpha$' 15 'Image') }
# A message about a failure stays for long: a new start takes it away before the same one is expected again.
function Again { CloseApp; Launch; [void](WaitFor '^DC Alpha$' 30 'Image') }

python $mine folders $data; Check 'projects in folders made' ($LASTEXITCODE -eq 0)
Launch; [void](WaitFor '^DC Alpha$' 30 'Image'); Shot 'b0-gallery'; Dump 'b0-gallery'
Check 'the folder bar counts the projects' ((Count 'DC Keep' 2) -and (Count 'DC Team' 3) -and (Count 'DC Gone' 2) -and (Count 'No folder' 3))

# ---------- Back from the archive, and copies (#223) ----------
# The archive is opened once first: see the last test for what happens without that.
Archive; Back
Menu 'DC K1' 'Archive'; [void](Message '^(Archived|Could not archive) "DC K1"' 'b1-archived')
Check 'a project from a folder is in the archive' ([bool](Row 'DC K1').archivedAt -and (Count 'DC Keep' 1))
Archive; [void](WaitFor '^DC K1$' 15 'Image'); Click '^Restore$' 'Button'; [void](Message '^Restored "DC K1"' 'b1-restored'); Back
Check 'restored: its folder counts it at once (#223)' (Count 'DC Keep' 2)
Check 'restored: it shows in its folder and not under "No folder" (#223)' ((Shows 'DC Keep' @('DC K1', 'DC K2') @('DC Alpha') 'b1-keep') -and (Shows 'No folder' @('DC Alpha') @('DC K1') 'b1-none'))
Check 'restored: it is in its folder in the database (#223)' (InFolder @('DC K1') 'dc-keep')

Choose 'DC K1', 'DC K2'; Shot 'b2-chosen'; Click '^Archive$' 'Button'; [void](Message '^(Archived 2|Could not archive)' 'b2-archived')
Check 'two projects from a folder are in the archive' ([bool](Row 'DC K1').archivedAt -and [bool](Row 'DC K2').archivedAt)
Archive; Confirm 'Restore All'; [void](Message '^Restored 2' 'b2-restored'); Back
Check 'Restore All: the folder has both at once, on screen and in the database (#223)' ((Count 'DC Keep' 2) -and (Shows 'DC Keep' @('DC K1', 'DC K2') @('DC Alpha') 'b2-keep') -and (InFolder @('DC K1', 'DC K2') 'dc-keep'))

Menu 'DC K2' 'Duplicate'; [void](WaitFor '^DC K2 Copy$' 20 'Image'); Start-Sleep 2
Check 'a copy is in the folder of the original at once, on screen and in the database (#223)' ((Shows 'DC Keep' @('DC K2', 'DC K2 Copy') @('DC Alpha') 'b3-copy') -and (InFolder @('DC K2 Copy') 'dc-keep'))
Choose 'DC K1', 'DC K2'; Click '^Duplicate$' 'Button'; [void](WaitFor '^DC K1 \(Copy\)$' 20 'Image'); Start-Sleep 2; Keys '{ESC}'; Shot 'b3-copies'
Check 'copies of a selection are in the folder at once, on screen and in the database (#223)' ((Count 'DC Keep' 5) -and (Shows 'DC Keep' @('DC K1 (Copy)', 'DC K2 (Copy)') @('DC Alpha') 'b3-keep') -and (InFolder @('DC K1 (Copy)', 'DC K2 (Copy)') 'dc-keep'))

# ---------- Archive while the database cannot be written (#224) ----------
$all = @('DC Alpha', 'DC T1', 'DC T2', 'DC T3')
Freeze
Menu 'DC Alpha' 'Archive'
Check 'one project cannot be archived: the app says so (#224)' ((Message '^(Archived|Could not archive) "DC Alpha"' 'b4-one' 30) -match '^Could not')
Choose 'DC T1', 'DC T2'; Click '^Archive$' 'Button'
Check 'a selection cannot be archived: the app says so (#224)' ((Message '^(Archived 2|Could not archive the projects)' 'b4-selection' 30) -match '^Could not'); Keys '{ESC}'; Start-Sleep 1; if (Find '^Cancel$' 'Button') { Click '^Cancel$' 'Button' }
Folder 'DC Team' 'Archive Folder'
Check 'a folder cannot be archived: the app says so (#224)' ((Message '^(Archived|Could not archive) folder "DC Team"' 'b4-folder' 40) -match '^Could not')
Check 'nothing archived: the projects still show, in their folder (#224)' ((Tiles $all) -and (Count 'DC Team' 3))
Check 'the database could not be written all the time' (Free)
$rows = Rows; Check 'nothing archived: no project and no archive folder in the database (#224)' (-not ($rows.projects | Where-Object archivedAt) -and @($rows.archiveFolders).Count -eq 0)

# Now only the archiving itself is refused, so that an archive folder could be made.
Again; python $mine fail $data archive; Folder 'DC Team' 'Archive Folder'
Check 'a folder whose projects cannot be archived: the app says so (#224)' ((Message '^(Archived|Could not archive) folder "DC Team"' 'b5-folder' 20) -match '^Could not')
Archive; Shot 'b5-archive'; Dump 'b5-archive'; $tab = [bool](Find '^DC Team'); Back; $rows = Rows
Check 'a folder whose projects cannot be archived leaves no empty archive folder, on screen and in the database (#224)' (-not $tab -and @($rows.archiveFolders).Count -eq 0 -and -not ($rows.projects | Where-Object archivedAt) -and (Tiles $all))
python $mine heal $data; $was = @((Rows).archiveFolders).Count; Folder 'DC Team' 'Archive Folder'
Check 'afterwards the folder can be archived (#224)' ((Message '^Archived folder "DC Team"' 'b5-works' 20) -match '3 items'); Start-Sleep 1
$rows = Rows; $new = @($rows.archiveFolders)[-1]
Check 'its three projects are in one archive folder (#224)' (@($rows.archiveFolders).Count -eq $was + 1 -and @($rows.projects | Where-Object { $_.archivedAt -and $_.archiveFolderId -in $rows.archiveFolders.id }).Count -eq 3)
Archive; Check 'the archive shows them' ((Tiles @('DC T1', 'DC T2', 'DC T3')) -and [bool](Find '^DC Team')); Shot 'b5-archived'; Back

# ---------- Deleting a folder (#222) ----------
$none = @((Rows).projects | Where-Object { -not $_.folderId -and -not $_.archivedAt }).Count
Freeze; Folder 'DC Gone' 'Delete'; Click '^Delete$' 'Button'
Check 'a folder cannot be deleted: the app says so (#222)' ((Message '^(Could not delete folder|Folder) "DC Gone"' 'b6-failed' 30) -match '^Could not')
Check 'a folder cannot be deleted: it is still there with its projects (#222)' (Count 'DC Gone' 2)
Check 'the database could not be written all the time (#222)' (Free); $rows = Rows
Check 'a folder cannot be deleted: it is still in the database with its projects (#222)' ($rows.folders.id -contains 'dc-gone' -and (InFolder @('DC G1', 'DC G2') 'dc-gone'))
Folder 'DC Gone' 'Delete'; Click '^Delete$' 'Button'
Check 'a folder is deleted, and the app says so (#222)' ((Message '^Folder "DC Gone" deleted' 'b6-deleted' 20) -ne '' -and -not (Chip 'DC Gone'))
$rows = Rows; $counted = Count 'No folder' ($none + 2)
Check 'its projects count under "No folder" at once (#222)' $counted
Check 'its projects show under "No folder" at once (#222)' (Shows 'No folder' @('DC G1', 'DC G2', 'DC Beta') @('DC K1') 'b6-none')
Check 'the folder is gone from the database, its projects are not (#222)' ($rows.folders.id -notcontains 'dc-gone' -and (InFolder @('DC G1', 'DC G2') $null))

Again; Shot 'b7-restart'
$keep = @((Rows).projects | Where-Object { $_.folderId -eq 'dc-keep' -and -not $_.archivedAt }).Count; Check 'after a restart the folder bar is the same (#222, #223)' ($keep -eq 5 -and (Count 'DC Keep' 5) -and (Count 'No folder' ($none + 2)) -and -not (Chip 'DC Gone'))

# ---------- A write that fails half way ----------
$before = @((Rows).projects | Where-Object folderId -eq 'dc-keep').Count
python $mine fail $data second; Choose 'DC K1', 'DC K2'; Click '^Archive$' 'Button'; $text = Message '^(Archived 2|Could not archive)' 'b8-half' 20; Keys '{ESC}'
$shown = Tiles @('DC K1', 'DC K2'); $half = @((Rows).projects | Where-Object { $_.name -in 'DC K1', 'DC K2' -and $_.archivedAt }); python $mine heal $data
python $mine fail $data delete; Folder 'DC Keep' 'Delete'; Click '^Delete$' 'Button'; $said = Message '^(Could not delete folder|Folder) "DC Keep"' 'b8-folder' 20; $e = Chip 'DC Keep'; $bar = if ($e) { $e.Current.Name } else { 'no chip' }
$in = @((Rows).projects | Where-Object folderId -eq 'dc-keep').Count; python $mine heal $data; Again; Start-Sleep 2; Shot 'b8-restart'; $e = Chip 'DC Keep'
Say "archived in the database: $($half.name -join ', '); chip '$bar', projects in it $in of $before, chip after a restart '$(if ($e) { $e.Current.Name })'"
Check 'the second of two projects cannot be archived: the app says so and none is archived (#255)' ($text -match '^Could not' -and $shown -and $half.Count -eq 0)
Check 'after a restart both are still in the gallery (#255)' (Tiles @('DC K1', 'DC K2'))
Check 'a folder row cannot be deleted: the app says so and its projects stay in it (#255)' ($said -match '^Could not' -and $in -eq $before)
Check 'after a restart the folder has the same projects (#255)' (Count 'DC Keep' $keep)

# ---------- The first project archived after a start ----------
Again; Menu 'DC Beta' 'Archive'; [void](Message '^(Archived|Could not archive) "DC Beta"' 'b9-archived'); Start-Sleep 3; Archive; $first = [bool](WaitFor '^DC Beta$' 8 'Image'); Shot 'b9-archive'; Back
$saved = [bool](Row 'DC Beta').archivedAt; Again; Archive; $later = [bool](WaitFor '^DC Beta$' 8 'Image'); Shot 'b9-restart'
Check 'the first project archived after a start is saved and shown in the archive at once (#254)' ($saved -and $first)
Check 'it is still there after a restart (#254)' $later
CloseApp
