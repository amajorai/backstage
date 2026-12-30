# Export of several images: images with the same name (#204), one that was never
# opened (#203), and Cancel (#207). Dot-sourced by data-care-windows.ps1.
$mine = "$PSScriptRoot\exporta.py"
function Told($what, $file) { $text = python $mine $what $file; Say "${what}: $text"; $text | ConvertFrom-Json }
function Projects($kind) { python $mine $kind $data; Check "projects made: $kind" ($LASTEXITCODE -eq 0); Launch }
function Files($folder) { @(Get-ChildItem $folder -File -EA SilentlyContinue).Count }
function FolderWindow { $AE::RootElement.FindAll($DESC, (New-Object Windows.Automation.PropertyCondition($AE::NameProperty, 'Select Export Directory'))).Count -gt 0 }
# Exports every image in the gallery into a new folder.
function ExportAll($count, $folder) {
  New-Item -ItemType Directory -Force $folder | Out-Null
  Keys '^a'; Start-Sleep 2; Shot "40-selected-$count"; Dump "40-selected-$count"
  Click '^Export$' 'Button'; Check "the Export window for $count images is open" ([bool](WaitFor "^Export $count Thumbnails$" 20)); Shot "40-dialog-$count"; Dump "40-dialog-$count"
  Click '^PNG$'; Click "^Export $count Thumbnails$" 'Button'; Start-Sleep 4
  # Alt+N is the "Folder" box of the Windows dialog.
  # The path is pasted: typed letters can get lost while the dialog loads.
  Set-Clipboard $folder; Keys '%n'; Keys '^a'; Keys '^v'; Shot "40-folder-$count"; Keys '{ENTER}'; Start-Sleep 2
  if (FolderWindow) { Shot "40-folder-$count-again"; Keys '{ENTER}'; Start-Sleep 1 }
}
if ($Part -ne 'exporta') { return }

# ---------- Images with the same name (#204), one never opened (#203) ----------
Projects 'names'; $folder = 'C:\data-care\names'
ExportAll 3 $folder; foreach ($i in 1..30) { if ((Files $folder) -ge 3) { break }; Start-Sleep 1 }; Start-Sleep 3; Shot '40-names'; Dump '40-names'
$found = Told 'color' $folder; $made = @($found.PSObject.Properties)
Check 'three images with the same name make three files (#204)' ($made.Count -eq 3)
Check 'each file is another one of the three images (#204)' ((($made.Value.color | Sort-Object) -join ' ') -eq 'blue green red')
Check 'the image that was never opened is exported at its own size (#203)' (@($made.Value | Where-Object { $_.color -eq 'blue' -and $_.size -eq '1280x720' }).Count -eq 1)
CloseApp

# ---------- Cancel (#207) ----------
Projects 'many'; $folder = 'C:\data-care\many'
ExportAll 60 $folder; foreach ($i in 1..120) { if ((Files $folder) -ge 3) { break }; Start-Sleep -Milliseconds 500 }
Shot '41-running'; Say "$(Files $folder) files when Cancel is pressed"; Click '^Cancel$' 'Button'; Start-Sleep 3
$then = Files $folder; Shot '41-cancelled'; Dump '41-cancelled'
Check 'the export was running when it was cancelled' ($then -ge 3 -and $then -lt 50)
Keys '{ESC}'; Keys '{ESC}'; Menu 'DC Many 1' 'Export'; Check 'another Export window opens' ([bool](WaitFor '^Export Image$' 20))
Start-Sleep 60; $now = Files $folder; Say "files: $then after Cancel, $now a minute later"; Shot '41-later'; Dump '41-later'
Check 'no more files are written after Cancel (#207)' ($now -eq $then)
Check 'the window opened later stays open (#207)' ([bool](Find '^Export Image$'))
CloseApp
