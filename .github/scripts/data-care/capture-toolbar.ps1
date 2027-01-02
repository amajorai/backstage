# Shared by the toolbar parts (hstop, hbar, hready): real shortcut keys, what is
# on the capture toolbar and the area picker, and a screen capture that is slow
# to start or to stop. Not a part of its own: its name has a dash.
Add-Type @"
using System; using System.Collections.Generic; using System.Diagnostics; using System.Runtime.InteropServices; using System.Threading;
public static class Board {
  [DllImport("user32.dll")] static extern void keybd_event(byte k, byte s, int f, IntPtr e); [DllImport("user32.dll")] static extern uint MapVirtualKey(uint c, uint t);
  public static void Key(byte k, bool up) { keybd_event(k, (byte)MapVirtualKey(k, 0), up ? 2 : 0, IntPtr.Zero); }
}
// A computer on which ffmpeg needs long: every ffmpeg that starts after Start() stands still until Free().
public static class Slow {
  [DllImport("ntdll.dll")] static extern int NtSuspendProcess(IntPtr p); [DllImport("ntdll.dll")] static extern int NtResumeProcess(IntPtr p);
  static volatile bool on; static Thread worker; static List<Process> held = new List<Process>();
  static void Hold(Process p) { try { if (NtSuspendProcess(p.Handle) == 0) lock (held) held.Add(p); } catch { } }
  public static void Start() {
    var seen = new HashSet<int>(); foreach (var p in Process.GetProcessesByName("ffmpeg")) seen.Add(p.Id); on = true;
    worker = new Thread(() => { while (on) { foreach (var p in Process.GetProcessesByName("ffmpeg")) if (seen.Add(p.Id)) Hold(p); Thread.Sleep(5); } }); worker.Start();
  }
  public static int Now() { foreach (var p in Process.GetProcessesByName("ffmpeg")) Hold(p); return Count(); }
  public static int Count() { lock (held) return held.Count; }
  public static void Free() { on = false; if (worker != null) { worker.Join(); worker = null; } lock (held) { foreach (var p in held) try { NtResumeProcess(p.Handle); } catch { } held.Clear(); } }
}
"@
function Down($codes) { foreach ($k in $codes) { [Board]::Key([byte]$k, $false); Start-Sleep -Milliseconds 30 }; [array]::Reverse($codes); foreach ($k in $codes) { [Board]::Key([byte]$k, $true); Start-Sleep -Milliseconds 20 } }
# Alt+Shift+<key>, the system-wide shortcuts, and Ctrl+Shift+<key>, those of the window.
function Combo([char]$key) { Down @(0x12, 0x10, [int]$key); Say "keys Alt+Shift+$key" }
function InApp([char]$key) { Down @(0x11, 0x10, [int]$key); Say "keys Ctrl+Shift+$key" }

# A control in any window of the app that is on the screen.
function Look($rx, $type = '') {
  foreach ($id in (Get-Process backstage -EA SilentlyContinue).Id) {
    foreach ($w in $AE::RootElement.FindAll([Windows.Automation.TreeScope]::Children, (New-Object Windows.Automation.PropertyCondition $AE::ProcessIdProperty, $id))) {
      foreach ($e in $w.FindAll($DESC, [Windows.Automation.Condition]::TrueCondition)) { try { if ($e.Current.Name -match $rx -and (-not $type -or $e.Current.ControlType.ProgrammaticName -match $type) -and $e.Current.BoundingRectangle.Width -gt 0) { return $e } } catch {} }
    }
  }
}
function Seek($rx, $type = '', $sec = 15) { $t = Get-Date; do { $e = Look $rx $type; if ($e) { return $e }; Start-Sleep -Milliseconds 150 } while (((Get-Date) - $t).TotalSeconds -lt $sec) }
# The seconds until nothing with that name is on the screen any more, or -1.
function Gone($rx, $sec = 10, $type = '') { $t = Get-Date; do { if (-not (Look $rx $type)) { return ((Get-Date) - $t).TotalSeconds }; Start-Sleep -Milliseconds 150 } while (((Get-Date) - $t).TotalSeconds -lt $sec); -1 }
function TapAt($x, $y) { Glide $x $y; Start-Sleep -Milliseconds 150; [U]::mouse_event(2, 0, 0, 0, 0); Start-Sleep -Milliseconds 80; [U]::mouse_event(4, 0, 0, 0, 0); Start-Sleep -Milliseconds 300 }
function TapOn($rx, $type = '', $sec = 15) { $e = Seek $rx $type $sec; if (-not $e) { Say "nothing to click: $rx"; Shot "missing-$($rx -replace '\W', '')"; return $false }; $x, $y = Middle $e; Say "click $($e.Current.Name) at $x, $y"; TapAt $x $y; $true }
# Every name on the screen of the app, its small windows included.
function DumpAll($n) { $all = foreach ($id in (Get-Process backstage -EA SilentlyContinue).Id) { foreach ($w in $AE::RootElement.FindAll([Windows.Automation.TreeScope]::Children, (New-Object Windows.Automation.PropertyCondition $AE::ProcessIdProperty, $id))) { "== $($w.Current.Name)"; foreach ($e in $w.FindAll($DESC, [Windows.Automation.Condition]::TrueCondition)) { try { if ($e.Current.Name) { "$($e.Current.ControlType.ProgrammaticName -replace 'ControlType.', '') $($e.Current.Name)" } } catch {} } } }; $all | Set-Content "$Out\$n.txt" }
function See($n) { Shot $n; DumpAll $n }

$idle = '^Hide the toolbar'; $live = '^Stop recording and open it in the editor'; $counts = '^(Recording starts|Starting)$'; $picker = '^Shape '
function Toolbar { [bool](Look $idle) }
# The small window of the toolbar itself: the main window has some of its buttons too.
function Bar { $open = @(foreach ($id in (Get-Process backstage -EA SilentlyContinue).Id) { $AE::RootElement.FindAll([Windows.Automation.TreeScope]::Children, (New-Object Windows.Automation.PropertyCondition $AE::ProcessIdProperty, $id)) }) | Where-Object { $_.Current.Name -eq 'Backstage capture' -and $_.Current.BoundingRectangle.Width -gt 0 }; [bool]$open }
# The toolbar as a check wants it, whatever the check before it left behind.
function SetToolbar([bool]$want) { foreach ($try in 1..4) { if ((Toolbar) -eq $want -and (Bar) -eq $want) { return $true }; Combo 'T'; Start-Sleep 3 }; Say "the toolbar cannot be set to $want"; $false }
# The button that opens the New recording menu stands on Home only.
function GoHome { MainFront; if (-not (Look '^(Add|Create)$' 'Button')) { [void](TapOn '^Home\b' 'TabItem' 5); [void](Seek '^(Add|Create)$' 'Button' 8) } }
function Ffmpegs { @(Get-Process ffmpeg -EA SilentlyContinue).Count }
# The main window in front, whatever small windows are open.
function MainFront {
  $w = $AE::RootElement.FindAll([Windows.Automation.TreeScope]::Children, [Windows.Automation.Condition]::TrueCondition) | Where-Object { $_.Current.Name -eq 'Backstage' } | Select-Object -First 1
  if (-not $w) { Say 'the main window is not on the screen'; return }
  $h = [IntPtr]$w.Current.NativeWindowHandle; [void][U]::ShowWindow($h, 3); [void][U]::SetForegroundWindow($h); Start-Sleep -Milliseconds 500
}
# A take runs: its file of the screen grows. Answers the seconds it took, or -1.
function Files { @(Get-ChildItem "$data\recordings\*\display-*.ts" -EA SilentlyContinue | Where-Object Length -gt 0).FullName }
function Runs($was, $sec = 45) { $t = Get-Date; do { if (@(Files | Where-Object { $_ -notin $was })) { return ((Get-Date) - $t).TotalSeconds }; Start-Sleep -Milliseconds 200 } while (((Get-Date) - $t).TotalSeconds -lt $sec); -1 }
function Projects { @(Get-ChildItem "$data\recordings\*\project.json" -EA SilentlyContinue).Count }
# Stops the take that runs and waits until it is saved.
function Finish { $n = Projects; if (-not (Look $live)) { Say 'no take to stop'; return $false }; Combo 'R'; $t = Get-Date; while ((Projects) -le $n -and ((Get-Date) - $t).TotalSeconds -lt 60) { Start-Sleep -Milliseconds 300 }; Start-Sleep 4; (Projects) -gt $n }

# The toolbar is left out of pictures unless Settings says otherwise.
$private = "$data\private\settings.json"
function Visible { python -c "import json,sys; p=sys.argv[1]; s=json.load(open(p,encoding='utf-8')); s['trayNoticeShown']=True; s['capture']={**(s.get('capture') or {}),'hideFromCapture':False}; json.dump(s,open(p,'w',encoding='utf-8'))" $private; Say "the toolbar shows in pictures: exit $LASTEXITCODE" }
# The camera and microphone that Chromium has built in, for a machine without any
# (see devices.ps1). Answers whether the webview has them.
function TestDevices {
  $switches = '--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required --use-fake-device-for-media-stream --use-fake-ui-for-media-stream'
  foreach ($hive in 'HKLM:', 'HKCU:') { $policy = "$hive\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments"; New-Item -Force $policy | Out-Null; Set-ItemProperty $policy 'backstage.exe' $switches }
  Launch; @(Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object CommandLine -match 'use-fake-device-for-media-stream').Count -gt 0
}
