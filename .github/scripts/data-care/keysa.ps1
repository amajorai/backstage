# A save of a key that goes wrong never costs the key that was there (#236):
# the file refuses the write, the disk is full, the app dies during the save.
# After each one the file on the disk holds the old or the new key, whole, and
# the app started again can open it. Only made-up keys, for a provider that is
# never called: "Test" is not pressed.
Add-Type @"
using System; using System.Runtime.InteropServices; using System.Threading; using System.Diagnostics;
// Ends the app the moment a save touches the disk: a new file next to the key, or a change of the key's own file.
public static class Reaper {
  [StructLayout(LayoutKind.Sequential, Pack = 4)] struct Info { public uint Attributes; public long Created, Read, Written; public uint High, Low; }
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool GetFileAttributesExW(string path, int level, out Info info);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, int id);
  [DllImport("kernel32.dll")] static extern bool TerminateProcess(IntPtr process, uint code);
  public static volatile string Seen; static Thread worker;
  static long Size(string path) { Info i; return GetFileAttributesExW(path, 0, out i) ? ((long)i.High << 32) + i.Low : -1; }
  public static void Start(int id, string target, long microseconds) {
    Seen = null; IntPtr process = OpenProcess(1, false, id); string staged = target + ".tmp"; long old = Size(target), before = Size(staged);
    worker = new Thread(() => {
      Stopwatch all = Stopwatch.StartNew(); string what = null;
      while (what == null && all.ElapsedMilliseconds < 20000) {
        long a = Size(staged), b = Size(target);
        if (a != before) what = "the new file (" + a + " bytes)"; else if (b != old) what = "a change of the key's file (" + b + " bytes)";
      }
      if (what != null) { Stopwatch late = Stopwatch.StartNew(); while (late.Elapsed.TotalMilliseconds * 1000 < microseconds) { } TerminateProcess(process, 9); }
      Seen = what ?? "nothing";
    });
    worker.Priority = ThreadPriority.Highest; worker.Start();
  }
  public static string Wait() { worker.Join(25000); return Seen; }
}
"@
$name = 'Fireworks'; $folder = "$data\secure_storage"; $file = "$folder\ai_provider_key_fireworks.enc"
function OpenSettings($tab) { Click '^Settings$' 'Button'; Start-Sleep 2; Click "^$tab$" 'TabItem'; Start-Sleep 2 }
# How long the key in a stored entry is (it is encrypted, its length is not), or -1 when the entry is not whole.
function Held($path = $file) {
  try {
    $stream = [IO.File]::Open($path, 'Open', 'Read', 'ReadWrite, Delete'); $reader = New-Object IO.StreamReader $stream; $text = $reader.ReadToEnd(); $reader.Dispose()
    $entry = $text | ConvertFrom-Json -EA Stop; if (-not $entry.nonce) { return -1 }; [Convert]::FromBase64String($entry.ciphertext).Length - 16
  } catch { -1 }
}
function Sum { if (Test-Path $file) { (Get-FileHash $file).Hash } else { 'no file' } }
function Leftover { @(Get-ChildItem $folder -Filter '*.tmp' -Force -EA SilentlyContinue).Count }
# A made-up key of $length characters.
function Made($length) { ('throwaway-not-a-key-' + 'x' * $length).Substring(0, $length) }
function OpenKey {
  $row = WaitFor "^$name$" 15; if (-not $row) { Say "no row $name"; return $false }
  try { $row.GetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern).ScrollIntoView() } catch {}; Start-Sleep 1; $y = (Middle $row)[1]
  $button = Els | Where-Object { $_.Current.Name -match '^(Add key|Change)$' } | Sort-Object { [Math]::Abs((Middle $_)[1] - $y) } | Select-Object -First 1; if ($button) { ClickEl $button }
  [bool](WaitFor "^$name key$" 10)
}
# Opens the window of the key and pastes one. Save is left to the caller.
function Fill($length) {
  if (-not (OpenKey)) { return $false }
  Click '^API key$' 'Edit'; Set-Clipboard (Made $length); Keys '^a'; Keys '^v'; Start-Sleep 1
  $save = Find '^Save$' 'Button'; [bool]($save -and $save.Current.IsEnabled)
}
# Whether a message that fits shows up in the next seconds. Under a dialog it is read from pictures.
function Said($rx, $shot) { $pictures = foreach ($i in 1..4) { Start-Sleep -Milliseconds 700; Shot "$shot-$i"; "$Out\$shot-$i.png" }; $read = python $helper read $rx @pictures | ConvertFrom-Json; Say "message: $($read.text)"; $read.found }
# "Remove <name> key" is only there for a key that the app can open.
function Connected { [bool](WaitFor "^Remove $name key$" 12 'Button') }
function Again($shot) { CloseApp; Launch; OpenSettings 'AI'; $ok = Connected; $row = Find "^$name$"; if ($row) { try { $row.GetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern).ScrollIntoView() } catch {} }; Start-Sleep 1; Shot $shot; $ok }

# ---------- 1. A key is saved ----------
Launch; OpenSettings 'AI'
Check 'key: there is no key yet' (-not (Find "^Remove $name key$" 'Button'))
Check 'key: Save can be pressed' (Fill 40); Keys '{ENTER}'
Check 'key: the first key is saved' ((Connected) -and (Held) -eq 40 -and (Leftover) -eq 0); Shot '1-saved'; Dump '1-saved'

# ---------- 2. The file refuses the write ----------
$old = Sum; $lock = [IO.File]::Open($file, 'Open', 'Read', 'Read'); Say 'in use: the file of the key'
[void](Fill 3000); Keys '{ENTER}'
Check 'refused: a message says that the key was not saved' (Said "Could not save the $name key" '2-refused')
Check 'refused: the old key is untouched and nothing is left over' ((Sum) -eq $old -and (Leftover) -eq 0); $lock.Dispose()
Check 'refused: after a restart the app opens the old key' ((Again '2-again') -and (Sum) -eq $old)

# ---------- 3. The disk is full ----------
# The key folder on a small disk of its own, so that this machine keeps its space.
CloseApp; $aside = 'C:\data-care\keys'; Move-Item $folder $aside; New-Item -ItemType Directory $folder | Out-Null
$disk = 'C:\data-care\small.vhd'
@("create vdisk file=$disk maximum=48 type=fixed", "select vdisk file=$disk", 'attach vdisk', 'create partition primary', 'format fs=ntfs label=small quick', "assign mount=`"$folder`"") | Set-Content 'C:\data-care\make.txt' -Encoding ascii
diskpart /s C:\data-care\make.txt | Out-Host
Get-ChildItem $aside -Force | Copy-Item -Destination $folder -Recurse -Force
$mounted = [bool]((Get-Item $folder).Attributes -band [IO.FileAttributes]::ReparsePoint); Check 'full disk: the small disk holds the key folder' ($mounted -and (Sum) -eq $old)
Check 'full disk: the app opens the key from it' (Again '3-small')
# Fills every free cluster, then proves it: 8 KB more is refused.
$n = 0; $bytes = 64MB
while ($bytes -ge 4096) { $path = "$folder\fill-$n.bin"; $n++; $stream = [IO.File]::Create($path); try { $stream.SetLength($bytes); $stream.Dispose() } catch { try { $stream.Dispose() } catch {}; Remove-Item $path -Force -EA SilentlyContinue; $bytes = [long]($bytes / 2) } }
$full = $false; try { [IO.File]::WriteAllBytes("$folder\probe.bin", (New-Object byte[] 8192)) } catch { $full = $true; Say "8 KB more: $($_.Exception.InnerException.Message)" }; Remove-Item "$folder\probe.bin" -Force -EA SilentlyContinue
Check 'full disk: it takes no more data' $full
Check 'full disk: Save can be pressed' (Fill 3000); Keys '{ENTER}'
Check 'full disk: a message says that the key was not saved' (Said "Could not save the $name key" '3-full')
Say "stored after the full disk: key of $(Held) characters, $((Get-Item $file -EA SilentlyContinue).Length) bytes"
Check 'full disk: the old key is untouched and nothing is left over' ((Sum) -eq $old -and (Leftover) -eq 0)
Check 'full disk: after a restart the app opens the old key' ((Again '3-again') -and (Held) -eq 40)
Remove-Item "$folder\fill-*.bin" -Force
[void](Fill 3000); Keys '{ENTER}'; Start-Sleep 3; Shot '3-space'
Check 'full disk: once there is space the new key is saved' ((Held) -eq 3000 -and (Leftover) -eq 0)
Check 'full disk: after a restart the app opens the new key' ((Again '3-new') -and (Held) -eq 3000)

# ---------- 4. The app dies during a save ----------
# On the machine's own disk again. Each time ended a little later in the save.
CloseApp; Get-ChildItem $aside -Force | Remove-Item -Recurse -Force; Get-ChildItem $folder -Force | Where-Object Name -notmatch '^(System Volume Information|\$RECYCLE.BIN)$' | Copy-Item -Destination $aside -Recurse -Force
@("select vdisk file=$disk", 'select partition 1', "remove mount=`"$folder`"", 'select vdisk file=' + $disk, 'detach vdisk') | Set-Content 'C:\data-care\drop.txt' -Encoding ascii
diskpart /s C:\data-care\drop.txt | Out-Host; Remove-Item $folder -Force -EA SilentlyContinue; Move-Item $aside $folder
Check 'crash: the key folder is a plain folder again, with the key' (-not ((Get-Item $folder).Attributes -band [IO.FileAttributes]::ReparsePoint) -and (Held) -eq 3000)
Launch; OpenSettings 'AI'; $length = 3000; $early = 0; $left = 0
foreach ($late in 0, 0, 300, 1000, 3000, 10000) {
  $round = "crash after $late microseconds"; $before = Held; $length += 30
  if (-not (Fill $length)) { Check "${round}: Save can be pressed" $false; continue }
  [Reaper]::Start((Proc).Id, $file, $late); Keys '{ENTER}'; $seen = [Reaper]::Wait(); Start-Sleep 3
  $gone = -not (Get-Process backstage -EA SilentlyContinue); $now = Held; $rest = Leftover; if ($now -eq $before) { $early++ }; if ($rest) { $left++ }
  Say "${round}: saw $seen, app ended=$gone, key before=$before new=$length stored=$now, left over=$rest"
  Check "${round}: the app was ended during the save" ($gone -and $seen -ne 'nothing')
  Check "${round}: the stored key is the old or the new one, whole" ($now -in $before, $length)
  Check "${round}: after a restart the app opens the key" (Again "4-$($length)")
  # Without a key (the old fault) the next round starts from a new one.
  if ((Held) -lt 0) { [void](Fill $length); Keys '{ENTER}'; Start-Sleep 3 }
}
Say "ended before the new key was in place: $early of 6, with a file left over: $left of 6"
if ($early -eq 0) { NotTested 'the app ended before the new key was in place' 'every save was done by then' }
# What a crash leaves next to the key must not stop the next save.
[IO.File]::WriteAllText("$file.tmp", 'cut off'); Check 'crash: with a cut off file next to it the app still opens the key' (Again '4-cut')
[void](Fill 50); Keys '{ENTER}'; Start-Sleep 3
Check 'crash: the next save works and clears the cut off file' ((Held) -eq 50 -and (Leftover) -eq 0)
Check 'crash: after a restart the app opens that key' ((Again '4-last') -and (Held) -eq 50)
Set-Clipboard ' '; CloseApp
NotTested 'a power cut during a save' 'only the app is ended here, Windows keeps running'
