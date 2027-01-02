# Shared by the device parts (glost, gwait, gsync): the camera and microphone of
# the webview, chosen in New recording, unplugged or slow. Not a part of its own.
. "$PSScriptRoot\capture-toolbar.ps1"
$ask = '^Start recording( Enter)?$'
function OpenNew { GoHome; [void](TapOn '^(Add|Create)$' 'Button' 5); [void](TapOn '^New Recording$' 'MenuItem' 5); [bool](Seek $ask 'Button' 40) }
# A choice in New recording, by the first letters of its name.
function Choose($label, $text) { $e = Seek "^$label$" 'ComboBox'; if (-not $e) { Say "no choice $label"; return }; $e.SetFocus(); Start-Sleep -Milliseconds 300; Keys $text; Start-Sleep 3; Say "$label chosen" }
# The toolbar has the same choices, so it is out of the way meanwhile.
function InNew([scriptblock]$do) { $had = Bar; if ($had) { Combo 'T'; Start-Sleep 2 }; $open = OpenNew; if ($open) { $null = & $do; Keys '{ESC}'; $open = (Gone $ask 5) -ge 0 }; if ($had -and -not (Bar)) { Combo 'T'; Start-Sleep 2 }; $open }
function WithDevices($shot) { InNew { Choose 'Camera' 'Default'; Choose 'Microphone' 'Default'; See "$shot-chosen" } }
# The processes of the webview that hold the camera and the microphone.
function Services($kind) { $name = if ($kind -eq 'camera') { 'video_capture' } else { 'audio' }; @(Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object CommandLine -match "utility-sub-type=$name\.mojom\.") }
# As with a pulled plug, the webview loses the device at once.
function Unplug($kind) { $all = Services $kind; foreach ($p in $all) { Stop-Process -Id $p.ProcessId -Force }; Say "unplugged the ${kind}: $($all.Count) process(es)"; $all.Count -gt 0 }
function Raw($take, $kind) { Get-ChildItem "$take\$kind-raw.*" -EA SilentlyContinue | Select-Object -First 1 }
function Newest($was) { $file = Files | Where-Object { $_ -notin $was } | Select-Object -Last 1; if ($file) { Split-Path $file } }
function Grows($take, $kind, $sec = 15) { $t = Get-Date; $first = (Raw $take $kind).Length; do { Start-Sleep 1; $now = (Raw $take $kind).Length; if ($now -gt $first -and $now -gt 0) { return $true } } while (((Get-Date) - $t).TotalSeconds -lt $sec); $false }
function Sources($take) { $s = (Get-Content "$take\project.json" -Raw -EA SilentlyContinue | ConvertFrom-Json).sources; foreach ($k in 'display', 'camera', 'microphone') { Say "  ${k}: $($s.$k.path) $($s.$k.durationMs) ms from $($s.$k.offsetMs) ms" }; $s }
function Plays($take, $source) { if (-not $source.path) { return $false }; $text = & 'C:\data-care\ffmpeg.exe' -v error -xerror -i "$take\$($source.path)" -f null - 2>&1; $ok = $LASTEXITCODE -eq 0; Say "  $($source.path) plays: $ok $text"; $ok }
# Everything the app says about the take now.
function Told { $e = Look 'was disconnected|did not start|capture stopped|no longer connected|changed its size|not ready yet|not connected any more'; $e.Current.Name }
