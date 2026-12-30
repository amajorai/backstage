# GIF and MP4 of a design with two animations and an odd size (#208), and
# Escape during a long GIF (#207). Dot-sourced by data-care-windows.ps1.
. "$PSScriptRoot\exporta.ps1"
# The frame rate slider, moved to its end: 30 pictures a second.
function Fastest {
  $slider = (Win).FindAll($DESC, (New-Object Windows.Automation.PropertyCondition($AE::ControlTypeProperty, [Windows.Automation.ControlType]::Slider))) | Select-Object -Last 1
  Check 'the frame rate can be set' ([bool]$slider); if ($slider) { try { $slider.SetFocus() } catch { ClickEl $slider }; Keys '{END}' }
}
function Moving($name, $format, $file, [switch]$Fast) {
  Menu $name 'Export'; Check "the Export window of $name is open" ([bool](WaitFor '^Export Image$' 20)); Start-Sleep 2
  Click "^$format$"; if ($Fast) { Fastest }; Shot "42-$(Split-Path $file -Leaf)"; Dump "42-$(Split-Path $file -Leaf)"
  Click '^Export \(1\)$'; Path $file
}
Projects 'moving'
foreach ($try in @('GIF', 'fifteen.gif', 15), @('GIF', 'thirty.gif', 30), @('MP4', 'fifteen.mp4', 15), @('MP4', 'thirty.mp4', 30)) {
  $file = "C:\data-care\$($try[1])"; $what = "$($try[0]) with $($try[2]) pictures a second"
  Moving 'DC Moving' $try[0] $file -Fast:($try[2] -eq 30)
  $told = Message "^$($try[0]) export (successful|failed)" "42-$($try[1])-end" 90; Start-Sleep 6
  Check "${what}: a design of 641 x 361 is exported (#208)" ((Test-Path $file) -and $told -match 'successful')
  $found = if (Test-Path $file) { Told 'plays' $file }
  Check "${what}: it plays for 2 seconds, as the longest animation (#208)" ($found -and [Math]::Abs($found.seconds - 2) -le 0.04)
  Check "${what}: both animations keep playing at the right speed (#208)" ($found.checked -ge 10 -and -not $found.wrong)
  if (Find '^Export Image$') { Keys '{ESC}'; Start-Sleep 2 }
}

$file = 'C:\data-care\long.gif'; Moving 'DC Long' 'GIF' $file
# Windows does not list the message while the Export window is open, so it is read from the picture.
Shot '43-running'; $early = -not (Test-Path $file); Keys '{ESC}'
# The window closes after the step that is running, such as packing the pictures.
foreach ($i in 1..15) { Start-Sleep 1; if (-not (Find '^Export Image$')) { break } }; Say "the window closed after $i s"; Shot '43-cancelled'
$read = python $helper read 'Preparing|Capturing|Encoding' "$Out\43-running.png" | ConvertFrom-Json; Say "message when Escape was pressed: $($read.text)"
Check 'the long GIF was being made when Escape was pressed' ($early -and $read.found -and -not (Test-Path $file) -and -not (Find '^Export Image$'))
Menu 'DC Moving' 'Export'; Check 'another Export window opens' ([bool](WaitFor '^Export Image$' 20))
Start-Sleep 75; Shot '43-later'; Dump '43-later'
Check 'no GIF is written after Escape (#207)' (-not (Test-Path $file))
Check 'the window opened later stays open (#207)' ([bool](Find '^Export Image$'))
CloseApp
