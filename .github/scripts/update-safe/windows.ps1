# An update on a Windows test machine, offered by feed.sh. Part is one of:
#   tray   the download ends while the window is hidden: "Update ready" shows
#          when the window is back (#239)
#   close  the window is closed at different moments after Restart: the update
#          is installed each time, the app is whole and starts (#240). The app is
#          set to quit with its window, and Windows checks files for viruses.
param([Parameter(Mandatory)][string]$Setup, [Parameter(Mandatory)][string]$Out, [Parameter(Mandatory)][ValidateSet('tray', 'close')][string]$Part)
$ErrorActionPreference = 'Continue'
. "$PSScriptRoot\..\windows-app-ui.ps1"
$feed = $env:FEED; $to = $env:FEED_TAG.TrimStart('v'); $dir = Split-Path $app; $setupTo = "$feed\files\$env:FEED_FILE"
Add-Type 'using System; using System.Runtime.InteropServices; public static class V { [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h); }'
function Version { (Get-Item $app -EA SilentlyContinue).VersionInfo.ProductVersion }
function Asked($rx) { [bool](Select-String -Path "$feed\asked.txt" -Pattern $rx -Quiet -EA SilentlyContinue) }
function Wait-Until([scriptblock]$ok, $sec) { $t = Get-Date; while (((Get-Date) - $t).TotalSeconds -lt $sec) { if (& $ok) { return $true }; Start-Sleep -Milliseconds 200 }; $false }
function Seed($keepInTray) {
  Remove-Item $data, $cache -Recurse -Force -EA SilentlyContinue; New-Item -ItemType Directory -Force "$data\private" | Out-Null
  Set-Content "$data\settings.json" '{"onboarding_completed": true}'
  Set-Content "$data\private\settings.json" (@{ trayNoticeShown = $true; capture = @{ keepInTray = $keepInTray } } | ConvertTo-Json)
}
function Installing { [bool](Get-Process | Where-Object { $_.ProcessName -match 'setup|updater' }) }
function Files { $all = @{}; Get-ChildItem $dir -Recurse -File | ForEach-Object { $all[$_.FullName.Substring($dir.Length)] = (Get-FileHash $_.FullName).Hash }; $all }
# The files of the update that are missing or different on the disk.
function Wrong($want) { $have = Files; @($want.Keys | Where-Object { $have[$_] -ne $want[$_] }) }
$ready = '^(Sileo Notification .*)?Update ready( Backstage .*)?$'
# Opens the message with the pointer and answers its button.
function Restart-Button {
  $e = Find $ready; if (-not $e) { return }
  $x, $y = Middle $e; Front; Glide $x $y
  WaitFor '^Restart$' 8 'Button|Hyperlink'
}

Start-Process python -ArgumentList "$PSScriptRoot\feed.py", $feed -WindowStyle Hidden -RedirectStandardError "$Out\feed-errors.txt"
Check 'the feed answers as github.com' (Wait-Until { try { (Invoke-WebRequest 'https://github.com/ready' -TimeoutSec 5).Content.Length -gt 0 } catch { $false } } 30)
CloseApp

if ($Part -eq 'tray') {
  Install $Setup; $from = Version; Seed $true
  Launch; Shot '1-started'
  Check 'the app asked for the update' (Wait-Until { Asked 'installer asked' } 90)
  $p = Proc; $window = $p.MainWindowHandle; Check 'the window is on screen' ([V]::IsWindowVisible($window)); [void]$p.CloseMainWindow()
  Check 'the close hides the window' (Wait-Until { -not [V]::IsWindowVisible($window) } 15)
  Check 'the app still runs' ([bool](Get-Process backstage -EA SilentlyContinue)); Shot '2-hidden'
  Set-Content "$feed\go" ''
  Check 'the download ended while the window was hidden' (Wait-Until { Asked 'installer sent' } 60)
  Start-Sleep 45 # the message stays 20 s
  Check 'the window is still hidden' (-not [V]::IsWindowVisible($window))
  Start-Process $app
  $e = WaitFor $ready 18; Shot '3-back'; Dump '3-back'
  Check 'the window is back' ([V]::IsWindowVisible($window))
  Check '"Update ready" shows when the window is back (#239)' ([bool]$e)
  $button = Restart-Button
  if ($button) {
    Shot '4-open'; $button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
    Check 'its Restart installs the update and starts the app' (Wait-Until { (Version) -eq $to -and (Proc) -and -not (Installing) } 90); Start-Sleep 5; Shot '5-restarted'
  }
} else {
  try { Set-MpPreference -DisableRealtimeMonitoring $false -EA Stop } catch { Say "virus check not changed: $_" }
  Say "virus check on: $((Get-MpComputerStatus -EA SilentlyContinue).RealTimeProtectionEnabled)"
  Install $setupTo; $want = Files; Say "a clean $to has $($want.Count) files"
  Set-Content "$feed\go" ''; $lost = 0
  foreach ($ms in 0, 50, 150, 400, 900, 2000) {
    CloseApp; Install $Setup; $from = Version; Seed $false; Start-Process $app
    $found = WaitFor $ready 120; $button = if ($found) { Restart-Button }
    if (-not $button) { Check "$ms ms: the app offers Restart" $false; continue }
    Shot "$ms-1-ready"; $p = Proc; $press = $button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern)
    $press.Invoke(); $t = Get-Date; Start-Sleep -Milliseconds $ms
    $alive = -not $p.HasExited; $closed = $alive -and $p.CloseMainWindow(); $sent = [int]((Get-Date) - $t).TotalMilliseconds
    $ended = $p.WaitForExit(60000); $after = [int]((Get-Date) - $t).TotalMilliseconds
    Say "$ms ms: closed=$closed at $sent ms, the app ended=$ended at $after ms, installer running: $(Installing)"
    $done = Wait-Until { (Version) -eq $to -and -not (Installing) } 40; Start-Sleep 5
    $wrong = Wrong $want; Say "$ms ms: on disk $(Version), $($wrong.Count) files differ from a clean $to $($wrong -join ' '), the app opened by itself: $([bool](Proc))"
    if ($closed) {
      if (-not $done) { $lost++ }
      Check "$ms ms: the update is installed although the window was closed (#240)" $done
    } else { Say "$ms ms: too late, the app had ended for the install already" }
    if ($done) { Check "$ms ms: every file is the one of a clean $to" ($wrong.Count -eq 0) }
    if (-not (Proc)) { Launch } else { Start-Sleep 5 }
    Check "$ms ms: the app starts" ([bool](WaitFor '.' 30 'Document')); Shot "$ms-2-after"
  }
  Say "updates lost: $lost"
}
CloseApp; Copy-Item "$feed\asked.txt" "$Out\feed.txt"; Get-Content "$Out\feed.txt" | ForEach-Object { Say "feed: $_" }; SaveLogs
Say "Windows, ${Part}: Backstage $from, failures: $script:fails"
if ($script:fails) { exit 1 } else { exit 0 }
