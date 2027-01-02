# Helpers of the f parts of data-care: Settings > AI, with made-up keys and only
# this machine as the provider. Dot-sourced by them.
$net = "$PSScriptRoot\fnet.py"; $vault = "$data\secure_storage"
function Lines($file) { @(Get-Content $file -EA SilentlyContinue) }
# Starts one of the jobs of fnet.py and waits until it runs.
function Serve($what, $folder, $more = @()) {
  New-Item -ItemType Directory -Force $folder | Out-Null
  $p = Start-Process python -ArgumentList (@($net, $what, $folder) + $more) -PassThru -WindowStyle Hidden -RedirectStandardError "$Out\net-$what-errors.txt" -RedirectStandardOutput "$Out\net-$what-out.txt"
  foreach ($i in 1..90) { if (Test-Path "$folder\ready.txt") { Say "$what runs: $(Get-Content "$folder\ready.txt")"; return $true }; if ($p.HasExited) { break }; Start-Sleep 1 }
  Say "$what did not start: $(Get-Content "$Out\net-$what-errors.txt" -Raw)"; $false
}
function Until([scriptblock]$untilTest, $untilSec) { $untilStart = Get-Date; while (((Get-Date) - $untilStart).TotalSeconds -lt $untilSec) { if (& $untilTest) { return $true }; Start-Sleep -Milliseconds 500 }; $false }
function Kind($e) { $e.Current.ControlType.ProgrammaticName -replace 'ControlType.', '' }
function Visible($e) { if ($e) { try { $e.GetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern).ScrollIntoView(); Start-Sleep -Milliseconds 600 } catch {} } }
function Tab($name) { if (-not (Find "^$name$" 'TabItem')) { Click '^Settings$' 'Button'; Start-Sleep 2 }; Click "^$name$" 'TabItem'; Start-Sleep 3 }
function LeaveSettings { foreach ($i in 1..3) { if (-not (Find '^AI$' 'TabItem')) { return }; Keys '{ESC}'; Start-Sleep 1 } }
function Setting($key) { $v = (Get-Content "$data\settings.json" -Raw | ConvertFrom-Json).$key; Say "settings.json ${key}: $($v | ConvertTo-Json -Compress -Depth 9)"; $v }
function Saved($file) { Test-Path "$vault\$file.enc" }
# Takes a file so that others can read it, but not write or delete it.
function NoWrite($path) { Say "cannot be written or deleted: $path"; [IO.File]::Open("$data\$path", 'Open', 'Read', 'Read') }

# The switch beside a title.
function Switch-Of($title) {
  $text = WaitFor "^$([regex]::Escape($title))$" 15; if (-not $text) { Say "no row: $title"; return $null }
  Visible $text; $r = $text.Current.BoundingRectangle; $y = $r.Y + $r.Height / 2
  $can = New-Object Windows.Automation.PropertyCondition $AE::IsTogglePatternAvailableProperty, $true
  (Win).FindAll($DESC, $can) | Where-Object { $b = $_.Current.BoundingRectangle; $b.Width -gt 0 -and $b.X -gt $r.X -and [Math]::Abs($b.Y + $b.Height / 2 - $y) -lt 45 } | Sort-Object { $b = $_.Current.BoundingRectangle; [Math]::Abs($b.Y + $b.Height / 2 - $y) } | Select-Object -First 1
}
function State-Of($title) { $s = Switch-Of $title; $v = if ($s) { "$($s.GetCurrentPattern([Windows.Automation.TogglePattern]::Pattern).Current.ToggleState)" } else { 'missing' }; Say "switch '$title': $v"; $v }

# ---------- The providers ----------
# The button "Add key" or "Change" in the row of a provider. The name can also show in a list above.
function Row-Button($name) {
  foreach ($text in @(Els | Where-Object { $_.Current.Name -eq $name -and (Kind $_) -eq 'Text' })) {
    Visible $text; $y = (Middle $text)[1]
    $near = Els | Where-Object { $_.Current.Name -match '^(Add key|Change)$' -and (Kind $_) -eq 'Button' } | Sort-Object { [Math]::Abs((Middle $_)[1] - $y) } | Select-Object -First 1
    if ($near -and [Math]::Abs((Middle $near)[1] - $y) -lt 40) { return $near }
  }
  Say "no row of $name"; Shot 'missing-row'; Dump 'missing-row'; $null
}
# Connected, No key, Not set up: what stands beside the name.
function Badge-Of($name) {
  foreach ($text in @(Els | Where-Object { $_.Current.Name -eq $name -and (Kind $_) -eq 'Text' })) {
    Visible $text; $y = (Middle $text)[1]
    $near = Els | Where-Object { $_.Current.Name -match '^(Connected|No key|Not set up|On this computer)$' } | Sort-Object { [Math]::Abs((Middle $_)[1] - $y) } | Select-Object -First 1
    if ($near -and [Math]::Abs((Middle $near)[1] - $y) -lt 25) { Say "$name is: $($near.Current.Name)"; return $near.Current.Name }
  }
  Say "no badge of $name"; ''
}
function Dialog($name, $sec = 1) { [bool](WaitFor "^$([regex]::Escape($name)) key$" $sec) }
function Open-Key($name) { $b = Row-Button $name; if ($b) { ClickEl $b }; $open = Dialog $name 10; Start-Sleep 1; Say "the dialog of ${name}: $open" }
function Fill($label, $value) { Click "^$label" 'Edit' 10; Keys '^a'; Keys '{DEL}'; if ($value) { Keys $value }; Start-Sleep -Milliseconds 500 }
function Can-Press($name) { $b = WaitFor "^$name$" 5 'Button'; $can = [bool]($b -and $b.Current.IsEnabled); Say "button ${name}: there $([bool]$b), can be pressed $can"; $can }
# The question of Windows before a custom endpoint is used. Answers its text, or '' when none came.
function Allow-It($shot, $sec = 15) {
  $named = New-Object Windows.Automation.PropertyCondition $AE::NameProperty, 'Allow'; $t = Get-Date
  while (((Get-Date) - $t).TotalSeconds -lt $sec) {
    foreach ($id in (Get-Process backstage -EA SilentlyContinue).Id) {
      foreach ($w in $AE::RootElement.FindAll([Windows.Automation.TreeScope]::Children, (New-Object Windows.Automation.PropertyCondition $AE::ProcessIdProperty, $id))) {
        $b = $w.FindFirst($DESC, $named); if (-not $b) { continue }
        Shot $shot; $box = [Windows.Automation.TreeWalker]::ControlViewWalker.GetParent($b)
        $words = ($box.FindAll($DESC, [Windows.Automation.Condition]::TrueCondition) | ForEach-Object { $_.Current.Name } | Where-Object { $_ }) -join ' / '
        try { $b.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke() } catch { $b.SetFocus(); Keys '{ENTER}' }
        Say "allowed: $words"; Start-Sleep 1; return "$words "
      }
    }
    Start-Sleep -Milliseconds 400
  }
  Say 'no question from Windows'; ''
}
# Fills in the dialog of a provider and saves it. Answers the question of Windows, if there was one.
function Save-Provider($name, $label, $value, $key) {
  Open-Key $name; if ($label) { Fill $label $value }; if ($key) { Fill 'API key' $key }
  Shot "save-$($name -replace '\W', '')"; Click '^Save$' 'Button'; $asked = if ($name -eq 'Custom endpoint') { Allow-It 'allow' } else { '' }
  $closed = Until { -not (Dialog $name) } 20; Start-Sleep 2; Say "$name saved, its dialog closed: $closed"; $asked
}

# ---------- Which provider and model a feature uses ----------
function Picker($label) { $e = WaitFor "^$label$" 15 '(ComboBox|Button)'; Visible $e; $e }
function Pick($label, $name) {
  $e = Picker $label; if (-not $e) { Say "no list: $label"; Shot 'missing-list'; Dump 'missing-list'; return }
  ClickEl $e; $o = WaitFor "^$([regex]::Escape($name))$" 8 'ListItem'; if ($o) { ClickEl $o; Say "$label set to $name" } else { Say "$label does not offer $name"; Shot 'missing-choice'; Dump 'missing-choice'; Keys '{ESC}' }; Start-Sleep 2
}
# What a list shows as picked: read from the picture, as a person sees it.
function Shown($label) {
  $e = Picker $label; if (-not $e) { return '' }; Front; Start-Sleep -Milliseconds 500; Shot 'part'; $r = $e.Current.BoundingRectangle
  $text = "$(python $net text "$Out\part.png" $r.Left $r.Top $r.Right $r.Bottom)"; Remove-Item "$Out\part.png" -EA SilentlyContinue; Say "$label shows: $text"; $text
}
function Route($what) { $r = (Setting 'ai_settings').routing.$what; $r }
# The text box for a model name in the row of a list, or nothing.
function Model-Box($label) {
  $e = Picker $label; if (-not $e) { return $null }; $y = (Middle $e)[1]
  Els | Where-Object { $_.Current.Name -eq 'Model or deployment name' -and (Kind $_) -eq 'Edit' -and [Math]::Abs((Middle $_)[1] - $y) -lt 60 } | Sort-Object { [Math]::Abs((Middle $_)[1] - $y) } | Select-Object -First 1
}
function Value-Of($e) { if ($e) { "$($e.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).Current.Value)" } else { '' } }
function Model-List($label) { $y = (Middle (Picker $label))[1]; [bool](Els | Where-Object { $_.Current.Name -eq 'Model' -and (Kind $_) -match 'ComboBox|Button' -and [Math]::Abs((Middle $_)[1] - $y) -lt 60 }) }
function Type-Model($label, $name) { $b = Model-Box $label; if (-not $b) { Say "no text box for the model of $label"; Shot 'missing-model'; Dump 'missing-model'; return }; ClickEl $b; Keys '^a'; Keys $name; Keys '{ENTER}'; Start-Sleep 2 }
# Presses "Auto Rename with AI" on the card of a project.
function Auto-Rename($project) {
  LeaveSettings; $card = WaitFor "^$project$" 20 'Image'; if (-not $card) { Say "no card: $project"; Shot 'missing-card'; Dump 'missing-card'; return }
  Visible $card; $x, $y = Middle $card; [void][U]::SetCursorPos($x, $y); Start-Sleep 1
  $near = Els | Where-Object { $_.Current.Name -eq 'Auto Rename with AI' -and (Kind $_) -eq 'Button' } | Sort-Object { $m = Middle $_; [Math]::Pow($m[0] - $x, 2) + [Math]::Pow($m[1] - $y, 2) } | Select-Object -First 1
  if ($near) { ClickEl $near; Say "Auto Rename with AI on $project" } else { Say 'no button Auto Rename with AI'; Shot 'missing-rename'; Dump 'missing-rename' }
}

# #329 and #318 for one provider: picked without a model, then with a typed model name, each time with a restart.
function No-Model($name, $rx, $id, [switch]$Images, [switch]$Search) {
  $rows = @(, @('text', 'Text provider', 'Text')); if ($Images) { $rows += , @('images', 'Image provider', 'Images') }; if ($Search) { $rows += , @('embeddings', 'Search provider', 'Search') }
  Launch; Tab 'AI'; foreach ($row in $rows) { Pick $row[1] $name }; Shot "329-$id-picked"
  $set = (Setting 'ai_settings').routing
  foreach ($row in $rows) { $r = $set.($row[0]); Check "#329 before: $($row[2]) is set to $name with no model" ($r.providerId -eq $id -and -not $r.modelId) }
  CloseApp; Launch; Tab 'AI'; [void](Picker 'Text provider'); Shot "329-$id-restarted"; Dump "329-$id-restarted"
  foreach ($row in $rows) { $seen = Shown $row[1]; Check "#329 after a restart $($row[2]) still shows $name (on the screen: $seen)" ($seen -match $rx -and $seen -notmatch 'Gemini|Automatic') }
  Auto-Rename 'DC Alpha'; $said = Message 'Pick a model for' "329-$id-asks"
  Check "#329 the feature asks for a model of ${name}: $said" ($said -match "Pick a model for $name")
  # A fresh start: the message of before would lie over the settings.
  CloseApp; Launch; Tab 'AI'; Type-Model 'Text provider' "dc-one-$id"; $r = Route 'text'
  Check "#318 before: the model name dc-one-$id is saved for $name" ($r.providerId -eq $id -and $r.modelId -eq "dc-one-$id")
  CloseApp; Launch; Tab 'AI'; $box = Model-Box 'Text provider'; $holds = Value-Of $box; $list = Model-List 'Text provider'; Shot "318-$id-restarted"; Dump "318-$id-restarted"
  Check "#318 after a restart the model of $name is still a text box, with '$holds' in it, and not a list" ($box -and $holds -eq "dc-one-$id" -and -not $list)
  Type-Model 'Text provider' "dc-two-$id"; $r = Route 'text'; $holds = Value-Of (Model-Box 'Text provider'); Shot "318-$id-changed"
  Check "#318 the saved model name of $name can be changed: on the screen '$holds', in settings.json '$($r.modelId)'" ($r.providerId -eq $id -and $r.modelId -eq "dc-two-$id" -and $holds -eq "dc-two-$id")
  CloseApp
}
