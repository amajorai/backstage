# The search model (880 MB) downloads once, whichever screen is open (#244):
# turned on in the first setup, then Next, Back and Settings > AI. Every screen
# shows the same download, no switch asks for a second one, and at the end
# search is on. A web proxy on this machine counts the bytes, and keeps the
# download slow while the screens are visited.
$counter = 'C:\data-care\counter'; New-Item -ItemType Directory -Force $counter | Out-Null
$models = "$data\models\embeddings"; $running = '^(Downloading the search model|Setting up search\.|Getting the search model ready)'
function OpenSettings($tab) { Click '^Settings$' 'Button'; Start-Sleep 2; Click "^$tab$" 'TabItem'; Start-Sleep 2 }
function Rate($n) { Set-Content "$counter\rate.txt" $n -NoNewline; Say "speed of the download: $(if ($n) { "$($n / 1MB) MB/s" } else { 'no limit' })" }
function Seen { foreach ($i in 1..10) { try { return Get-Content "$counter\seen.json" -Raw -EA Stop | ConvertFrom-Json } catch { Start-Sleep -Milliseconds 200 } } }
# A link to a file counts as nothing: the file itself is counted.
function OnDisk { [long](Get-ChildItem $models -Recurse -File -Force -EA SilentlyContinue | Where-Object { -not $_.LinkType } | Measure-Object Length -Sum).Sum }
function SearchOn { (Get-Content "$data\settings.json" -Raw | ConvertFrom-Json).semantic_search_enabled -eq $true }
# The switch in the row "Search by description". It has no name of its own.
function Knob {
  $row = Find '^Search by description$' 'Text'; $w = Win; if (-not $row -or -not $w) { return $null }
  try { $row.GetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern).ScrollIntoView(); Start-Sleep -Milliseconds 500 } catch {}
  $can = New-Object Windows.Automation.PropertyCondition $AE::IsTogglePatternAvailableProperty, $true; $y = (Middle $row)[1]
  foreach ($e in $w.FindAll($DESC, $can)) { try { $r = $e.Current.BoundingRectangle; if (-not $r.IsEmpty -and [Math]::Abs($r.Y + $r.Height / 2 - $y) -lt 45) { return $e } } catch {} }
  $null
}
function IsOn($e) { $e -and "$($e.GetCurrentPattern([Windows.Automation.TogglePattern]::Pattern).Current.ToggleState)" -eq 'On' }
function Line { $e = Find $running; if ($e) { $e.Current.Name } else { '' } }
# The size of the biggest file as its folder lists it, and as the file itself says. Windows brings the list up to date when the file is closed.
function Sizes {
  $big = Get-ChildItem $models -Recurse -File -Force | Where-Object { -not $_.LinkType } | ForEach-Object {
    $true_size = try { $s = [IO.File]::Open($_.FullName, 'Open', 'Read', 'ReadWrite, Delete'); $s.Length; $s.Dispose() } catch { -1 }
    [pscustomobject]@{ Name = $_.Name; Listed = $_.Length; Real = $true_size }
  } | Sort-Object Real | Select-Object -Last 1
  Say "biggest file: $($big.Name) listed with $($big.Listed) bytes, holds $($big.Real) bytes"; $big
}
function Percent($text) { if ($text -match '(\d+)%') { [int]$Matches[1] } else { -1 } }
# What a screen says about the download that is going on. $settings: the switch stays, but takes no click.
function Shows($screen, $shot, [switch]$settings) {
  [void](WaitFor '^Search by description$' 15 'Text'); $text = ''; foreach ($i in 1..12) { $text = Line; if ((Percent $text) -ge 0) { break }; Start-Sleep -Milliseconds 500 }
  $knob = Knob; $can = [bool]($knob -and $knob.Current.IsEnabled); Shot $shot; Dump $shot; Say "${screen}: '$text', a switch to press: $can"
  Check "${screen}: it shows the running download with its percent" ((Percent $text) -ge 0)
  Check "${screen}: nothing there starts a second download" (-not $can)
  # The old fault, as a user meets it: a switch that is off asks to be pressed.
  if ($can -and -not (IsOn $knob)) { ClickEl $knob; Say 'pressed the switch again'; Start-Sleep 9; Shot "$shot-pressed"; Dump "$shot-pressed" }
  Percent $text
}

Rate 5MB
$proxy = Start-Process python -ArgumentList "$PSScriptRoot\modela.py", 18899, $counter -PassThru -WindowStyle Hidden
try {
  Start-Sleep 3; $env:HTTPS_PROXY = 'http://127.0.0.1:18899'
  python "$PSScriptRoot\savea.py" setting $data onboarding_completed false; Launch
  Check 'model: the first setup shows' ([bool](WaitFor '^Skip setup$' 30 'Button'))
  function Step($title) { foreach ($i in 1..15) { if (WaitFor "^$title$" 1) { Start-Sleep 1; return $true }; Click '^Next$' 'Button' 5 }; $false }
  Check 'model: the search step shows' (Step 'Find work by how it looks')
  Check 'model: nothing was downloaded yet' ((OnDisk) -eq 0 -and -not (SearchOn))
  $knob = Knob; Check 'model: search can be turned on, and is off' ($knob -and $knob.Current.IsEnabled -and -not (IsOn $knob)); Shot '1-off'; Dump '1-off'
  if ($knob) { ClickEl $knob }; [void](WaitFor '^Downloading the search model: \d+%' 60)
  $p1 = Shows 'first setup' '1-started'
  Click '^Next$' 'Button'; Check 'model: Next goes on to the next step' ([bool](WaitFor '^Enable Discovery$' 10)); Start-Sleep 3
  Click '^Back$' 'Button'; Check 'model: Back comes back' ([bool](WaitFor '^Find work by how it looks$' 10))
  $p2 = Shows 'first setup after Next and Back' '2-back'
  Click '^Back$' 'Button'; Start-Sleep 2; Click '^Next$' 'Button'; [void](WaitFor '^Find work by how it looks$' 10)
  $p3 = Shows 'first setup after Back and Next' '3-next'
  Click '^Skip setup$' 'Button'; Start-Sleep 4; OpenSettings 'AI'
  $p4 = Shows 'Settings > AI' '4-settings' -settings
  Keys '{ESC}'; Start-Sleep 2; OpenSettings 'AI'
  $p5 = Shows 'Settings > AI opened again' '5-settings' -settings
  Say "percent on the five screens: $p1 $p2 $p3 $p4 $p5"
  Check 'model: the percent never goes back from screen to screen' ($p1 -ge 0 -and $p1 -le $p2 -and $p2 -le $p3 -and $p3 -le $p4 -and $p4 -le $p5 -and $p5 -lt 95)
  # The percent against what has arrived. 5 points: the text is a little older than the count.
  $now = Percent (Line); $came = (Seen).model_bytes; $true_percent = [int]($came / 922514521 * 100); [void](Sizes); Shot '5-percent'
  Say "the screen says $now%, on the network came $came bytes, which is $true_percent%"
  Check 'model: the percent on the screen is what has arrived' ($now -ge 0 -and $true_percent -ge 10 -and [Math]::Abs($now - $true_percent) -le 5)
  Rate 0; $t = Get-Date; while (((Get-Date) - $t).TotalMinutes -lt 15 -and -not (Test-Path "$models\.models-installed")) { Start-Sleep 2 }
  Check 'model: the download is done' (Test-Path "$models\.models-installed"); Say "done after $([int]((Get-Date) - $t).TotalSeconds) s at full speed"
  foreach ($i in 1..30) { if ((SearchOn) -and -not (Line)) { break }; Start-Sleep 1 }
  $knob = Knob; Shot '6-done'; Dump '6-done'
  Check 'model: Settings > AI no longer shows a download' (-not (Line))
  Check 'model: search is on, on the screen and on the disk' ((IsOn $knob) -and (SearchOn))
  Start-Sleep 5; $disk = OnDisk; $seen = Seen; Say "on the disk: $disk bytes; on the network: $($seen | ConvertTo-Json -Compress -Depth 5)"
  Get-ChildItem $models -Recurse -File -Force | ForEach-Object { "$($_.Length) $($_.LinkType) $($_.FullName)" } | Set-Content "$Out\model-files.txt"
  Check 'model: the counter saw the whole download' ($disk -gt 800MB -and $seen.model_bytes -ge $disk * 0.98)
  Check 'model: the network carried it once' ($seen.model_bytes -gt 0 -and $seen.model_bytes -le $disk * 1.05)
  # The model has some files: where one ends and the next begins, both can count in the same second.
  Check 'model: never two transfers side by side' ($seen.seconds -gt 20 -and $seen.seconds_side_by_side -le 3)
  $double = Get-ChildItem $models -Recurse -File -Force | Where-Object { -not $_.LinkType -and $_.Length -gt 1MB } | Group-Object Length | Where-Object Count -gt 1; $parts = Get-ChildItem $models -Recurse -File -Force -Filter '*.part'
  Check 'model: no second copy and no half file on the disk' (-not $double -and -not $parts)
  # After a restart search is still on and nothing is fetched again.
  CloseApp; Launch; OpenSettings 'AI'; [void](WaitFor '^Search by description$' 15 'Text'); Start-Sleep 5; $knob = Knob; Shot '7-again'; Dump '7-again'
  Check 'model: after a restart search is still on' ((IsOn $knob) -and (SearchOn) -and -not (Line))
  Start-Sleep 5; $later = Seen; Say "model bytes after the restart: $($later.model_bytes)"; Check 'model: after a restart nothing is downloaded again' ($later.model_bytes - $seen.model_bytes -lt 5MB)
  CloseApp
} finally { Remove-Item Env:HTTPS_PROXY -EA SilentlyContinue; Stop-Process $proxy -Force -EA SilentlyContinue; Copy-Item "$counter\seen.json" "$Out\network.json" -EA SilentlyContinue }
