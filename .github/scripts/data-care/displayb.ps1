# A second display (#165): the choice in the tray menu, after a restart, and
# without the chosen display. What is on the result proves the display.
. "$PSScriptRoot\second-display.ps1"
# An entry of an open menu of Windows, clicked with the mouse.
function Entry($rx, $sec = 5, [switch]$Look) {
  $t = Get-Date
  do {
    $all = [M]::Open()
    foreach ($e in $all) { $x, $y, $text = $e -split '\|', 3; if ($text -match $rx) { if (-not $Look) { Say "menu: $text at $x, $y"; Glide ([int]$x) ([int]$y); Start-Sleep -Milliseconds 300; Tap }; return $true } }
    Start-Sleep -Milliseconds 300
  } while (((Get-Date) - $t).TotalSeconds -lt $sec)
  Say "not in the menu: $rx. Open: $(($all | ForEach-Object { ($_ -split '\|', 3)[2] }) -join '; ')"; $false
}
# Opens the menu of the tray icon; Windows can keep the icon behind its arrow.
function Tray {
  foreach ($try in 1..3) {
    $found = TapOn '^Backstage' 'Button' 4 'explorer' -Right
    if (-not $found) { [void](TapOn 'Show Hidden Icons|^Notification Chevron' 'Button' 4 'explorer'); $found = TapOn '^Backstage' 'Button' 4 'explorer' -Right }
    if (Entry '^Quit Backstage' 4 -Look) { return $true }
    Shot "tray-try-$try"; Keys '{ESC}'
  }
  $false
}
function FromTray($rx, $shot) {
  $open = Tray; Shot "$shot-menu"; [void](Entry '^Display to record'); Start-Sleep 1; Shot "$shot-displays"
  $open -and (Entry $rx)
}
if ($script:ready) {
# ---------- 1. The tray menu ----------
Check 'display 2 is in the tray menu' (FromTray ', 1280 x 720$' '1'); Start-Sleep 1
Check 'display 2 chosen in the tray menu is remembered' ((Chosen) -eq 1280)
Take 'display 2 chosen in the tray menu' 2 { Point 1 300 500; Combo '1' }
Take 'record in the tray menu, display 2 chosen' 2 { [void](Tray); [void](Entry '^Record the display'); Point 1 300 500 }
Check 'the main display is in the tray menu' (FromTray ", $($script:one[2]) x $($script:one[3])$" '2'); Start-Sleep 1
Check 'the main display chosen in the tray menu is remembered' ((Chosen) -eq $script:one[2])
Take 'the main display chosen in the tray menu' 1 { Point 2 300 500; Combo '1' }
[void](FromTray ', 1280 x 720$' '3')

# ---------- 2. After a restart ----------
CloseApp; Launch; Hide
Take 'display 2 after a restart' 2 { Point 1 300 500; Combo '1' }

# ---------- 3. Without the chosen display ----------
$device = Get-PnpDevice -Class Display | Where-Object { (Get-PnpDeviceProperty -InstanceId $_.InstanceId -KeyName DEVPKEY_Device_HardwareIds -EA SilentlyContinue).Data -contains 'Root\MttVDD' }
Say "unplug: $($device.InstanceId)"; Disable-PnpDevice $device.InstanceId -Confirm:$false
Check 'display 2 is gone' (DisplaysBecome 1); Tiles; Shot '3-unplugged'
Take 'without display 2' 1 { Point 1 300 500; Combo '1' }
Check 'the choice is kept while display 2 is gone' ((Chosen) -eq 1280)
Enable-PnpDevice $device.InstanceId -Confirm:$false
Check 'display 2 is back' (DisplaysBecome 2); Tiles
Take 'display 2 is back' 2 { Point 1 300 500; Combo '1' }
}
