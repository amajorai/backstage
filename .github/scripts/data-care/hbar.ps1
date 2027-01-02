# The area picker never stays over the screen (#336), one press of the toolbar
# shortcut shows the toolbar (#341), and Ctrl+Shift+R opens New recording with
# the toolbar on the screen too (#338).
. "$PSScriptRoot\capture-toolbar.ps1"
python $helper video $data; Check 'the recorder is set up' ($LASTEXITCODE -eq 0); Visible; Launch; MainFront

# ---------- #336: a take begins while the picker is open ----------
function Area { Glide 500 300; [U]::mouse_event(2, 0, 0, 0, 0); Start-Sleep -Milliseconds 200; Glide 1100 640; [U]::mouse_event(4, 0, 0, 0, 0); Start-Sleep 1 }
# Whether a click reaches the main window: the page under the picker changes.
function Reaches($shot) { $to = Seek '^Trash$' 'Button' 5; if (-not $to) { Say 'no Trash button'; return $false }; $x, $y = Middle $to; TapAt $x $y; Start-Sleep 2; See $shot; $ok = [bool](Look 'Trash is empty|^Empty trash|^Restore|Deleted'); [void](TapOn '^(Gallery|Home|All projects|Library)$' '' 3); $ok }
foreach ($key in 'R', '1') {
  Combo '2'; Start-Sleep 2; Area; $open = [bool](Seek $picker); See "1-picker-$key"; $was = @(Files); Combo $key
  $gone = Gone $picker 6; $up = Runs $was; See "1-take-$key"; Say "picker open=$open, gone after $gone s, take up after $up s"
  Check "#336 Alt+Shift+$key with the picker open: the picker closes" ($open -and $gone -ge 0); Check "#336 Alt+Shift+$key with the picker open: the take runs" ($up -ge 0)
  if ($key -eq 'R') { Check '#336 clicks reach the window again' (Reaches '1-click') }
  if ($gone -lt 0) { Keys '{ESC}'; if (Look $picker) { [void](TapOn '^Cancel$' 'Button' 2) } }; [void](Finish); MainFront
}
# A start that is refused: the picker comes up while the last take is still being saved.
Combo '1'; [void](Seek $live '' 30); Start-Sleep 3; [void][Slow]::Now(); Combo 'R'; Start-Sleep -Milliseconds 400; Combo '2'; Start-Sleep 2; $open = [bool](Seek $picker '' 2); if (-not $open) { Area; $open = [bool](Seek $picker '' 3) }; See '1-saving'
if ($open) {
  [void](TapOn '^Record$' 'Button' 5); $gone = Gone $picker 5; See '1-refused'; Say "the picker went after $gone s, recording=$([bool](Look $live))"
  Check '#336 Record in the picker while the last take is saved: refused, and the picker closes' ($gone -ge 0)
} else { Say 'the picker did not open while the last take was saved'; Check '#336 nothing covers the screen while the last take is saved' (-not (Look $picker)) }
[Slow]::Free(); Start-Sleep 12; if (Look $live) { [void](Finish) }; Keys '{ESC}'
# And the ways out that always worked.
Combo '2'; Start-Sleep 2; Area; $open = [bool](Seek $picker); Keys '{ESC}'; Start-Sleep -Milliseconds 500; Keys '{ESC}'; Check '#336 Escape still closes the picker' ($open -and (Gone $picker 5) -ge 0); See '1-escape'

# ---------- #341: one press shows the toolbar ----------
CloseApp; Launch; MainFront; $preview = '^Screenshot saved$'
function Press-T($name, $want) { Combo 'T'; Start-Sleep 2; $is = Toolbar; See "2-$name"; Say "${name}: toolbar=$is preview=$([bool](Look $preview))"; $is -eq $want }
[void](SetToolbar $false)
Combo 'F'; $card = [bool](Seek $preview '' 15); See '2-preview'; Check 'a screenshot shows its preview, without the toolbar' ($card -and -not (Toolbar))
Check '#341 one press with the preview on the screen shows the toolbar' ((Press-T 'over-preview' $true) -and $card)
Check '#341 a press with the toolbar and the preview on the screen hides both' ((Press-T 'toolbar' $false) -and -not (Bar))
[void](SetToolbar $false); [void](Gone $preview 15)
Check '#341 a press with nothing on the screen shows it' (Press-T 'nothing' $true)
Check '#341 a press with only the toolbar on the screen hides it' ((Press-T 'toolbar-only' $false) -and -not (Bar))

# ---------- #338: Ctrl+Shift+R with the toolbar on the screen ----------
function Dialogs { @(Els | Where-Object { $_.Current.Name -match '^Start recording( Enter)?$' }).Count }
$ask = '^Start recording( Enter)?$'
[void](SetToolbar $true); MainFront; Check 'the toolbar is on the screen and New recording is not open' ((Toolbar) -and -not (Look $ask)); InApp 'R'
$opens = [bool](Seek $ask 'Button' 15); See '3-with'; Check '#338 Ctrl+Shift+R with the toolbar on the screen opens New recording' ($opens -and (Toolbar))
InApp 'R'; Start-Sleep 3; See '3-again'; Check '#338 pressed again it stays open and nothing starts' ([bool](Look $ask) -and -not (Look $live) -and -not (Look $counts) -and (Ffmpegs) -eq 0)
Keys '{ESC}'; Start-Sleep 1; Check '#338 Escape closes it, the toolbar stays' ((Gone $ask 5) -ge 0 -and (Toolbar)); [void](SetToolbar $false); MainFront
InApp 'R'; $opens = [bool](Seek $ask 'Button' 15); See '3-without'; Check '#338 without the toolbar it opens New recording as before' ($opens -and -not (Toolbar)); Keys '{ESC}'; CloseApp
