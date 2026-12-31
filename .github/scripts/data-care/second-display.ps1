# Shared by displaya.ps1 and displayb.ps1: a second display for a test machine
# that has none (#165), made by an open virtual display driver, and what a
# capture shows, compared with a picture of each display. Never on a real computer.
$driver = @{ # github.com/VirtualDrivers/Virtual-Display-Driver, MIT
  url = 'https://github.com/VirtualDrivers/Virtual-Display-Driver/releases/download/26.12.3/VirtualDisplayDriver-x64.Driver.Only.zip'
  sha256 = '9238068c6288e05445381e7bfb111d71e1a554d44f5f9293d5156d181c83c066'
}
Add-Type @"
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public static class D {
  [StructLayout(LayoutKind.Sequential)] public struct Info { public int size; public Guid cls; public int inst; public IntPtr r; }
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] public struct Mon { public int size; public Rect all; public Rect work; public int flags; }
  delegate bool Each(IntPtr m, IntPtr dc, IntPtr r, IntPtr l);
  [DllImport("setupapi.dll", SetLastError=true, CharSet=CharSet.Unicode)] static extern bool SetupDiGetINFClassW(string inf, out Guid g, StringBuilder name, int size, IntPtr need);
  [DllImport("setupapi.dll", SetLastError=true)] static extern IntPtr SetupDiCreateDeviceInfoList(ref Guid g, IntPtr w);
  [DllImport("setupapi.dll", SetLastError=true, CharSet=CharSet.Unicode)] static extern bool SetupDiCreateDeviceInfoW(IntPtr h, string name, ref Guid g, string text, IntPtr w, int flags, ref Info d);
  [DllImport("setupapi.dll", SetLastError=true, CharSet=CharSet.Unicode)] static extern bool SetupDiSetDeviceRegistryPropertyW(IntPtr h, ref Info d, int p, byte[] b, int n);
  [DllImport("setupapi.dll", SetLastError=true)] static extern bool SetupDiCallClassInstaller(int f, IntPtr h, ref Info d);
  [DllImport("newdev.dll", SetLastError=true, CharSet=CharSet.Unicode)] static extern bool UpdateDriverForPlugAndPlayDevicesW(IntPtr w, string id, string inf, int flags, out bool reboot);
  [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, Each e, IntPtr l);
  [DllImport("user32.dll")] static extern bool GetMonitorInfoW(IntPtr m, ref Mon i);
  [DllImport("user32.dll")] public static extern int SetDisplayConfig(int a, IntPtr b, int c, IntPtr d, int flags);
  static void Ok(bool ok, string what) { if (!ok) throw new Exception(what + " failed, error 0x" + Marshal.GetLastWin32Error().ToString("X")); }
  // What "devcon install <inf> <id>" does.
  public static bool Install(string inf, string id) {
    Guid g; var name = new StringBuilder(64); Ok(SetupDiGetINFClassW(inf, out g, name, 64, IntPtr.Zero), "reading the inf");
    IntPtr h = SetupDiCreateDeviceInfoList(ref g, IntPtr.Zero); var d = new Info(); d.size = Marshal.SizeOf(d);
    Ok(SetupDiCreateDeviceInfoW(h, name.ToString(), ref g, null, IntPtr.Zero, 1, ref d), "making the device");
    byte[] b = Encoding.Unicode.GetBytes(id + "\0\0"); Ok(SetupDiSetDeviceRegistryPropertyW(h, ref d, 1, b, b.Length), "naming the device");
    Ok(SetupDiCallClassInstaller(0x19, h, ref d), "adding the device");
    bool reboot; Ok(UpdateDriverForPlugAndPlayDevicesW(IntPtr.Zero, id, inf, 1, out reboot), "installing the driver"); return reboot; }
  // Left, top, width, height and 1 for the main display, main one first.
  public static List<int[]> All() { var all = new List<int[]>();
    EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (m, dc, r, l) => { var i = new Mon(); i.size = Marshal.SizeOf(i); GetMonitorInfoW(m, ref i);
      all.Add(new[] { i.all.L, i.all.T, i.all.R - i.all.L, i.all.B - i.all.T, i.flags & 1 }); return true; }, IntPtr.Zero);
    all.Sort((a, b) => b[4] - a[4]); return all; }
}
public static class M {
  delegate bool Each(IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each e, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr w);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassNameW(IntPtr w, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern IntPtr SendMessageTimeoutW(IntPtr w, uint m, IntPtr a, IntPtr b, uint f, uint ms, out IntPtr r);
  [DllImport("user32.dll")] static extern int GetMenuItemCount(IntPtr m);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetMenuStringW(IntPtr m, uint i, StringBuilder s, int n, uint f);
  [DllImport("user32.dll")] static extern bool GetMenuItemRect(IntPtr w, IntPtr m, uint i, out D.Rect r);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr w, int how);
  // The entries of every open menu of Windows: "x|y|text" with the middle of
  // the entry. UI Automation does not list the menu of a tray icon here.
  public static List<string> Open() { var all = new List<string>();
    EnumWindows((w, l) => { var c = new StringBuilder(64); GetClassNameW(w, c, 64); if (c.ToString() != "#32768" || !IsWindowVisible(w)) return true;
      IntPtr m; SendMessageTimeoutW(w, 0x1E1, IntPtr.Zero, IntPtr.Zero, 2, 2000, out m); int count = m == IntPtr.Zero ? 0 : GetMenuItemCount(m);
      for (uint i = 0; i < count; i++) { var s = new StringBuilder(256); D.Rect r; GetMenuStringW(m, i, s, 256, 0x400);
        if (s.Length > 0 && GetMenuItemRect(IntPtr.Zero, m, i, out r)) all.Add((r.L + r.R) / 2 + "|" + (r.T + r.B) / 2 + "|" + s.ToString().Split('\t')[0].Replace("&", "")); }
      return true; }, IntPtr.Zero); return all; }
}
public static class K { [DllImport("user32.dll")] static extern void keybd_event(byte k, byte s, int f, IntPtr e); [DllImport("user32.dll")] static extern uint MapVirtualKey(uint c, uint t);
public static void Key(byte k, bool up) { keybd_event(k, (byte)MapVirtualKey(k, 0), up ? 2 : 0, IntPtr.Zero); } }
"@
# Real keys with their scan codes. Alt+Shift+<key>.
function Combo([char]$key) { foreach ($k in 0x12, 0x10, [byte]$key) { [K]::Key($k, $false); Start-Sleep -Milliseconds 60 }; foreach ($k in [byte]$key, 0x10, 0x12) { [K]::Key($k, $true); Start-Sleep -Milliseconds 60 }; Say "keys Alt+Shift+$key" }
function Right { $text = python "$PSScriptRoot\..\installed-app.py" @args; $ok = $LASTEXITCODE -eq 0; Say "$($args -join ' '): $text"; $ok }
$files = 'C:\installed-app'; $shots = "$files\shots"; $private = "$data\private\settings.json"

function Displays { , [D]::All().ToArray() } # one array, so (Displays) in a pipe
function DisplaysBecome($n, $sec = 40) {
  $t = Get-Date
  while (((Get-Date) - $t).TotalSeconds -lt $sec) { if ((Displays).Count -eq $n) { Start-Sleep 3; break }; if ($n -eq 2) { [void][D]::SetDisplayConfig(0, 0, 0, 0, 0x84) }; Start-Sleep 2 }
  $all = Displays; $script:one = $all[0]; $script:two = if ($all.Count -gt 1) { $all[1] }; Say "displays: $(($all | ForEach-Object { $_ -join ' ' }) -join ' and ')"; (Displays).Count -eq $n
}
# The driver from its pinned file, with one display of 1280x720.
function AddDisplay {
  $folder = 'C:\second-display'; New-Item -ItemType Directory -Force $folder, 'C:\VirtualDisplayDriver' | Out-Null
  Invoke-WebRequest $driver.url -OutFile "$folder\driver.zip"
  if ((Get-FileHash "$folder\driver.zip").Hash -ne $driver.sha256) { Say 'the driver is not the pinned file'; return $false }
  Expand-Archive "$folder\driver.zip" "$folder\driver" -Force
  $inf = (Get-ChildItem "$folder\driver" -Recurse -Filter MttVDD.inf | Select-Object -First 1).FullName; $from = Split-Path $inf
  $signed = Get-AuthenticodeSignature "$from\mttvdd.cat"; Say "driver signature: $($signed.Status), $($signed.SignerCertificate.Subject)"
  if ($signed.Status -ne 'Valid') { return $false }
  # Without this Windows asks whether to trust the publisher.
  $store = [Security.Cryptography.X509Certificates.X509Store]::new('TrustedPublisher', 'LocalMachine'); $store.Open('ReadWrite'); $store.Add($signed.SignerCertificate); $store.Close()
  $settings = [xml](Get-Content "$from\vdd_settings.xml" -Raw)
  $settings.SelectSingleNode('//monitors/count').InnerText = '1'
  $sizes = $settings.SelectSingleNode('//resolutions'); $size = $sizes.SelectSingleNode('resolution').Clone(); $sizes.RemoveAll()
  $size.SelectSingleNode('width').InnerText = '1280'; $size.SelectSingleNode('height').InnerText = '720'; $size.SelectSingleNode('refresh_rate').InnerText = '60'; [void]$sizes.AppendChild($size)
  $settings.Save('C:\VirtualDisplayDriver\vdd_settings.xml'); Copy-Item 'C:\VirtualDisplayDriver\vdd_settings.xml' "$Out\second-display.xml"
  try { Say "driver installed, restart asked: $([D]::Install($inf, 'Root\MttVDD'))" } catch { Say "$_"; Get-Content C:\Windows\INF\setupapi.dev.log -Tail 60 | Set-Content "$Out\setupapi.txt"; return $false }
  $ok = DisplaysBecome 2
  Get-PnpDevice -Class Display, Monitor -PresentOnly -EA SilentlyContinue | ForEach-Object { Say "$($_.Class) $($_.FriendlyName) $($_.Status)" }
  $ok
}
# Colored tiles on every display behind the app, blue and green on the main one,
# red and orange on the other, and a picture of each display with them.
function Tiles {
  # The console of the test machine would be on the pictures.
  Get-Process WindowsTerminal, conhost -EA SilentlyContinue | Where-Object MainWindowHandle -ne 0 | ForEach-Object { [void][M]::ShowWindow($_.MainWindowHandle, 6) }
  if ($script:tiles) { Stop-Process $script:tiles -Force -EA SilentlyContinue }
  $script:tiles = Start-Process python -ArgumentList "`"$PSScriptRoot\second-display-tiles.py`"", (((Displays) | ForEach-Object { $_ -join ',' }) -join ' ') -PassThru -WindowStyle Hidden
  # The first start of Python can take long: the first tile of each display has its color by then.
  $t = Get-Date
  do {
    Start-Sleep 1; $drawn = $true
    foreach ($d in (Displays)) { $b = New-Object Drawing.Bitmap 1, 1; $g = [Drawing.Graphics]::FromImage($b); $g.CopyFromScreen($d[0] + 20, $d[1] + 20, 0, 0, $b.Size); $c = $b.GetPixel(0, 0); $g.Dispose(); $b.Dispose()
      $want = if ("$($d[4])" -eq '1') { 0x18, 0x48, 0xc0 } else { 0xc0, 0x28, 0x28 }
      if ([Math]::Abs($c.R - $want[0]) + [Math]::Abs($c.G - $want[1]) + [Math]::Abs($c.B - $want[2]) -gt 30) { $drawn = $false } }
  } while (-not $drawn -and ((Get-Date) - $t).TotalSeconds -lt 60)
  Say "tiles on every display: $drawn after $([int]((Get-Date) - $t).TotalSeconds) s"; Start-Sleep 3
  $n = 0
  foreach ($d in (Displays)) { $n++; $b = New-Object Drawing.Bitmap $d[2], $d[3]; $g = [Drawing.Graphics]::FromImage($b); $g.CopyFromScreen($d[0], $d[1], 0, 0, $b.Size); $b.Save("$Out\screen$n.png"); $g.Dispose(); $b.Dispose() }
}
function Content($kind, $file, $on, $place = 'all') {
  $text = python "$PSScriptRoot\..\installed-app\capture-content.py" $kind $file "$Out\screen$on.png" $place "$Out\$kind-$on-$(Get-Date -Format HHmmss).png" 2>&1; $ok = $LASTEXITCODE -eq 0
  $text | ForEach-Object { Say "    $_" }; $ok
}
# Whether a file shows display $on (1 is the main one) and not the other one.
function Shows($name, $file, $on, $place = 'all') {
  Check "${name}: it shows display $on" (Content 'most' $file $on $place)
  if ($script:two -and $place -ne 'all') { Check "${name}: it does not show display $(3 - $on)" (Content 'other' $file (3 - $on) $place) }
}
function Point($on, $x, $y) { $d = if ($on -eq 1) { $script:one } else { $script:two }; Glide ($d[0] + $x) ($d[1] + $y); Start-Sleep -Milliseconds 400 }
function Tap([switch]$Right) { if ($Right) { [U]::mouse_event(8, 0, 0, 0, 0); [U]::mouse_event(16, 0, 0, 0, 0) } else { [U]::mouse_event(2, 0, 0, 0, 0); Start-Sleep -Milliseconds 80; [U]::mouse_event(4, 0, 0, 0, 0) }; Start-Sleep 1 }
# A control in any window on the screen, of the app or of Windows, with its size.
function Seek($rx, $type = '', $sec = 15, $process = 'backstage') {
  $t = Get-Date
  while (((Get-Date) - $t).TotalSeconds -lt $sec) {
    foreach ($id in (Get-Process $process -EA SilentlyContinue).Id) {
      foreach ($w in $AE::RootElement.FindAll([Windows.Automation.TreeScope]::Children, (New-Object Windows.Automation.PropertyCondition $AE::ProcessIdProperty, $id))) {
        foreach ($e in $w.FindAll($DESC, [Windows.Automation.Condition]::TrueCondition)) { try { if ($e.Current.Name -match $rx -and (-not $type -or $e.Current.ControlType.ProgrammaticName -match $type) -and $e.Current.BoundingRectangle.Width -gt 0) { return $e } } catch {} }
      }
    }
    Start-Sleep -Milliseconds 300
  }
}
function TapOn($rx, $type = '', $sec = 15, $process = 'backstage', [switch]$Right, [switch]$Hover) {
  $e = Seek $rx $type $sec $process
  if (-not $e) { Say "nothing to click: $rx"; Shot "missing-$($rx -replace '\W', '')"; return $false }
  $x, $y = Middle $e; Say "click $($e.Current.Name) at $x, $y"; Glide $x $y; Start-Sleep -Milliseconds 300; if (-not $Hover) { Tap -Right:$Right }; $true
}
function Chosen { try { $c = (Get-Content $private -Raw | ConvertFrom-Json).captureDisplay.display; Say "saved display: $($c | ConvertTo-Json -Compress)"; [int]$c.width } catch { 0 } }
# The window goes to the tray, as with its cross.
function Hide { foreach ($i in 1..3) { $w = Get-Process backstage -EA SilentlyContinue | Where-Object MainWindowTitle -eq 'Backstage'; if (-not $w) { break }; [void]$w.CloseMainWindow(); Start-Sleep 2 }; Say "windows of the app: $((Get-Process backstage -EA SilentlyContinue).MainWindowTitle)" }
function Known { "$(python "$PSScriptRoot\..\installed-app.py" ids $data)" -split '\s+' | Where-Object { $_ } }
# Runs $start, records some seconds, stops: which display is in the library.
function Take($name, $on, $start, $place) {
  $ids = @(Known); $was = @(Get-ChildItem "$data\recordings\*\display-*.ts" -EA SilentlyContinue).FullName
  & $start; $t = Get-Date; $running = $null
  while (-not $running -and ((Get-Date) - $t).TotalSeconds -lt 45) { Start-Sleep 1; $running = Get-ChildItem "$data\recordings\*\display-*.ts" -EA SilentlyContinue | Where-Object { $_.Length -gt 0 -and $_.FullName -notin $was } }
  Check "${name}: the recording starts" ([bool]$running); Start-Sleep 4; Shot ($name -replace '\W+', '-')
  # Alt+Shift+R starts a recording when none runs: only for one to stop.
  if (-not $running) { Keys '{ESC}'; return }; Combo 'R'
  $d = if ($on -eq 1) { $script:one } else { $script:two }; $w, $h = $d[2], $d[3]; $part = 'all'
  if ($place) { $w, $h = 640, 360; $part = '200,150,640,360' }
  Check "${name}: a video that plays is in the library" (Right 'wait=90' taken $data $w $h 2 30 @ids)
  Shows $name "take:$data" $on $part; Start-Sleep 4; Hide
}

Check 'test files made' (Right samples $files); New-Item -ItemType Directory -Force $shots | Out-Null
[void](Right prepare $data $shots "$files\ffmpeg.exe")
# The toolbar may be on the pictures here, so that it can be seen in them.
python -c "import json,sys; p=sys.argv[1]; s=json.load(open(p,encoding='utf-8')); s['trayNoticeShown']=True; s['capture']={**(s.get('capture') or {}),'hideFromCapture':False,'keepInTray':True}; json.dump(s,open(p,'w',encoding='utf-8'))" $private
$script:ready = AddDisplay
if ($script:ready) { Tiles; Launch; Hide } else { NotTested 'a second display' 'this machine did not take the virtual display driver' }
