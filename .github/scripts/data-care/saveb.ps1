# Saving in the image editor, part b: "Save as New" (#186), and what counts as saved (#188).
. "$PSScriptRoot\savea.ps1"
MakeProjects 7
python $maker setting $data persist_tabs true

# ---------- Save as New, then every way to come back to the tab (#186) ----------
$old = Sha 'sv-orig'; Say $old; $ids = (Db).thumbnails
function SaveAsNew { Click '^Save$' 'Button'; Click '^Save as New$' 'MenuItem' }
# Adds a layer, saves, and looks where it went.
function SaveStep($how, $shot) {
  $before = @((OnDisk $copy).names).Count; Front; Keys 'o'; Start-Sleep 1; $count = @(Names).Count; $written = Save $copy 20; Start-Sleep 1; Shot $shot
  $disk = OnDisk $copy
  Check "save as new, ${how}: the next Save goes to the new project" ($written -and $disk.whole -and @($disk.names).Count -eq $count -and $count -eq $before + 1)
  Check "save as new, ${how}: the original is the same (sha256)" ((Sha 'sv-orig') -eq $old)
}
Launch; OpenTile 'SV Orig'; [void](Holds 'SV Orig Box' 20); Keys 'r'; Start-Sleep 1
SaveAsNew; Check 'save as new: the app says so' ((Message '^Saved as new project' 'b1-new' 20) -ne ''); Start-Sleep 2
$copy = @((Db).thumbnails | Where-Object { $_ -notin $ids })[0]; $disk = OnDisk $copy
Check 'save as new: one new project with the edit in it' (@((Db).thumbnails).Count -eq $ids.Count + 1 -and $disk.whole -and $disk.names -contains 'SV Orig Box' -and @($disk.names).Count -eq 3)
Check 'save as new: the original is the same (sha256)' ((Sha 'sv-orig') -eq $old)
Check 'save as new: the tab has the new name' ([bool](Find '^SV Orig \(Copy\)' 'TabItem')); Dump 'b1-tabs'
SaveStep 'in the same tab' 'b1-same'
$asked = Asks 'b1-close'; Check 'save as new: a saved tab closes without a question' (-not $asked -and $closed); Start-Sleep 2
Keys '^+t'; [void](Holds 'SV Orig Box' 20); Start-Sleep 2; SaveStep 'closed and reopened' 'b1-reopened'
$tab = Find '^SV Orig \(Copy\)' 'TabItem'; if ($tab) { ClickEl $tab -Right }; Click '^Duplicate Tab$' 'MenuItem'; Start-Sleep 4; Dump 'b1-duplicate'
$tabs = @(Els | Where-Object { $_.Current.Name -like 'SV Orig (Copy)*' -and $_.Current.ControlType.ProgrammaticName -match 'TabItem' }).Count
Check 'save as new: the tab is duplicated' ($tabs -eq 2)
SaveStep 'in the duplicated tab' 'b1-duplicated'
CloseApp; Launch; $back = Holds 'SV Orig Box' 20; Shot 'b1-restart'; $open = Tool 'get_active_project'; Say "open after the restart: $($open.text)"
Check 'save as new: after a restart the tab opens the new project' ($back -and $open.text -match $copy)
SaveStep 'after a restart' 'b1-restarted'; CloseApp

# ---------- Save as New that fails (#186) ----------
python $maker setting $data persist_tabs false
$ids = (Db).thumbnails; $folders = @(Get-ChildItem "$data\thumbnails").Count
Launch; OpenTile 'SV Orig'; [void](Holds 'SV Orig Box' 20); Keys 'r'; Start-Sleep 1
icacls "$data\thumbnails" /deny '*S-1-1-0:(AD)' | Out-Null; Say "no new folders allowed: $LASTEXITCODE"
SaveAsNew; Check 'save as new that fails: the app says so' ((Message '^Failed to save' 'b2-failed' 20) -ne ''); Start-Sleep 2
Check 'save as new that fails: no new project, no new folder' (@((Db).thumbnails).Count -eq $ids.Count -and @(Get-ChildItem "$data\thumbnails").Count -eq $folders)
Check 'save as new that fails: the original is the same (sha256)' ((Sha 'sv-orig') -eq $old)
Check 'save as new that fails: the tab stays with the original and its edit' ((Tool 'get_active_project').text -match 'sv-orig' -and @(Names).Count -eq 3 -and -not (Find '^SV Orig \(Copy\)' 'TabItem'))
Check 'save as new that fails: the tab is still unsaved' (Asks 'b2-asks' -Cross)
icacls "$data\thumbnails" /remove:d '*S-1-1-0' | Out-Null
SaveAsNew; Check 'save as new: works once the folder can be written' ((Message '^Saved as new project' 'b2-works' 20) -ne ''); Start-Sleep 2
Check 'save as new, second try: one new project, the original is the same (sha256)' (@((Db).thumbnails).Count -eq $ids.Count + 1 -and (Sha 'sv-orig') -eq $old)
CloseApp

# ---------- Save, Undo, new edit (#188) ----------
Launch; OpenTile 'SV Hist'; [void](Holds 'SV Hist Box' 20)
Keys 'r'; Start-Sleep 1; $saved = Save 'sv-hist'; $disk = OnDisk 'sv-hist'; Check 'history: a save writes the edit' ($saved -and @($disk.names).Count -eq 3)
Front; Keys '^z'; Start-Sleep 1; $n = @(Names).Count; Check 'history: after Save and Undo the tab is unsaved' ($n -eq 2 -and (Asks 'b3-undo'))
Front; Keys '^y'; Start-Sleep 1; $n = @(Names).Count; Shot 'b3-redo'; $asked = Asks 'b3-redo-close'
Check 'history: Redo back to the saved state counts as saved' ($n -eq 3 -and -not $asked -and $closed)
Start-Sleep 2; Keys '^+t'; [void](Holds 'SV Hist Box' 20); Start-Sleep 2
Front; Keys 'o'; Start-Sleep 1; $saved = Save 'sv-hist'; $sha = Sha 'sv-hist'; $kept = @((OnDisk 'sv-hist').names).Count
Front; Keys '^z'; Start-Sleep 1; Keys 'r'; Start-Sleep 1; $now = Names; $disk = OnDisk 'sv-hist'; Say "in the editor: $($now -join ', ')"
Check 'history: the new edit after Save and Undo differs from the file' ($saved -and $kept -eq 4 -and @($now).Count -eq 4 -and ($now -join '|') -ne ($disk.names -join '|'))
Check 'history: Save, Undo, new edit is unsaved' (Asks 'b3-new-edit')
Check 'history: asking changed no file (sha256)' ((Sha 'sv-hist') -eq $sha)
Front; $saved = Save 'sv-hist'; $disk = OnDisk 'sv-hist'; Check 'history: the next Save writes the new edit' ($saved -and (@($disk.names | Sort-Object) -join '|') -eq (@($now | Sort-Object) -join '|'))
$asked = Asks 'b3-saved'; Check 'history: after that Save the tab is saved' (-not $asked -and $closed); CloseApp

# ---------- An edit while a save runs (#188) ----------
foreach ($try in 1..3) {
  Launch; OpenTile 'SV Big'; [void](Holds 'SV Noise 7' 60); Start-Sleep 3; $before = @((OnDisk 'sv-big').names).Count; $old = Written 'sv-big'
  Front; Start-Sleep 1; [Windows.Forms.SendKeys]::SendWait('^s'); Start-Sleep -Milliseconds (100 * $try); [Windows.Forms.SendKeys]::SendWait('r')
  $t = Get-Date; do { $during = @(Names).Count } while ($during -eq $before -and ((Get-Date) - $t).TotalSeconds -lt 10); $at = [DateTime]::UtcNow; $still = (Written 'sv-big') -eq $old; Shot "b4-during-$try"
  $t = Get-Date; while ((Written 'sv-big') -eq $old -and ((Get-Date) - $t).TotalSeconds -lt 60) { Start-Sleep -Milliseconds 200 }
  $end = Written 'sv-big'; Start-Sleep 6; $disk = OnDisk 'sv-big'; Shot "b4-after-$try"
  Say "edit there at $($at.ToString('HH:mm:ss.fff')) with $during layers, file written at $($end.ToString('HH:mm:ss.fff')) with $(@($disk.names).Count) layers"
  Check "during a save, try ${try}: the edit came while the save ran and is not in the file" ($still -and $end -gt $at -and $during -eq $before + 1 -and $disk.whole -and @($disk.names).Count -eq $before)
  Check "during a save, try ${try}: the edit stays unsaved" (Asks "b4-asks-$try" -Cross)
  Front; $saved = Save 'sv-big'; $disk = OnDisk 'sv-big'; Check "during a save, try ${try}: the next Save writes it" ($saved -and $disk.whole -and @($disk.names).Count -eq $before + 1)
  $asked = Asks "b4-saved-$try" -Cross; Check "during a save, try ${try}: then the tab is saved" (-not $asked -and $closed); CloseApp
}

# ---------- Closing after the first edits of an opened project (#188) ----------
Launch; OpenTile 'SV Hist'; [void](Holds 'SV Hist Box' 20); Start-Sleep 1; $sha = Sha 'sv-hist'; $count = @(Names).Count; Keys 'o'; Start-Sleep 1; Shot 'b5-edit'
Check 'first edit of an opened project: the edit is there' (@(Names).Count -eq $count + 1)
Check 'first edit of an opened project: the cross on the tab asks' (Asks 'b5-cross' -Cross)
Check 'first edit of an opened project: Ctrl+W asks' (Asks 'b5-key')
if ($closed) { CloseApp; Launch; OpenTile 'SV Hist'; [void](Holds 'SV Hist Box' 20); Start-Sleep 2; Shot 'b5-lost'; Say "after a restart: $(@(Names).Count) of $($count + 1) layers, asks to recover: $([bool](Find '^Recover Unsaved Work')), files the same: $((Sha 'sv-hist') -eq $sha)" }
CloseApp
