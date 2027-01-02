# A take with a chosen device that is not there, or not ready, does not start in
# silence (#281), and a page that is loaded again keeps the controls (#285).
. "$PSScriptRoot\capture-devices.ps1"
python $helper video $data; Check 'the recorder is set up' ($LASTEXITCODE -eq 0); Visible

# ---------- #281: this machine has no camera and no microphone ----------
Launch; foreach ($kind in 'Microphone', 'Camera') {
  $n = Projects; [void](OpenNew); Choose 'Camera' 'No'; Choose 'Microphone' 'No'; Choose $kind 'Default'; See "1-$kind-chosen"; Keys '{ESC}'; Start-Sleep 1
  $was = @(Files); Combo '1'; $e = Seek 'The recording did not start' '' 12; Start-Sleep 4; See "1-$kind"; Say "said: $($e.Current.Name)"
  Check "#281 a shortcut with a $($kind.ToLower()) that is missing: the app says which one before anything is recorded" ($e -and $e.Current.Name -match "$($kind.ToLower())" -and -not (Look $live) -and @(Files | Where-Object { $_ -notin $was }).Count -eq 0 -and (Projects) -eq $n)
  if (Look $live) { [void](Finish) }
  if (-not (Toolbar)) { Combo 'T'; [void](Seek $idle '' 5) }; $was = @(Files); [void](TapOn '^Record$' 'Button' 5); Start-Sleep 9; $e = Look 'The recording did not start'; See "1-$kind-toolbar"
  Check "#281 Record on the toolbar with a $($kind.ToLower()) that is missing: the same" ($e -and -not (Look $live) -and @(Files | Where-Object { $_ -notin $was }).Count -eq 0); if (Look $live) { [void](Finish) }; if (Toolbar) { Combo 'T'; Start-Sleep 1 }
}
CloseApp

# ---------- #281: the devices need longer than the app waits ----------
Check 'the webview has the test devices' (TestDevices); Check 'a camera and a microphone are chosen' (WithDevices '2'); Start-Sleep 2
Add-Type 'using System; using System.Diagnostics; using System.Runtime.InteropServices; public static class Still { [DllImport("ntdll.dll")] static extern int NtSuspendProcess(IntPtr p); [DllImport("ntdll.dll")] static extern int NtResumeProcess(IntPtr p); public static void Hold(int id) { NtSuspendProcess(Process.GetProcessById(id).Handle); } public static void Go(int id) { try { NtResumeProcess(Process.GetProcessById(id).Handle); } catch { } } }'
$held = @(Services 'microphone') + @(Services 'camera'); $held | ForEach-Object { [Still]::Hold($_.ProcessId) }; Say "device processes held back: $($held.Count)"
if ($held.Count) {
  $was = @(Files); Combo '1'; $e = Seek 'not ready yet|The recording did not start' '' 12; Start-Sleep 3; See '2-late'; Say "said: $($e.Current.Name)"
  Check '#281 devices that are late: the start is refused and says which one is not ready' ($e -and $e.Current.Name -match 'not ready|could not be opened' -and -not (Look $live) -and @(Files | Where-Object { $_ -notin $was }).Count -eq 0)
  $held | ForEach-Object { [Still]::Go($_.ProcessId) }; Start-Sleep 6; if (Look $live) { [void](Finish) }
  $was = @(Files); Combo '1'; $up = Runs $was; $take = Newest $was; $both = $up -ge 0 -and (Grows $take 'camera') -and (Grows $take 'microphone'); See '2-ready'
  Check '#281 once they are ready the next start records both' $both; if ($up -ge 0) { Start-Sleep 3; [void](Finish) }
} else { NotTested 'devices that are late (#281)' 'the webview has no process for them while no device is open' }

# ---------- #285: the page is loaded again during a take ----------
# What a loaded page is: a new document with a new id in the tree of Windows.
if (Toolbar) { Combo 'T' }; MainFront
function Page { $w = $AE::RootElement.FindAll([Windows.Automation.TreeScope]::Children, [Windows.Automation.Condition]::TrueCondition) | Where-Object { $_.Current.Name -eq 'Backstage' } | Select-Object -First 1; $d = $w.FindFirst($DESC, (New-Object Windows.Automation.PropertyCondition $AE::ControlTypeProperty, ([Windows.Automation.ControlType]::Document))); "$($d.GetRuntimeId() -join '.')" }
# The process that draws the main window: the one with the most memory of its kind.
function Renderers { @(Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object CommandLine -match '--type=renderer' | Sort-Object WorkingSetSize -Descending) }
$was = @(Files); Combo '1'; $up = Runs $was; $take = Newest $was; [void](Seek $live '' 10); Start-Sleep 4; MainFront; See '3-before'; $page = Page; $how = ''
foreach ($try in '{F5}', '^r') { Keys $try; Start-Sleep 5; $now = Page; Say "$try page $page -> $now"; if ($now -ne $page) { $how = $try; break } }
if (-not $how) { $r = Renderers | Select-Object -First 1; Say "the keys load nothing; ended the page's own process $($r.ProcessId) of $([int]($r.WorkingSetSize / 1MB)) MB"; Stop-Process -Id $r.ProcessId -Force; Start-Sleep 12; MainFront; $now = Page; if ($now -ne $page) { $how = 'the page died and was loaded again' }; Say "page $page -> $now" }
See '3-after'; Say "loaded again by: $how"
if ($how) {
  $bar = [bool](Seek 'Stop recording|^Stop' 'Button' 20); $file = Files | Where-Object { $_ -notin $was } | Select-Object -Last 1; $a = (Get-Item $file).Length; Start-Sleep 3; $b = (Get-Item $file).Length; See '3-bar'
  Check '#285 after the page was loaded again the recording goes on and its controls are back' ($bar -and $b -gt $a)
  $n = Projects; [void](TapOn 'Stop recording|^Stop' 'Button' 5); $t = Get-Date; while ((Projects) -le $n -and ((Get-Date) - $t).TotalSeconds -lt 60) { Start-Sleep 1 }; Start-Sleep 3; See '3-stopped'; $s = Sources $take
  Check '#285 its Stop ends and saves the whole take' ((Projects) -gt $n -and $s.display.durationMs -gt 12000 -and (Plays $take $s.display) -and (Ffmpegs) -eq 0)
} else { NotTested 'a page that is loaded again during a take (#285)' 'neither F5 nor Ctrl+R loads the installed app again, and its page did not come back after it was ended' }
CloseApp
