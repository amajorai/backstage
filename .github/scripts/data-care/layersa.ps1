# Layers panel: groups inside groups (#190) and rows dragged to another place (#191).
# Dot-sourced by data-care-windows.ps1. What the screen shows is compared with
# what the app saves in layers.json.
$mine = "$PSScriptRoot\layersa.py"
function Stack($id, $page = 0) { $text = python $mine stack $data $id $page; Say "saved $id page $($page + 1): $text"; $text | ConvertFrom-Json }
# The rows of the Layers panel from top to bottom.
function Rows {
  Els | Where-Object { $_.Current.ControlType.ProgrammaticName -match 'Button' -and $_.Current.Name -match '(DC \w+|Group|Background)$' -and $_.Current.BoundingRectangle.X -ge 1560 -and $_.Current.BoundingRectangle.Y -gt 125 } | ForEach-Object {
    $r = $_.Current.BoundingRectangle
    [pscustomobject]@{ Name = $_.Current.Name -replace '^.*?(DC \w+|Group|Background)$', '$1'; X = $r.X; Top = $r.Y; Height = $r.Height; Mid = $r.Y + $r.Height / 2; El = $_ }
  } | Sort-Object Top
}
function Names { @(Rows | ForEach-Object Name) }
function Row($name) { Rows | Where-Object Name -eq $name | Select-Object -First 1 }
function RowMenu($name, $item) { ClickEl (Row $name).El -Right; Click $item 'MenuItem'; Start-Sleep 1 }
function OpenProject($name, $row) { Launch; $tile = WaitFor "^$name$" 30 'Image'; if ($tile) { ClickEl $tile }; [void](WaitFor "$row$" 30 'Button'); Start-Sleep 3 }
function Save($id) {
  $file = "$data\thumbnails\$id\layers.json"; $old = (Get-Item $file).LastWriteTimeUtc; Keys '^s'
  foreach ($i in 1..30) { if ((Get-Item $file).LastWriteTimeUtc -ne $old) { Start-Sleep 2; return }; Start-Sleep -Milliseconds 500 }
  Say "nothing saved for $id"
}
function Eq($a, $b) { (@($a) -join ',') -eq (@($b) -join ',') }
function Sorted($a) { @($a) | Sort-Object }

python $mine groups $data; Check 'projects with groups made' ($LASTEXITCODE -eq 0)

# ---------- A group inside a group (#190) ----------
OpenProject 'DC Nest' 'DC Bee'; Shot '10-nest'; Say "rows: $((Names) -join ', ')"
RowMenu 'DC Ant' '^New Group from Layer$'; $names = Names; Shot '10-nest-grouped'; Dump '10-nest-grouped'
Check "New Group from Layer in a group: every layer has a row ($($names -join ', ')) (#190)" (Eq (Sorted $names) (Sorted 'DC Outer', 'DC Bee', 'Group', 'DC Ant', 'Background'))
Save 'dc-nest'; $s = Stack 'dc-nest'
Check 'saved: DC Ant is in the new group, the new group and DC Bee are in DC Outer (#190)' ((Eq (Sorted $s.layers) (Sorted 'Background', 'DC Outer', 'Group in DC Outer', 'DC Ant in Group', 'DC Bee in DC Outer')) -and -not $s.apart)
RowMenu 'DC Outer' '^Duplicate Group$'; $names = Names; Shot '10-nest-copied'
Save 'dc-nest'; $s = Stack 'dc-nest'
$twice = foreach ($i in 1, 2) { 'DC Outer', 'Group in DC Outer', 'DC Ant in Group', 'DC Bee in DC Outer' }
Check 'saved: Duplicate Group copies the group in it and every layer (#190)' ((Eq (Sorted $s.layers) (Sorted ($twice + 'Background'))) -and -not $s.apart)
Check "every layer of the copy has a row: $($names.Count) of 9 (#190)" ($names.Count -eq 9)
CloseApp

OpenProject 'DC Pair' 'DC Cow'
ClickEl (Row 'DC Outer').El
# With Ctrl down, a click adds the row to the selection.
Add-Type 'using System; using System.Runtime.InteropServices; public static class K { [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, int f, int e); }'
[K]::keybd_event(0x11, 0, 0, 0); ClickEl (Row 'DC Cow').El; [K]::keybd_event(0x11, 0, 2, 0); Shot '11-pair'
RowMenu 'DC Cow' '^Group Selection'; $names = Names; Shot '11-pair-grouped'; Dump '11-pair-grouped'
Check "Group Selection with a group in it: every layer has a row ($($names -join ', ')) (#190)" (Eq (Sorted $names) (Sorted 'Group', 'DC Cow', 'DC Outer', 'DC Ant', 'Background'))
Save 'dc-pair'; $s = Stack 'dc-pair'
Check 'saved: DC Outer with DC Ant, and DC Cow, are in the new group (#190)' ((Eq (Sorted $s.layers) (Sorted 'Background', 'Group', 'DC Outer in Group', 'DC Ant in DC Outer', 'DC Cow in Group')) -and -not $s.apart)
RowMenu 'Group' '^Duplicate Group$'; $names = Names; Shot '11-pair-copied'; Save 'dc-pair'; $s = Stack 'dc-pair'
Check "Duplicate Group on the new group copies all: $($names.Count) of 9 rows, $($s.layers.Count) of 9 saved (#190)" ($names.Count -eq 9 -and $s.layers.Count -eq 9 -and -not $s.apart)
CloseApp

# Projects as 2.0.23 saved them after the fault.
foreach ($hurt in @(@('dc-hurta', 'DC Hurta', 'DC Outer', @('DC Outer', 'DC Ant', 'DC Cow')), @('dc-hurtb', 'DC Hurtb', 'Group', @('Group', 'DC Outer', 'DC Ant', 'DC Cow')))) {
  $id, $title, $group, $held = $hurt
  OpenProject $title 'Background'; $names = Names; Shot "12-$id"; Dump "12-$id"
  Check "a project saved with the fault ($id) shows every layer: $($names -join ', ') (#190)" (Eq (Sorted $names) (Sorted ((Stack $id).layers -replace ' in .*$', '')))
  RowMenu $group '^Duplicate Group$'; $names = Names; Shot "12-$id-copied"; Save $id
  $saved = (Stack $id).layers -replace ' in .*$', ''; $left = $held | Where-Object { $name = $_; @($saved | Where-Object { $_ -eq $name }).Count -ne 2 }
  Check "Duplicate Group in a project saved with the fault ($id) takes every layer, left out: $($left -join ', ') (#190)" (-not $left)
  CloseApp
}

# ---------- A row lands where the line is (#191) ----------
# Drags a row and holds it, so that the picture shows the line of its last place.
function Hold-Row($e, $toY, $shot) {
  Front; Start-Sleep -Milliseconds 300; $x, $y = Middle $e
  [void][U]::SetCursorPos($x, $y); Start-Sleep -Milliseconds 200; [U]::mouse_event(2, 0, 0, 0, 0); Start-Sleep -Milliseconds 100
  Glide $x (($y + $toY) / 2); Start-Sleep -Milliseconds 200; Glide $x $toY; Start-Sleep -Milliseconds 400; Glide ($x + 2) $toY; Start-Sleep -Milliseconds 700; Shot $shot
  [U]::mouse_event(4, 0, 0, 0, 0); Start-Sleep 2; [void][U]::SetCursorPos(1200, 1050); Start-Sleep 1
}
# Lets a row go in the upper or lower part of another one. The line is read from
# the picture taken just before; the rows it moves with a group are in $with.
function Move-Row($id, $name, $target, $part, $step, $with = @()) {
  $before = @(Rows); $to = $before | Where-Object Name -eq $target | Select-Object -First 1
  $y = [int]($to.Top + $to.Height * $part); Hold-Row (Row $name).El $y "13-$step-held"
  $line = [double](python $mine line "$Out\13-$step-held.png" 1740 1850 125 485)
  $unit = @($name) + $with; $rest = @($before | Where-Object Name -notin $unit)
  $want = @(@($rest | Where-Object Mid -lt $line | ForEach-Object Name) + $unit + @($rest | Where-Object Mid -gt $line | ForEach-Object Name))
  $now = Names; Shot "13-$step"; Save $id; $script:saved = Stack $id
  $up = @($saved.layers -replace ' in .*$', ''); [array]::Reverse($up)
  Say "$step let go at $y, line at $line, before: $($before.Name -join ', ')"
  Check "$step`: the line is drawn" ($line -gt 0)
  Check "$step`: the row lands where the line is: $($now -join ', ') (#191)" ($line -gt 0 -and (Eq $now $want))
  $now
}
OpenProject 'DC Order' 'DC Dog'; Say "rows: $((Names) -join ', ')"
$now = Move-Row 'dc-order' 'DC Dog' 'DC Ant' 0.25 'down-above-a-row'
Check 'down: DC Dog is just above DC Ant, on the screen and saved (#191)' ((Eq $now ('DC Cow', 'DC Bee', 'DC Dog', 'DC Ant', 'Background')) -and (Eq $saved.layers ('Background', 'DC Ant', 'DC Dog', 'DC Bee', 'DC Cow')))
$now = Move-Row 'dc-order' 'DC Cow' 'DC Bee' 0.75 'down-below-a-row'
Check 'down one place: DC Cow is just under DC Bee, on the screen and saved (#191)' ((Eq $now ('DC Bee', 'DC Cow', 'DC Dog', 'DC Ant', 'Background')) -and (Eq $saved.layers ('Background', 'DC Ant', 'DC Dog', 'DC Cow', 'DC Bee')))
$now = Move-Row 'dc-order' 'DC Bee' 'Background' 0.25 'down-to-the-background'
Check 'down to the Background: DC Bee is above it, on the screen and saved (#191)' ((Eq $now ('DC Cow', 'DC Dog', 'DC Ant', 'DC Bee', 'Background')) -and (Eq $saved.layers ('Background', 'DC Bee', 'DC Ant', 'DC Dog', 'DC Cow')))
$now = Move-Row 'dc-order' 'DC Bee' 'DC Dog' 0.25 'up-above-a-row'
Check 'up: DC Bee is just above DC Dog, on the screen and saved (#191)' ((Eq $now ('DC Cow', 'DC Bee', 'DC Dog', 'DC Ant', 'Background')) -and (Eq $saved.layers ('Background', 'DC Ant', 'DC Dog', 'DC Bee', 'DC Cow')))
$now = Move-Row 'dc-order' 'DC Ant' 'DC Cow' 0.25 'up-to-the-top'
Check 'up to the top: DC Ant is the first row, on the screen and saved (#191)' ((Eq $now ('DC Ant', 'DC Cow', 'DC Bee', 'DC Dog', 'Background')) -and (Eq $saved.layers ('Background', 'DC Dog', 'DC Bee', 'DC Cow', 'DC Ant')))
$now = Move-Row 'dc-order' 'DC Cow' 'Background' 0.75 'down-on-the-lower-half-of-the-background'
# The line is drawn under the Background there, so the layer goes under it.
Check 'let go on the lower half of the Background: DC Cow is under it, on the screen and saved (#191)' ((Eq $now ('DC Ant', 'DC Bee', 'DC Dog', 'Background', 'DC Cow')) -and (Eq $saved.layers ('DC Cow', 'Background', 'DC Dog', 'DC Bee', 'DC Ant')))
CloseApp

OpenProject 'DC Mixed' 'DC Cow'; Say "rows: $((Names) -join ', ')"
$now = Move-Row 'dc-mixed' 'DC Cow' 'DC Bee' 0.75 'down-into-a-group'
Check 'down into a group: DC Cow is between DC Bee and DC Ant and in their group (#191)' ((Eq $now ('DC Outer', 'DC Bee', 'DC Cow', 'DC Ant', 'Background')) -and (Eq $saved.layers ('Background', 'DC Outer', 'DC Ant in DC Outer', 'DC Cow in DC Outer', 'DC Bee in DC Outer')))
$now = Move-Row 'dc-mixed' 'DC Cow' 'DC Outer' 0.15 'up-out-of-a-group'
Check 'up out of a group: DC Cow is above the group and in none (#191)' ((Eq $now ('DC Cow', 'DC Outer', 'DC Bee', 'DC Ant', 'Background')) -and (Eq $saved.layers ('Background', 'DC Outer', 'DC Ant in DC Outer', 'DC Bee in DC Outer', 'DC Cow')))
$now = Move-Row 'dc-mixed' 'DC Outer' 'DC Cow' 0.25 'a-group-up' @('DC Bee', 'DC Ant')
Check 'a group dragged up takes its layers along (#191)' (Eq $saved.layers ('Background', 'DC Cow', 'DC Outer', 'DC Ant in DC Outer', 'DC Bee in DC Outer'))
$now = Move-Row 'dc-mixed' 'DC Outer' 'DC Cow' 0.75 'a-group-down' @('DC Bee', 'DC Ant')
Check 'a group dragged down takes its layers along and stays above the Background (#191)' (Eq $saved.layers ('Background', 'DC Outer', 'DC Ant in DC Outer', 'DC Bee in DC Outer', 'DC Cow'))
CloseApp
