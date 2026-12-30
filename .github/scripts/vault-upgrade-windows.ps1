# Credential vault upgrade test on Windows (called by vault-upgrade-test.yml).
#
# 1. Install the old release, save two API keys through its own onboarding
#    screens (UI Automation finds the controls, the mouse and keyboard act).
# 2. Install the new build over it, open it, and check that both keys read
#    back in its Settings, that the vault key is in Credential Manager and no
#    longer in the .mk file of older releases, and that the encrypted key files
#    were not rewritten.
# 3. Close and reopen the new build and check again.
# Screenshots, control listings and file listings go to $Out. Exit code 1
# when a check fails.
param(
  [Parameter(Mandatory)][string]$OldSetup,
  [Parameter(Mandatory)][string]$NewSetup,
  [Parameter(Mandatory)][string]$Out
)
$ErrorActionPreference = 'Continue'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing, UIAutomationClient, UIAutomationTypes
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class U { [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
[DllImport("user32.dll")] public static extern void mouse_event(int f, int x, int y, int d, int e);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); }
'@
New-Item -ItemType Directory -Force $Out | Out-Null; $Out = (Resolve-Path $Out).Path
$AE = [Windows.Automation.AutomationElement]; $DESC = [Windows.Automation.TreeScope]::Descendants
$app = "$env:LOCALAPPDATA\Backstage\backstage.exe"
$data = "$env:APPDATA\com.backstage.desktop"
$vault = "$data\secure_storage"
# Test values only, never real keys.
$geminiKey = 'AIzaSyTEST-backstage-vault-upgrade-gemini-0001'
$youtubeKey = 'AIzaSyTEST-backstage-vault-upgrade-youtube-0002'
# The new build keeps the vault key under encryption-key-<sha256 of the vault folder path>.Backstage.
$hash = -join ([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($vault)) | ForEach-Object { $_.ToString('x2') })
$target = "encryption-key-$hash.Backstage"
$script:fails = 0

function Say($s) { "[$(Get-Date -Format HH:mm:ss)] $s" }
function Check($n, $ok) { if ($ok) { Say "PASS $n" } else { $script:fails++; Say "FAIL $n" } }
function Proc { Get-Process backstage -EA SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1 }
function Win { $p = Proc; if ($p) { $AE::FromHandle($p.MainWindowHandle) } }
function Els { $w = Win; if ($w) { foreach ($e in $w.FindAll($DESC, [Windows.Automation.Condition]::TrueCondition)) { try { if ($e.Current.Name -or $e.Current.ControlType.ProgrammaticName -match 'Edit') { $e } } catch {} } } }
function Find($rx, $type = '') { Els | Where-Object { $_.Current.Name -match $rx -and (-not $type -or $_.Current.ControlType.ProgrammaticName -match $type) } | Select-Object -First 1 }
function WaitFor($rx, $sec = 20, $type = '') { $t = Get-Date; while (((Get-Date) - $t).TotalSeconds -lt $sec) { $e = Find $rx $type; if ($e) { return $e }; Start-Sleep -Milliseconds 500 }; $null }
function Front { $p = Proc; if ($p) { [void][U]::ShowWindow($p.MainWindowHandle, 3); [void][U]::SetForegroundWindow($p.MainWindowHandle) } }
function ClickEl($e) {
  Front; Start-Sleep -Milliseconds 200
  try { $s = $e.GetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern); $s.ScrollIntoView(); Start-Sleep -Milliseconds 300 } catch {}
  $r = $e.Current.BoundingRectangle; $screen = [Windows.Forms.SystemInformation]::VirtualScreen
  if (-not $r.IsEmpty -and $r.Width -gt 0 -and $screen.Contains([int]($r.X + $r.Width / 2), [int]($r.Y + $r.Height / 2))) {
    [void][U]::SetCursorPos([int]($r.X + $r.Width / 2), [int]($r.Y + $r.Height / 2)); Start-Sleep -Milliseconds 150
    [U]::mouse_event(2, 0, 0, 0, 0); [U]::mouse_event(4, 0, 0, 0, 0)
  } else {
    try { $e.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke() } catch { try { $e.GetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern).Select() } catch { Say "could not click $($e.Current.Name)" } }
  }
  Start-Sleep -Milliseconds 900
}
function Click($rx, $type = '') { $e = WaitFor $rx 12 $type; if ($e) { ClickEl $e; Say "click $rx" } else { Say "no element to click: $rx" } }
function Shot($n) { $s = [Windows.Forms.SystemInformation]::VirtualScreen; $b = New-Object Drawing.Bitmap $s.Width, $s.Height; $g = [Drawing.Graphics]::FromImage($b); $g.CopyFromScreen($s.Left, $s.Top, 0, 0, $b.Size); $b.Save("$Out\$n.png"); $g.Dispose(); $b.Dispose() }
function Dump($n) { Els | ForEach-Object { "$($_.Current.ControlType.ProgrammaticName -replace 'ControlType.','') $($_.Current.Name)" } | Set-Content "$Out\$n.txt" }
function CloseApp { Get-Process backstage -EA SilentlyContinue | ForEach-Object { [void]$_.CloseMainWindow() }; Start-Sleep 5; Get-Process backstage -EA SilentlyContinue | Stop-Process -Force; Start-Sleep 2 }
function Launch { Start-Process $app; [void](WaitFor '.' 60 'Document'); Start-Sleep 8; Front }
function Install($f) { $p = Start-Process $f -ArgumentList '/S' -Wait -PassThru; Start-Sleep 5; Say "installed $(Split-Path $f -Leaf) exit=$($p.ExitCode) version=$((Get-Item $app -EA SilentlyContinue).VersionInfo.ProductVersion)" }
function Sums { Get-ChildItem $vault -Filter *_api_key.enc -EA SilentlyContinue | Sort-Object Name | ForEach-Object { "$($_.Name) $((Get-FileHash $_.FullName).Hash)" } }
function Listing($n) { & { Get-ChildItem $vault -Force -EA SilentlyContinue | ForEach-Object { "$($_.Name) $($_.Length) bytes" }; ''; Sums; ''; cmdkey /list } | Set-Content "$Out\$n.vault.txt" }
function Creds { @(cmdkey /list | Select-String 'encryption-key-[0-9a-f]+\.Backstage' -AllMatches | ForEach-Object { $_.Matches.Value } | Sort-Object -Unique) }
function NextUntil($rx) { foreach ($i in 1..16) { if (Find $rx) { return $true }; Click '^Next' 'Button' | Out-Host; Start-Sleep -Milliseconds 800 }; [bool](Find $rx) }
function Key($label, $value, $saved, $shot) {
  Check "old release onboarding reaches: $label" (NextUntil "^$label$")
  foreach ($try in 1, 2) {
    if (Find $saved) { break }
    $e = Find "^$label$" 'Edit'; if (-not $e) { $e = Find "^$label$" }
    if ($e) { ClickEl $e; try { $e.SetFocus() } catch {} }
    [Windows.Forms.SendKeys]::SendWait($value); Start-Sleep 1; [Windows.Forms.SendKeys]::SendWait('{ENTER}'); Start-Sleep 3; Say "typed $label, try $try"
  }
  Shot $shot; Dump $shot; Check "old release shows: $saved" ([bool](WaitFor $saved 6))
}

Say "screen $([Windows.Forms.SystemInformation]::VirtualScreen.Size), session $((Get-Process -Id $PID).SessionId), vault target $target"
# ---------- 1. Old release ----------
CloseApp
foreach ($d in $data, "$env:LOCALAPPDATA\com.backstage.desktop") { Remove-Item $d -Recurse -Force -EA SilentlyContinue }
foreach ($c in Creds) { [void](cmdkey "/delete:$c"); Say "removed an earlier vault key $c" }
Install (Resolve-Path $OldSetup).Path
Launch; Shot '01-old-first-launch'; Dump '01-old-first-launch'
# 1.5.3 says "Gemini API key"; from 2.0.0 the page asks for a provider: "Google Gemini API key", then "Google Gemini" and "key saved" as two texts.
Key '(Google )?Gemini API key' $geminiKey 'Gemini API key saved|^\s*key saved$' '02-old-gemini'
Key 'YouTube API key' $youtubeKey 'YouTube API key saved' '03-old-youtube'
Check 'old release onboarding ends' (NextUntil 'Get Started'); Click 'Get Started'; Start-Sleep 4; Shot '04-old-main'; CloseApp
Listing '04-old'
$before = @(Sums)
Check 'old release saved the Gemini key' (Test-Path "$vault\gemini_api_key.enc")
Check 'old release saved the YouTube key' (Test-Path "$vault\youtube_api_key.enc")
Check 'old release keeps its vault key in .mk or in Credential Manager' ((Test-Path "$vault\.mk") -or ((Creds) -contains $target))

# ---------- 2. New build over it, opened twice ----------
Install (Resolve-Path $NewSetup).Path
$version = (Get-Item $app).VersionInfo.ProductVersion
foreach ($round in 1, 2) {
  Launch; Shot "1$round-new-launch"; Dump "1$round-new-launch"
  Check "round ${round}: window of $version is open" ([bool](Win))
  if (Find 'Skip setup') { Say "round ${round}: the new build opened on its onboarding"; Click 'Skip setup'; Start-Sleep 3 }
  Click '^Settings$' 'Button'; Start-Sleep 2
  Click '^AI$' 'TabItem'; Start-Sleep 2
  $gemini = [bool](WaitFor '^Remove .*(Gemini|Google).* key$' 15)
  Shot "1$round-new-settings-ai"; Dump "1$round-new-settings-ai"
  Click '^Discovery$' 'TabItem'; Start-Sleep 2
  $youtube = [bool](WaitFor '^Remove' 15)
  Shot "1$round-new-settings-discovery"; Dump "1$round-new-settings-discovery"
  CloseApp
  Listing "1$round-new"
  Check "round ${round}: Gemini key reads back (Settings AI shows its Remove button)" $gemini
  Check "round ${round}: YouTube key reads back (Settings Discovery shows Remove, not the key field)" $youtube
  Check "round ${round}: no .mk file, the vault key is not on disk" (-not (Test-Path "$vault\.mk"))
  Check "round ${round}: vault key in Credential Manager ($target)" ((Creds) -contains $target)
  Check "round ${round}: encrypted key files unchanged (sha256)" (((Sums) -join ';') -eq ($before -join ';'))
}
foreach ($d in @(@('local', "$env:LOCALAPPDATA\com.backstage.desktop\logs"), @('roaming', "$data\logs"))) { if (Test-Path $d[1]) { Copy-Item $d[1] "$Out\app-logs-$($d[0])" -Recurse -Force -EA SilentlyContinue } }
Say "vault keys in Credential Manager: $((Creds) -join ', ')"
Say "failures: $script:fails"
if ($script:fails) { exit 1 } else { exit 0 }
