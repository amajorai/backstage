# A slow Test or Save, and meanwhile the dialog of another provider (#333).
. "$PSScriptRoot\f-ai.ps1"
Add-Type @"
using System; using System.Runtime.InteropServices; using System.Threading;
// Asks Windows to be told before anybody else opens a file. Who opens it then waits until this is closed.
public class Gate { [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr CreateFileW(string f, uint a, uint s, IntPtr x, uint c, uint g, IntPtr t);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool DeviceIoControl(IntPtr h, uint c, IntPtr i, int n, IntPtr o, int m, IntPtr r, IntPtr v);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  IntPtr file, state; ManualResetEvent asked = new ManualResetEvent(false); public int Error;
  public Gate(string path) { file = CreateFileW(path, 0x80000000, 7, IntPtr.Zero, 3, 0x40000000, IntPtr.Zero);
    state = Marshal.AllocHGlobal(32); for (int i = 0; i < 32; i++) Marshal.WriteByte(state, i, 0); Marshal.WriteIntPtr(state, 24, asked.SafeWaitHandle.DangerousGetHandle());
    DeviceIoControl(file, 0x00090008, IntPtr.Zero, 0, IntPtr.Zero, 0, IntPtr.Zero, state); Error = Marshal.GetLastWin32Error(); }
  public bool Asked(int ms) { return asked.WaitOne(ms); }
  public void Open() { CloseHandle(file); } }
"@
$folder = 'C:\data-care\custom'; $url = 'http://localhost:8099/v1'; [void](Serve 'clouds' 'C:\data-care\clouds')
if (-not (Serve 'provider' $folder 8099)) { NotTested '#333' 'the provider on this machine did not start'; return }
function Count($rx) { @(Lines "$folder\log.txt" | Where-Object { $_ -match $rx }).Count }

# ---------- Test ----------
Launch; Tab 'AI'; [void](Save-Provider 'Custom endpoint' 'Base URL' $url '')
Open-Key 'Custom endpoint'; Click '^Test$' 'Button'; $own = WaitFor '^Connected\. 3 models available' 15; Shot '333-own'
Check "#333 before: a Test shows its result in its own dialog: $(if ($own) { $own.Current.Name })" ([bool]$own); Keys '{ESC}'; Start-Sleep 1
CloseApp; Launch; Tab 'AI'; $asked = Count ' asked '; $done = Count ' answered '; Set-Content "$folder\hold" ''
Open-Key 'Custom endpoint'; Click '^Test$' 'Button'; $waits = Until { (Count ' asked ') -gt $asked } 15; Shot '333-test-runs'; Keys '{ESC}'; Start-Sleep 1
Open-Key 'Groq'; Fill 'API key' 'dc-typed-for-groq'; $still = (Count ' answered ') -eq $done; Check '#333 before: the Test of the custom endpoint still runs while the dialog of Groq is open' ($waits -and $still -and (Dialog 'Groq'))
Remove-Item "$folder\hold"; $came = Until { (Count ' answered ') -gt $done } 15; Start-Sleep 4; Shot '333-test-late'; Dump '333-test-late'
$wrong = Find '^Connected\. |models? available|dc-model-1'; Lines "$folder\log.txt" | Select-Object -Last 3 | ForEach-Object { Say "provider: $_" }
Check "#333 the late answer of the Test came, and the dialog of Groq shows nothing of it ('$(if ($wrong) { $wrong.Current.Name })')" ($came -and (Dialog 'Groq') -and -not $wrong)
Keys '{ESC}'; Start-Sleep 1; CloseApp

# ---------- Save ----------
Launch; Tab 'AI'; [void](Save-Provider 'Mistral' '' '' 'dc-made-up-mistral-key'); CloseApp
Launch; Tab 'AI'; $gate = [Gate]::new("$vault\ai_provider_key_mistral.enc"); Say "the gate on a saved key answers $($gate.Error) (997 = it waits)"
Open-Key 'DeepSeek'; Fill 'API key' 'dc-made-up-deepseek-key'; Click '^Save$' 'Button'; $waits = $gate.Asked(15000); Start-Sleep 1; $busy = (Dialog 'DeepSeek') -and -not (Can-Press 'Save'); Shot '333-save-runs'; Keys '{ESC}'; Start-Sleep 1
Open-Key 'Groq'; Fill 'API key' 'dc-typed-for-groq'; Shot '333-save-other'; Check '#333 before: the Save of DeepSeek still runs while the dialog of Groq is open' ($waits -and $busy -and (Dialog 'Groq'))
$gate.Open(); $said = Toast 'DeepSeek ?connected' '333-save-late' { $false } 6; Dump '333-save-late'; Shot '333-save-after'; $typed = Value-Of (Find '^API key' 'Edit')
Check "#333 the late Save ended ($said), and the dialog of Groq is still open with what was typed ($($typed.Length) signs)" ($said -match 'DeepSeek' -and (Saved 'ai_provider_key_deepseek') -and (Dialog 'Groq') -and $typed.Length -eq 17)
Keys '{ESC}'; Start-Sleep 1; Open-Key 'DeepSeek'; Fill 'API key' 'dc-made-up-deepseek-two'; Click '^Save$' 'Button'; $closed = Until { -not (Dialog 'DeepSeek') } 15; Check '#333 a Save still closes its own dialog' $closed
CloseApp
