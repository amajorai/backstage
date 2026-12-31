# A second display (#165): the one under the pointer, the choice in the toolbar
# and in the picker of an area. What is on the result proves the display.
. "$PSScriptRoot\second-display.ps1"
if ($script:ready) {
# ---------- 1. Nothing chosen: the display under the pointer ----------
Point 2 300 500; Combo 'F'; Start-Sleep 5; Shot '1-screenshot'
Check 'pointer on display 2: a screenshot' (@(Get-ChildItem $shots -Filter *.png).Count -eq 1)
Shows 'pointer on display 2, screenshot' "$shots\*.png" 2
Start-Sleep 6; Take 'pointer on display 2' 2 { Point 2 300 500; Combo '1' }
Take 'pointer on the main display' 1 { Point 1 300 500; Combo '1' }

# ---------- 2. The toolbar, the pointer on the main display ----------
# It stays on the screen after a recording, and the shortcut would hide it then.
Point 1 300 500; if (-not (Seek '^Display to record: ' 'Button' 4)) { Combo 'T' }; Check 'the toolbar shows the display button' ([bool](Seek '^Display to record: Under the pointer$' 'Button'))
[void](TapOn '^Display to record: ' 'Button'); $offer = Seek '1280 × 720' 'Button'; Shot '2-displays'
Check 'the toolbar offers display 2 with its size' ([bool]$offer)
[void](TapOn '1280 × 720' 'Button'); Start-Sleep 1; Shot '2-chosen'
Check 'the toolbar says Display 2' ([bool](Seek '^Display to record: Display 2$' 'Button' 5)); Check 'display 2 chosen in the toolbar is remembered' ((Chosen) -eq 1280)
Take 'display 2 chosen in the toolbar' 2 { [void](TapOn '^Record$' 'Button'); Point 1 300 500 }

# ---------- 3. The picker of an area ----------
function Area($on) { Point $on 200 150; [U]::mouse_event(2, 0, 0, 0, 0); Start-Sleep -Milliseconds 200; Point $on 840 510; [U]::mouse_event(4, 0, 0, 0, 0); Start-Sleep 1; Shot "3-area-$on"; Keys '{ENTER}' }
function On($rx) { $e = Seek $rx 'Button' 8; if (-not $e) { return 0 }; $x, $y = Middle $e; Say "$($e.Current.Name) at $x, $y"; if ($x -ge $script:two[0] -and $x -lt $script:two[0] + $script:two[2]) { 2 } else { 1 } }
Point 1 300 500; Combo '2'; $at = On '^Display 2$'; Shot '3-picker'; Check 'the picker opens on the chosen display 2' ($at -eq 2)
[void](TapOn '^Main display$' 'Button'); Start-Sleep 2; $at = On '^Main display$'; Shot '3-picker-main'; Check 'Main display in the picker moves it there' ($at -eq 1)
Check 'the main display chosen in the picker is remembered' ((Chosen) -eq $script:one[2])
Take 'area on the main display chosen in the picker' 1 { Area 1 } $true
Point 1 300 500; Combo '2'; $at = On '^Main display$'; Check 'the picker opens on the chosen main display' ($at -eq 1)
[void](TapOn '^Display 2$' 'Button'); Start-Sleep 2; $at = On '^Display 2$'; Shot '3-picker-2'; Check 'Display 2 in the picker moves it there' ($at -eq 2)
Check 'display 2 chosen in the picker is remembered' ((Chosen) -eq 1280)
Take 'area on display 2 chosen in the picker' 2 { Area 2 } $true
Take 'the last area again on display 2' 2 { Point 1 300 500; Combo '4' } $true
}
