# YouTube: "Sign in with Google", then Cancel before the sign-in page is ready,
# opens no browser (#237). Every browser of this machine is replaced by a
# program that only writes down what it was started with, so nothing reaches
# Google. The client id and secret are made up and no account is used.
Add-Type @"
using System; using System.Runtime.InteropServices; using System.Threading; using Microsoft.Win32.SafeHandles;
// Holds a file: the next program that opens it waits until Release.
public class Held {
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern SafeFileHandle CreateFileW(string path, uint access, uint share, IntPtr security, uint how, uint flags, IntPtr template);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool DeviceIoControl(SafeFileHandle file, uint code, IntPtr give, uint giveSize, IntPtr take, uint takeSize, IntPtr returned, IntPtr overlapped);
  SafeFileHandle file; ManualResetEvent asked = new ManualResetEvent(false); IntPtr memory; public int Error;
  public Held(string path) {
    file = CreateFileW(path, 0x80000000, 7, IntPtr.Zero, 3, 0x40000000, IntPtr.Zero); memory = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(NativeOverlapped)));
    NativeOverlapped o = new NativeOverlapped(); o.EventHandle = asked.SafeWaitHandle.DangerousGetHandle(); Marshal.StructureToPtr(o, memory, false);
    Error = DeviceIoControl(file, 0x00090008, IntPtr.Zero, 0, IntPtr.Zero, 0, IntPtr.Zero, memory) ? 0 : Marshal.GetLastWin32Error(); }
  public bool Works { get { return Error == 997; } }
  public bool Asked(int ms) { return asked.WaitOne(ms); }
  public void Release() { file.Dispose(); }
}
"@
$list = 'C:\data-care\browser.txt'; $recorder = 'C:\data-care\recorder.exe'
Set-Content 'C:\data-care\recorder.cs' 'using System; using System.IO; static class P { static void Main() { for (int i = 0; i < 50; i++) { try { File.AppendAllText(@"C:\data-care\browser.txt", DateTime.Now.ToString("HH:mm:ss.fff") + " " + Environment.CommandLine + "\r\n"); return; } catch (IOException) { System.Threading.Thread.Sleep(20); } } } }'
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe "/out:$recorder" C:\data-care\recorder.cs | Out-Host
$options = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Image File Execution Options'; $browsers = 'msedge.exe', 'chrome.exe', 'firefox.exe', 'iexplore.exe', 'OpenWith.exe'
$signIn = '^Sign in with Google$'; $waiting = '^Finish signing in in your browser$'
function OpenSettings($tab) { Click '^Settings$' 'Button'; Start-Sleep 2; Click "^$tab$" 'TabItem'; Start-Sleep 2 }
# Started browsers that were given the sign-in page.
function Opened { @(Get-Content $list -EA SilentlyContinue | Where-Object { $_ -match 'accounts\.google\.com' }) }
# Every other start too. Only the housekeeping that Firefox runs by the clock does not count.
function Started { @(Get-Content $list -EA SilentlyContinue | Where-Object { $_ -notmatch '--backgroundtask ' }).Count }
# The ports where the app waits for the answer of a browser.
function Ports { $ids = (Get-Process backstage -EA SilentlyContinue).Id; @(Get-NetTCPConnection -State Listen -EA SilentlyContinue | Where-Object { $_.OwningProcess -in $ids } | ForEach-Object LocalPort | Sort-Object -Unique) }
function Ready { [bool](WaitFor $signIn 15 'Button') }
# A click on the middle of $e without the waits of Click.
function Tap($e) { $x, $y = Middle $e; [void][U]::SetCursorPos($x, $y); Start-Sleep -Milliseconds 60; [U]::mouse_event(2, 0, 0, 0, 0); [U]::mouse_event(4, 0, 0, 0, 0) }
function CancelNow { $e = $null; foreach ($i in 1..40) { $e = Find '^Cancel$' 'Button'; if ($e) { break }; Start-Sleep -Milliseconds 100 }; if ($e) { Tap $e }; [bool]$e }

try {
  Get-Process msedge, chrome, firefox -EA SilentlyContinue | Stop-Process -Force -EA SilentlyContinue
  foreach ($b in $browsers) { New-Item "$options\$b" -Force | Out-Null; Set-ItemProperty "$options\$b" Debugger $recorder }
  Launch; OpenSettings 'Discovery'
  Click '^OAuth client ID$' 'Edit'; Keys 'throwaway-client.apps.googleusercontent.com'; Click '^OAuth client secret$' 'Edit'; Keys 'throwaway-not-a-secret'; Keys '{ENTER}'; Start-Sleep 3
  $secret = "$data\secure_storage\yt_oauth_client_secret.enc"; Shot '1-client'; Dump '1-client'
  Check 'YouTube: the made-up client is saved' ((Test-Path $secret) -and (Ready))
  $quiet = Ports; Say "ports open before: $quiet"

  # ---------- 1. The recorder works ----------
  Click $signIn 'Button'; foreach ($i in 1..20) { if (Opened) { break }; Start-Sleep -Milliseconds 500 }; Start-Sleep 2; Shot '1-plain'; Dump '1-plain'
  Say "browser: $(Opened)"; Check 'YouTube: a plain sign-in opens one browser with the Google page' ((Opened).Count -eq 1)
  Check 'YouTube: the app waits for the answer' ((Find $waiting) -and (Ports).Count -eq $quiet.Count + 1)
  [void](CancelNow); $back = Ready; Start-Sleep 2; Check 'YouTube: Cancel ends the wait' ($back -and (Ports).Count -eq $quiet.Count)

  # ---------- 2. Cancel before the page is ready ----------
  # The start is held at the file of the secret, so Cancel is always the earlier one.
  foreach ($round in 1..3) {
    $n = Started; $held = New-Object Held $secret; $armed = $held.Works -and -not $held.Asked(300)
    Tap (Find $signIn 'Button'); $asked = $held.Asked(5000); $pressed = CancelNow; $back = [bool](WaitFor $signIn 5 'Button'); $early = Started
    Say "round ${round}: held=$armed, the start waits=$asked, Cancel pressed=$pressed, button back=$back"
    $held.Release(); Start-Sleep 6; Shot "2-cancel-$round"; Dump "2-cancel-$round"
    Check "YouTube, early Cancel ${round}: it was pressed while the sign-in was starting" ($armed -and $asked -and $pressed -and $early -eq $n)
    Check "YouTube, early Cancel ${round}: no browser opens" ((Started) -eq $n)
    Check "YouTube, early Cancel ${round}: the sign-in is over, on the screen and at its port" ((Ready) -and -not (Find $waiting) -and (Ports).Count -eq $quiet.Count)
    # The old fault leaves a page that waits: end it, so that the next round starts clean.
    if (Find $waiting) { [void](CancelNow); Start-Sleep 2 }
  }

  # ---------- 3. As fast as a hand can ----------
  # Both buttons end at the same right edge, so two clicks there are "Sign in" and "Cancel".
  # Whether the page was ready in between is up to the machine: this only counts.
  foreach ($gap in 0, 10, 20, 40, 60, 80, 120, 200) {
    $e = Find $signIn 'Button'; if (-not $e) { Say "gap ${gap}: no button"; Shot "3-gap-$gap"; continue }; $n = Started; $r = $e.Current.BoundingRectangle
    [void][U]::SetCursorPos([int]($r.X + $r.Width - 18), [int]($r.Y + $r.Height / 2)); Start-Sleep -Milliseconds 200
    [U]::mouse_event(2, 0, 0, 0, 0); [U]::mouse_event(4, 0, 0, 0, 0); if ($gap) { Start-Sleep -Milliseconds $gap }; [U]::mouse_event(2, 0, 0, 0, 0); [U]::mouse_event(4, 0, 0, 0, 0)
    Start-Sleep 4; $open = [bool](Find $waiting); Say "two clicks $gap ms apart: cancelled=$(-not $open), browsers opened=$((Started) - $n), ports=$((Ports).Count - $quiet.Count)"
    if (-not $open) { Check "YouTube, two clicks $gap ms apart: no port stays open" ((Ports).Count -eq $quiet.Count) } else { [void](CancelNow); Start-Sleep 2 }
  }

  # ---------- 4. Signing in still works after it ----------
  $n = (Opened).Count; Click $signIn 'Button'; Start-Sleep 6; Shot '4-again'; Dump '4-again'
  Check 'YouTube: a new sign-in after a Cancel opens one browser' ((Opened).Count -eq $n + 1 -and (Find $waiting))
  $port = if ("$(Opened | Select-Object -Last 1)" -match '127\.0\.0\.1(?::|%3A)(\d+)') { [int]$Matches[1] }; Say "the page answers to port $port, open: $(Ports)"
  Check 'YouTube: the app waits at the port that the page names' ($port -and $port -in (Ports))
  [void](CancelNow); CloseApp
} finally {
  foreach ($b in $browsers) { Remove-Item "$options\$b" -Recurse -Force -EA SilentlyContinue }
  Copy-Item $list "$Out\browser.txt" -EA SilentlyContinue
}
