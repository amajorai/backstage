# The Hugging Face token in Settings > AI (#331). The released app has no BRIA,
# so it never shows this row. Here the question "does this build have BRIA" is
# answered with yes from outside; the row, the command behind it and the saved
# file are those of the released app.
. "$PSScriptRoot\f-ai.ps1"
$port = 9333; $folder = 'C:\data-care\bria'; $row = '^HuggingFace Access Token$'; $file = "$vault\huggingface_token.enc"; python -m pip install --quiet --disable-pip-version-check websocket-client
foreach ($key in 'HKLM:', 'HKCU:' | ForEach-Object { "$_\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments" }) { New-Item -Force $key | Out-Null; Set-ItemProperty $key 'backstage.exe' "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required --remote-debugging-port=$port --remote-allow-origins=*" }
Launch; Tab 'AI'; Start-Sleep 3; Say "the row in the released app as it is: $([bool](Find $row))"; Shot '331-as-released'; LeaveSettings
if (-not (Serve 'bria' $folder $port)) { NotTested '#331' 'the stand-in for a build with BRIA did not start'; return }
Lines "$folder\log.txt" | ForEach-Object { Say "page: $_" }; Start-Sleep 3
function Again { Tab 'General'; Tab 'AI'; $e = WaitFor $row 15; Visible $e; Start-Sleep 1 }
function Says { $e = WaitFor '^(Token saved\. It is used|RMBG-2\.0 is gated)' 8; if ($e) { $e.Current.Name } else { '' } }
function Hash-Of { if (Test-Path $file) { (Get-FileHash $file).Hash } else { 'gone' } }
# The field has only its placeholder for a name.
function Field { Els | Where-Object { (Kind $_) -eq 'Edit' -and $_.Current.Name -match '^hf_' } | Select-Object -Last 1 }
# The bin has no name: it is the button most to the right in the row.
function Bin { $e = WaitFor $row 10; Visible $e; $y = (Middle $e)[1]; (Win).FindAll($DESC, (New-Object Windows.Automation.PropertyCondition $AE::ControlTypeProperty, ([Windows.Automation.ControlType]::Button))) | Where-Object { -not $_.Current.BoundingRectangle.IsEmpty -and [Math]::Abs((Middle $_)[1] - $y) -lt 40 } | Sort-Object { (Middle $_)[0] } | Select-Object -Last 1 }

Tab 'AI'; Click '^BRIA RMBG-2\.0' 'Button'; Start-Sleep 2; $e = WaitFor $row 15; Visible $e; Shot '331-row'; Dump '331-row'
if (-not $e) { NotTested '#331' 'the row did not show, also with the stand-in'; return }
$f = Field; if ($f) { ClickEl $f; Keys 'hf_dcmadeuptoken0001'; Shot '331-typed'; Click '^Save$' 'Button' }; [void](Until { Test-Path $file } 10); Start-Sleep 1; $first = Hash-Of; $says = Says; Shot '331-saved'
Check "#331 before: a made-up token is saved ($says)" ($first -ne 'gone' -and $says -match '^Token saved')

# ---------- Enter in the empty field, while a token is saved that was not found ----------
$hold = Lock 'secure_storage\huggingface_token.enc'; try { Again; $says = Says } finally { $hold.Dispose() }
$f = Field; Shot '331-not-found'; Check "#331 before: the token is saved, and the row did not find it ($says)" ($f -and (Hash-Of) -eq $first -and $says -match 'gated')
if ($f) { ClickEl $f; Keys '{ENTER}' }; $said = Toast 'token' '331-enter-message' { $false } 5; $now = Hash-Of; Shot '331-enter'
Check "#331 Enter in the empty field: the saved token is still there, the same file ($($now -eq $first)), and nothing is said ('$said')" ($now -eq $first -and -not $said -and (Says) -match 'gated')
Again; $says = Says; Shot '331-found'; Check "#331 the next time the row finds it: $says" ($says -match '^Token saved')

# ---------- Remove ----------
$hold = NoWrite 'secure_storage\huggingface_token.enc'; $b = Bin; if ($b) { ClickEl $b }; $said = Toast 'Could ?not ?remove ?the ?token' '331-not-removed' { $false } 5; $now = Hash-Of; $says = Says; Shot '331-not-removed-row'; $hold.Dispose()
Check "#331 a Remove that fails says so: $said; the file is still there and the row says: $says" ($said -and $now -eq $first -and $says -match '^Token saved')
Again; $b = Bin; if ($b) { ClickEl $b }; $said = Toast 'Token ?removed' '331-removed' { -not (Test-Path $file) } 10; $says = Says; Shot '331-removed-row'
Check "#331 Remove works after that: $said; file $(Hash-Of)" ((Hash-Of) -eq 'gone' -and $says -match 'gated')
CloseApp
