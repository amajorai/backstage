# Why a WebDriver session on the Backstage debug build did not start.
#
# "session not created: DevToolsActivePort file doesn't exist" only says that
# msedgedriver never saw the webview's debugging port. This asks msedgedriver
# for a session the way tauri-driver does (browserName webview2, the app as
# the binary), with a verbose driver log, and prints how the app and its
# WebView2 processes were started and where a DevToolsActivePort file exists.
# Run from apps/desktop after the debug build. Never fails the job by itself.
param(
  [string]$App = "src-tauri\target\debug\backstage.exe",
  [int]$Port = 9515
)
$ErrorActionPreference = "Continue"
$driver = Join-Path $env:USERPROFILE ".cargo\bin\msedgedriver.exe"
$log = Join-Path $env:RUNNER_TEMP "msedgedriver-verbose.log"
$binary = (Resolve-Path $App).Path

"msedgedriver: $(& $driver --version)"
$webview = Get-ItemProperty "HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" -ErrorAction SilentlyContinue
"WebView2 runtime: $($webview.pv)"

$server = Start-Process -FilePath $driver -ArgumentList "--port=$Port", "--verbose", "--log-path=$log" -PassThru
Start-Sleep -Seconds 3

$body = @{
  capabilities = @{
    alwaysMatch = @{
      browserName = "webview2"
      "ms:edgeOptions" = @{ binary = $binary; args = @(); webviewOptions = @{} }
    }
  }
} | ConvertTo-Json -Depth 6
$request = Start-Job -ArgumentList $body, $Port -ScriptBlock {
  param($b, $p)
  try {
    $answer = Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:$p/session" -Body $b -ContentType "application/json" -TimeoutSec 120
    "session created: $($answer.value.sessionId)"
  } catch {
    "session refused: $($_.Exception.Message) $($_.ErrorDetails.Message)"
  }
}

Start-Sleep -Seconds 20
"--- app and WebView2 processes 20 s after the session request (command lines cut at 700 characters)"
Get-CimInstance Win32_Process |
  Where-Object { $_.Name -in @("backstage.exe", "msedgewebview2.exe") -and ($_.CommandLine -notmatch "--type=") } |
  ForEach-Object {
    $line = "$($_.CommandLine)"
    if ($line.Length -gt 700) { $line = $line.Substring(0, 700) }
    "pid $($_.ProcessId) parent $($_.ParentProcessId) $($_.Name): $line"
  }

"--- DevToolsActivePort files under LOCALAPPDATA, TEMP and RUNNER_TEMP"
Get-ChildItem -Path $env:LOCALAPPDATA, $env:TEMP, $env:RUNNER_TEMP -Recurse -Filter DevToolsActivePort -ErrorAction SilentlyContinue |
  ForEach-Object { "$($_.FullName) ($($_.LastWriteTime))" }

"--- session answer"
Receive-Job $request -Wait

"--- msedgedriver verbose log (last 120 lines)"
Get-Content $log -Tail 120 -ErrorAction SilentlyContinue

Get-Process backstage, msedgewebview2 -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
exit 0
