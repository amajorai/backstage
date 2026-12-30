# Settings and first setup: a new shortcut that is taken already (#243), and keys
# that cannot be saved (#246 Settings > AI, #245 first setup). No key is ever
# stored or sent: the texts have spaces, or the storage folder refuses the write.
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class K { [DllImport("user32.dll")] static extern void keybd_event(byte k, byte s, int f, IntPtr e); [DllImport("user32.dll")] static extern uint MapVirtualKey(uint c, uint t);
public static void Key(byte k, bool up) { keybd_event(k, (byte)MapVirtualKey(k, 0), up ? 2 : 0, IntPtr.Zero); } }
"@
# Real keys with their scan codes: a web page reads those. Alt+Shift+<key>.
function Combo([char]$key) { foreach ($k in 0x12, 0x10, [byte]$key) { [K]::Key($k, $false); Start-Sleep -Milliseconds 60 }; foreach ($k in [byte]$key, 0x10, 0x12) { [K]::Key($k, $true); Start-Sleep -Milliseconds 60 }; Say "keys Alt+Shift+$key" }
$shots = 'C:\data-care\shots'; New-Item -ItemType Directory -Force $shots | Out-Null
function Pictures { @(Get-ChildItem $shots -Filter *.png).Count }
function PicturesBecome($n, $sec = 15) { $t = Get-Date; while (((Get-Date) - $t).TotalSeconds -lt $sec) { if ((Pictures) -ge $n) { Start-Sleep 2; return (Pictures) -eq $n }; Start-Sleep -Milliseconds 300 }; $false }
function Shortcuts { (Get-Content "$data\private\settings.json" -Raw | ConvertFrom-Json).capture.shortcuts }
function OpenSettings($tab) { Click '^Settings$' 'Button'; Start-Sleep 2; Click "^$tab$" 'TabItem'; Start-Sleep 2 }
function Reads($rx, $picture) { (python $helper read $rx "$Out\$picture.png" | ConvertFrom-Json).found }

# ---------- 1. Shortcut fields (#243) ----------
python $helper capture $data $shots; Launch
Combo 'F'; Check 'shortcut: Alt+Shift+F takes a screenshot of the display' (PicturesBecome 1); Start-Sleep 3; Shot '1-first'
CloseApp; Launch; OpenSettings 'Capture'
$n = Pictures; Click '^Screenshot of a window: Alt\+Shift\+5' 'Button'; Check 'shortcut: the field waits for keys' ([bool](WaitFor 'Backspace clears' 5)); Shot '1-waits'
Combo 'F'; $set = [bool](WaitFor '^Screenshot of a window: Alt\+Shift\+F\.' 6 'Button'); Start-Sleep 3; Shot '1-taken'; Dump '1-taken'
Check 'shortcut: the field takes keys that another action uses' $set
Check 'shortcut: no screenshot is taken meanwhile' ((Pictures) -eq $n)
if (-not $set) { Keys '{ESC}' }
Click '^Screenshot of the display: Alt\+Shift\+F' 'Button'; [void](WaitFor 'Backspace clears' 5); Combo '5'; $swapped = [bool](WaitFor '^Screenshot of the display: Alt\+Shift\+5\.' 6 'Button'); Start-Sleep 2; Shot '1-swapped'
$saved = Shortcuts; Say "saved: window=$($saved.screenshotWindow) display=$($saved.screenshotDisplay)"
Check 'shortcut: two shortcuts are swapped, on the screen and on the disk' ($swapped -and $saved.screenshotWindow -eq 'Alt+Shift+F' -and $saved.screenshotDisplay -eq 'Alt+Shift+5' -and (Pictures) -eq $n)
Click '^Screenshot of the display: ' 'Button'; [void](WaitFor 'Backspace clears' 5); Keys '{ESC}'; Start-Sleep 2
Combo '5'; Check 'shortcut: after the field is closed the new shortcut takes the screenshot' (PicturesBecome ($n + 1)); Shot '1-works'
CloseApp

# ---------- 2. Settings > AI, a provider with an endpoint (#246) ----------
Launch; OpenSettings 'AI'
$row = WaitFor '^Amazon Bedrock$' 15; if ($row) { try { $row.GetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern).ScrollIntoView() } catch {}; Start-Sleep 1; $y = (Middle $row)[1] }
$add = Els | Where-Object { $_.Current.Name -eq 'Add key' } | Sort-Object { [Math]::Abs((Middle $_)[1] - $y) } | Select-Object -First 1; if ($add) { ClickEl $add }
Check 'AI key: the window of Amazon Bedrock opens' ([bool](WaitFor '^Amazon Bedrock key$' 10))
Click '^Region$' 'Edit'; Keys '^a'; Keys 'us-east-1'; Click '^API key$' 'Edit'; Keys 'this is no key'; Start-Sleep 1; Shot '2-filled'
Check 'AI key: Save can be pressed' ([bool](Find '^Save$' 'Button').Current.IsEnabled)
Keys '{ENTER}'; Start-Sleep 1; Shot '2-refused'; Start-Sleep 1; Dump '2-refused'; Shot '2-after'
Check 'AI key: a message says that it was not saved' (Reads 'Could not save the Amazon Bedrock key' '2-refused')
Check 'AI key: the message gives the reason' (Reads 'A key has no spaces' '2-refused')
Check 'AI key: the key is still in the field' ((Find '^Amazon Bedrock key$') -and (Find '^Save$' 'Button').Current.IsEnabled)
Check 'AI key: nothing was stored' (-not (Test-Path "$data\secure_storage\ai_provider_key_bedrock.enc")); CloseApp

# ---------- 3. First setup (#245) ----------
python "$PSScriptRoot\savea.py" setting $data onboarding_completed false; Launch
Check 'first setup shows' ([bool](WaitFor '^Skip setup$' 30 'Button'))
function Step($title) { foreach ($i in 1..15) { if (WaitFor "^$title$" 1) { Start-Sleep 1; return $true }; Click '^Next$' 'Button' 5 }; $false }
Check 'first setup: the AI step' (Step 'Add an AI provider'); Click 'API key$' 'Edit'; Keys 'this is no key'; Start-Sleep 1; Click '^Save key$' 'Button'
$said = Message '^Could not save the Google Gemini key' '3-ai' 6; Check 'first setup, AI: a message says that it was not saved' ($said -ne '')
Check 'first setup, AI: the message gives the reason' ((Find 'A key has no spaces') -or (Reads 'A key has no spaces' '3-ai'))
Check 'first setup, AI: the key is still in the field' ([bool](Find '^Save key$' 'Button') -and -not (Find 'key saved$'))
Start-Sleep 5
# A storage folder that takes no new files, as with a full or broken disk.
$who = "$env:USERDOMAIN\$env:USERNAME"; icacls "$data\secure_storage" /deny "${who}:(OI)(CI)(W)" | Out-Null; Say "storage folder closed for writing: $LASTEXITCODE"
Check 'first setup: the YouTube step' (Step 'Enable Discovery'); Click '^YouTube API key$' 'Edit'; Keys 'throwaway text'; Start-Sleep 1; Keys '{ENTER}'
$said = Message '^Could not save the YouTube API key' '3-youtube' 6; Check 'first setup, YouTube: a message says that it was not saved' ($said -ne '')
Check 'first setup, YouTube: it does not say saved' (-not (Find '^YouTube API key saved$')); Dump '3-youtube-after'
$box = Find '^YouTube API key$' 'Edit'; $kept = try { $box.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).Current.Value.Length } catch { -1 }; Say "characters in the field: $kept"
Check 'first setup, YouTube: the text is still in the field' ($kept -eq 14)
icacls "$data\secure_storage" /remove:d $who | Out-Null
Keys '{ENTER}'; Check 'first setup, YouTube: once the folder works again the same text is saved' ([bool](WaitFor '^YouTube API key saved$' 10)); Shot '3-youtube-saved'
if (-not (Step 'Background removal engine') -or -not (Find '^BRIA RMBG-2\.0' 'Button')) { NotTested 'the Hugging Face token of the first setup' 'the released app does not offer the model that needs it' }
CloseApp
