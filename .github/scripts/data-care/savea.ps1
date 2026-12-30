# Saving in the image editor, part a: a project that cannot be read (#185).
# The functions at the top are also used by saveb.ps1 and savec.ps1.
#
# Edits and saves are made with the real keys. What the open editor holds is read
# through the app's own MCP bridge, which is also how an assistant saves.
$maker = "$PSScriptRoot\savea.py"

function Sha($id) { (Get-ChildItem "$data\thumbnails\$id" -File | Sort-Object Name | ForEach-Object { "$($_.Name)=$((Get-FileHash $_.FullName).Hash)" }) -join ' ' }
function OnDisk($id) { $text = python $maker layers $data $id; $o = $text | ConvertFrom-Json; Say "on disk ${id}: whole=$($o.whole) layers=$($o.names -join ', ')"; $o }
function Tool($name, $with = @{}) {
  $body = @{ jsonrpc = '2.0'; id = 1; method = 'tools/call'; params = @{ name = "backstage_$name"; arguments = $with } } | ConvertTo-Json -Depth 9
  try { $r = Invoke-RestMethod 'http://127.0.0.1:37842/mcp' -Method Post -ContentType 'application/json' -Headers @{ Authorization = "Bearer $script:token" } -Body $body -TimeoutSec 90 }
  catch { return [pscustomobject]@{ failed = $true; text = "$($_.Exception.Message)"; value = $null } }
  $text = "$(@($r.result.content)[0].text)"; $value = $r.result.structuredContent; if (-not $value) { try { $value = $text | ConvertFrom-Json } catch {} }
  [pscustomobject]@{ failed = [bool]($r.error -or $r.result.isError); text = "$text$($r.error.message)"; value = $value }
}
function Names { @((Tool 'get_editor_state').value.layers | ForEach-Object { $_.name }) }
# Waits until the open editor holds a layer with this name.
function Holds($name, $sec = 60) { $t = Get-Date; while (((Get-Date) - $t).TotalSeconds -lt $sec) { if ((Names) -contains $name) { return $true }; Start-Sleep -Milliseconds 300 }; $false }
function OpenTile($name) { $e = WaitFor "^$([regex]::Escape($name))$" 30 'Image'; if ($e) { ClickEl $e } else { Say "no tile $name" } }
function Written($id) { (Get-Item "$data\thumbnails\$id\layers.json" -EA SilentlyContinue).LastWriteTimeUtc }
# Ctrl+S, then waits until layers.json is a new file and the save is over.
function Save($id, $sec = 60) {
  $old = Written $id; $t = Get-Date; Keys '^s'
  while (((Get-Date) - $t).TotalSeconds -lt $sec) { if ((Written $id) -ne $old) { Start-Sleep 1; while ((Find '^Saving') -and ((Get-Date) - $t).TotalSeconds -lt $sec) { Start-Sleep -Milliseconds 300 }; Start-Sleep 1; return $true }; Start-Sleep -Milliseconds 200 }
  $false
}
# Closes the tab with Ctrl+W, or with the cross on it: whether the app asks because of
# unsaved changes. The tab stays open then. $closed says whether the tab is gone.
function Asks($shot, [switch]$Cross) {
  Front; $tab = Find '^SV ' 'TabItem'
  if ($Cross -and $tab) { $r = $tab.Current.BoundingRectangle; [void][U]::SetCursorPos([int]($r.Right - 13), [int]($r.Y + $r.Height / 2)); Start-Sleep -Milliseconds 400; Press } else { Keys '^w' }
  $e = WaitFor '^Unsaved Changes$' 4; Shot $shot; if ($e) { Click '^Cancel$' 'Button'; Start-Sleep 1 }
  $script:closed = [bool]$tab -and -not (Find '^SV ' 'TabItem'); Say "$(if ($Cross) { 'cross' } else { 'Ctrl+W' }): asks before closing: $([bool]$e), tab closed: $script:closed"; [bool]$e
}
function MakeProjects($images) {
  python $maker seed $data $images; Check 'projects for the save tests made' ($LASTEXITCODE -eq 0)
  Launch; Click '^Settings$' 'Button'; Start-Sleep 2; Click '^MCP bridge$' 'TabItem'; Start-Sleep 2; Click '^Copy token$' 'Button'; Start-Sleep 1
  $script:token = "$(Get-Clipboard)".Trim(); Keys '{ESC}'; Start-Sleep 1
  $found = Tool 'get_projects'; Check 'the app answers what is open' (-not $found.failed -and $found.text -match 'sv-big'); if ($found.failed) { Say "bridge: $($found.text)" }
  CloseApp
}

if ($Part -ne 'savea') { return }

MakeProjects 12
$refused = 'This project could not be opened'

# ---------- A damaged layers.json without a recovery copy ----------
$old = Sha 'dc-damaged'; Say $old
Launch; OpenTile 'DC Damaged'
Check 'damaged file: the app says that the project could not be opened' ((Message "^$refused" 'a1-open' 20) -ne '')
Keys 'r'; Start-Sleep 1; Say "on the canvas: $((Names) -join ', ')"; Keys '^s'
Check 'damaged file: Ctrl+S says that it did not save' ((Message '^Not saved: the project could not be opened' 'a1-save' 15) -ne '')
Start-Sleep 3; Check 'damaged file: every file is the same after Ctrl+S (sha256)' ((Sha 'dc-damaged') -eq $old)
Start-Sleep 6; Click '^Save$' 'Button'; Click '^Save$' 'MenuItem'; Shot 'a1-menu'; Start-Sleep 5
Check 'damaged file: every file is the same after Save in the menu (sha256)' ((Sha 'dc-damaged') -eq $old)
$r = Tool 'save_project'; Say "assistant: $($r.text)"
Check 'damaged file: a save by an assistant is refused and says why' ($r.failed -and $r.text -match 'could not be opened, so it was not saved')
Check 'damaged file: every file is the same after the save by an assistant (sha256)' ((Sha 'dc-damaged') -eq $old)
Keys '^w'; Start-Sleep 2; if (Find '^Unsaved Changes$') { Click '^Discard$' 'Button' }; Start-Sleep 8; Keys '^+t'
Check 'damaged file: the reopened tab says it again' ((Message "^$refused" 'a1-reopen' 20) -ne '')
Keys 'r'; Start-Sleep 1; Keys '^s'; Start-Sleep 5; Shot 'a1-reopen-save'
CloseApp; Check 'damaged file: every file is the same after reopen, save and quit (sha256)' ((Sha 'dc-damaged') -eq $old)

# ---------- A damaged layers.json with a newer recovery copy ----------
$old = Sha 'sv-lost'; $kept = (Get-FileHash "$data\recovery\sv-lost.json").Hash
Launch; OpenTile 'SV Lost'
Check 'recovery copy: the app offers it' ([bool](WaitFor '^Recover Unsaved Work\?$' 20)); Start-Sleep 1; Shot 'a2-offer'; Dump 'a2-offer'
Check 'recovery copy: the message is there too' ((python $helper read $refused "$Out\a2-offer.png" | ConvertFrom-Json).found)
Keys '{ESC}'; Start-Sleep 2; Keys 'r'; Start-Sleep 1; Keys '^s'; Start-Sleep 5; Shot 'a2-escape-save'
Check 'recovery copy: closed without an answer, Ctrl+S changes no file and keeps the copy (sha256)' ((Sha 'sv-lost') -eq $old -and (Get-FileHash "$data\recovery\sv-lost.json" -EA SilentlyContinue).Hash -eq $kept)
CloseApp; Launch; OpenTile 'SV Lost'
Check 'recovery copy: it is offered again' ([bool](WaitFor '^Recover Unsaved Work\?$' 20))
Click '^Recover$' 'Button'; Check 'recovery copy: Recover brings the layers' (Holds 'SV Kept Box' 15); Start-Sleep 1; Shot 'a2-recovered'
Check 'recovery copy: before a save the files are the same (sha256)' ((Sha 'sv-lost') -eq $old)
$saved = Save 'sv-lost'; Shot 'a2-saved'; $disk = OnDisk 'sv-lost'
Check 'recovery copy: now a save writes the recovered layers' ($saved -and $disk.whole -and $disk.names -contains 'SV Kept Box' -and $disk.names -contains 'Background')
CloseApp; Launch; OpenTile 'SV Lost'; Check 'recovery copy: after a restart the project opens' ((Holds 'SV Kept Box' 20) -and -not (Find "^$refused")); Shot 'a2-restart'; CloseApp

# ---------- A layers.json that another program holds ----------
$old = Sha 'sv-lock'
Launch; $busy = Lock 'thumbnails\sv-lock\layers.json'; OpenTile 'SV Lock'
Check 'file in use: the app says that the project could not be opened' ((Message "^$refused" 'a3-open' 20) -ne '')
$busy.Dispose(); Start-Sleep 1; Keys 'r'; Start-Sleep 1; Keys '^s'
Check 'file in use: Ctrl+S after it is free says that it did not save' ((Message '^Not saved: the project could not be opened' 'a3-save' 15) -ne '')
Start-Sleep 3; Check 'file in use: every file is the same (sha256)' ((Sha 'sv-lock') -eq $old)
CloseApp; Launch; OpenTile 'SV Lock'; Check 'file in use: once it is free the project opens with its layers' (Holds 'SV Lock Box' 20); Shot 'a3-free'; CloseApp

# ---------- A tab closed and reopened while it loads ----------
$old = Sha 'sv-big'; $whole = OnDisk 'sv-big'
Launch; $open = Tool 'open_project' @{ projectId = 'sv-big' }; $save = Tool 'save_project'; $seen = Names
Say "open: $($open.text) save: $($save.text) on the canvas then: $($seen -join ', ')"
if ($seen -contains 'SV Noise 1') { NotTested 'a save by an assistant while the project loads' 'the project was loaded already' }
else { Check 'loading: a save by an assistant is refused and says why' ($save.failed -and $save.text -match 'still loading') }
Check 'loading: every file is the same (sha256)' ((Sha 'sv-big') -eq $old)
CloseApp
# With the real mouse and keys only. The bridge is asked nothing before the tab is open again.
Copy-Item "$data\thumbnails\sv-big" 'C:\data-care\sv-big' -Recurse; New-Item 'C:\data-care\sv-db' -ItemType Directory | Out-Null; Copy-Item "$data\gallery.db*" 'C:\data-care\sv-db'
foreach ($step in 'first 0', 'first 50', 'first 100', 'first 200', 'first 400', 'first 800', 'first 1500', 'first 4000', 'second 0', 'second 100', 'second 800') {
  $order, $ms = $step -split ' '; $what = "tab of the $order project closed $ms ms after the click on it and opened again"
  Launch; if ($order -eq 'second') { OpenTile 'SV Orig'; Start-Sleep 4; ClickEl (Find '^Home' 'TabItem'); Start-Sleep 2 }
  $tile = WaitFor '^SV Big$' 30 'Image'; try { $tile.GetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern).ScrollIntoView() } catch {}
  Start-Sleep 1; $x, $y = Middle $tile; [void][U]::SetCursorPos($x, $y); Start-Sleep -Milliseconds 400; [U]::mouse_event(2, 0, 0, 0, 0); [U]::mouse_event(4, 0, 0, 0, 0)
  Start-Sleep -Milliseconds ([int]$ms); [Windows.Forms.SendKeys]::SendWait('^w'); Start-Sleep 2; $gone = -not (Find '^SV Big' 'TabItem'); Shot "a4-closed-$order-$ms"
  [Windows.Forms.SendKeys]::SendWait('^+t'); Start-Sleep -Milliseconds 300; [Windows.Forms.SendKeys]::SendWait('^s'); Start-Sleep 1; $again = [bool](Find '^SV Big' 'TabItem')
  if (-not ($gone -and $again)) { Say "${what}: another tab was closed (gone=$gone again=$again)"; Shot "a4-other-$order-$ms"; CloseApp; continue }
  $full = Holds 'SV Noise 12' 40; Start-Sleep 2; $names = Names; Shot "a4-again-$order-$ms"; $same = (Sha 'sv-big') -eq $old
  $saved = Save 'sv-big' 30; $disk = OnDisk 'sv-big'; Say "${what}: $(@($names).Count) layers on the canvas, files untouched before the last save: $same, that save wrote: $saved"
  Check "$what has all layers" $full
  Check "$what and saved keeps all layers and pictures on the disk" ($saved -and $disk.whole -and ($disk.names -join '|') -eq ($whole.names -join '|') -and $disk.pictures -eq $whole.pictures)
  Check "$what and saved keeps the size of the canvas ($($disk.size))" ($disk.size -eq $whole.size)
  CloseApp; Remove-Item "$data\thumbnails\sv-big" -Recurse -Force; Copy-Item 'C:\data-care\sv-big' "$data\thumbnails\sv-big" -Recurse; Remove-Item "$data\gallery.db*" -Force; Copy-Item 'C:\data-care\sv-db\*' $data
}
