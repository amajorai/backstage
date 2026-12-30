# A license whose year of updates ended stays (#232), and a license server that
# never answers does not hold the app up (#233). Dot-sourced by
# data-care-windows.ps1. The functions at the top are also used by licenseb.ps1.
#
# The license server is played by licensea.py on this throwaway test machine:
# its address in the hosts file is one that only exists here, and its
# certificate is made here and trusted by this Windows only. The app is as
# released: it checks the certificate as always. LicenseEnd takes all of it away.
$maker = "$PSScriptRoot\licensea.py"
$work = 'C:\data-care\license'; $here = '203.0.113.10'; $hosts = "$env:SystemRoot\System32\drivers\etc\hosts"
$names = 'api.polar.sh', 'sandbox-api.polar.sh', 'api.github.com'
$key = 'dc-test-not-a' + '-key'
$script:server = $null

function Certificate {
  $sha = [Security.Cryptography.HashAlgorithmName]::SHA256; $pad = [Security.Cryptography.RSASignaturePadding]::Pkcs1; $x = 'Security.Cryptography.X509Certificates'
  $now = [DateTimeOffset]::UtcNow
  $rootKey = [Security.Cryptography.RSA]::Create(2048); $ask = New-Object "$x.CertificateRequest" 'CN=Data care test throwaway', $rootKey, $sha, $pad
  $ask.CertificateExtensions.Add((New-Object "$x.X509BasicConstraintsExtension" $true, $false, 0, $true))
  $ask.CertificateExtensions.Add((New-Object "$x.X509KeyUsageExtension" ([Security.Cryptography.X509Certificates.X509KeyUsageFlags]'KeyCertSign, CrlSign'), $true))
  $root = $ask.CreateSelfSigned($now.AddDays(-1), $now.AddDays(2))
  $siteKey = [Security.Cryptography.RSA]::Create(2048); $ask = New-Object "$x.CertificateRequest" 'CN=api.polar.sh', $siteKey, $sha, $pad
  $san = New-Object "$x.SubjectAlternativeNameBuilder"; $names | ForEach-Object { $san.AddDnsName($_) }; $ask.CertificateExtensions.Add($san.Build())
  $use = New-Object Security.Cryptography.OidCollection; [void]$use.Add((New-Object Security.Cryptography.Oid '1.3.6.1.5.5.7.3.1'))
  $ask.CertificateExtensions.Add((New-Object "$x.X509EnhancedKeyUsageExtension" $use, $false))
  $site = $ask.Create($root, $now.AddHours(-12), $now.AddDays(1), [byte[]](1, 2, 3, 4, 5, 6, 7, 8))
  Set-Content "$work\server.pem" $site.ExportCertificatePem(); Set-Content "$work\server.key" $siteKey.ExportPkcs8PrivateKeyPem()
  $script:trusted = [Security.Cryptography.X509Certificates.X509Certificate2]::new($root.RawData)
}
function Trust($do) { $s = [Security.Cryptography.X509Certificates.X509Store]::new('Root', 'LocalMachine'); $s.Open('ReadWrite'); $s.$do($script:trusted); $s.Close() }
function ServerOn {
  if ($script:server) { return }
  $script:server = Start-Process python -ArgumentList $maker, 'serve', $work, $here, $version -PassThru -WindowStyle Hidden -RedirectStandardOutput "$Out\server.txt" -RedirectStandardError "$Out\server-errors.txt"
  foreach ($i in 1..40) { if (Ours) { break }; Start-Sleep -Milliseconds 500 }; Say "license server on: $(Ours)"
}
# With the server off, the address refuses every connection: the app is offline for it.
function ServerOff { if ($script:server) { Stop-Process -Id $script:server.Id -Force; [void]$script:server.WaitForExit(5000); $script:server = $null; Say 'license server off' } }
# Whether each name leads to this machine and nowhere else, and is answered by our server.
function Ours {
  foreach ($n in $names) {
    if ((([Net.Dns]::GetHostAddresses($n) | ForEach-Object ToString) -join ' ') -ne $here) { return $false }
    try { if ("$((Invoke-WebRequest "https://$n/dc" -TimeoutSec 5).Headers['X-Data-Care'])" -ne '1') { return $false } } catch { return $false }
  }
  $true
}
function LicenseStart {
  New-Item -ItemType Directory -Force $work | Out-Null; Certificate; Trust 'Add'
  # Twice safe: the addresses of the real license server are blocked before the names are moved.
  $real = @($names | Where-Object { $_ -like '*polar*' } | ForEach-Object { [Net.Dns]::GetHostAddresses($_) } | ForEach-Object ToString | Sort-Object -Unique)
  New-NetFirewallRule -DisplayName 'data care: no real license server' -Direction Outbound -Action Block -RemoteAddress $real | Out-Null
  Copy-Item $hosts "$work\hosts.before"
  try { New-NetIPAddress -InterfaceAlias 'Loopback Pseudo-Interface 1' -IPAddress $here -PrefixLength 32 -SkipAsSource $true -PolicyStore ActiveStore -EA Stop | Out-Null }
  catch { Say "address: $_"; netsh interface ipv4 add address 'Loopback Pseudo-Interface 1' $here 255.255.255.255 store=active skipassource=true | ForEach-Object { Say "netsh: $_" } }
  Add-Content $hosts "`r`n$(($names | ForEach-Object { "$here $_" }) -join "`r`n")"; Clear-DnsClientCache
  Answers; ServerOn; $ok = Ours
  Check 'the license server of this test answers on this machine, with a certificate Windows trusts' $ok; $ok
}
function LicenseEnd {
  CloseApp; python $maker empty $data; ServerOff
  if (Test-Path "$work\hosts.before") { Copy-Item "$work\hosts.before" $hosts -Force; Clear-DnsClientCache }
  if ($script:trusted) { Trust 'Remove' }
  Remove-NetFirewallRule -DisplayName 'data care: no real license server' -EA SilentlyContinue
  Remove-NetIPAddress -IPAddress $here -Confirm:$false -EA SilentlyContinue
  if (Test-Path "$work\asked.all") { Copy-Item "$work\asked.all" "$Out\asked.txt" }; Remove-Item $work -Recurse -Force
  Check 'the test certificate and the hosts entries are gone again' (-not (Select-String -Path $hosts -SimpleMatch $here -Quiet) -and -not (Get-ChildItem Cert:\LocalMachine\Root | Where-Object Subject -match 'Data care test'))
}

# What the server answers from now on, and an empty list of requests.
function Answers($with = @{}) {
  Forget; $all = @{ validate = 'valid'; activate = 'full'; deactivate = 'ok'; end = 300 }; foreach ($k in $with.Keys) { $all[$k] = $with[$k] }
  $all | ConvertTo-Json | Set-Content "$work\answers.json"; Say "the server answers: $(($all.GetEnumerator() | Sort-Object Name | ForEach-Object { "$($_.Name)=$($_.Value)" }) -join ' ')"
}
function Forget { if (Test-Path "$work\asked.jsonl") { Get-Content "$work\asked.jsonl" | Add-Content "$work\asked.all"; Remove-Item "$work\asked.jsonl" } }
function Asked { @(Get-Content "$work\asked.jsonl" -EA SilentlyContinue | ForEach-Object { $_ | ConvertFrom-Json }) }
function Actions { (Asked | ForEach-Object { "$($_.action):$($_.answer)" }) -join ' ' }
function WaitAsked($action, $sec = 30) { $t = Get-Date; while (((Get-Date) - $t).TotalSeconds -lt $sec) { if ((Asked).action -contains $action) { return $true }; Start-Sleep -Milliseconds 200 }; Say "not asked: $action"; $false }
function Stored { $text = python $maker stored $data $key; Say "license.json: $text"; $text | ConvertFrom-Json }
function WaitStored($want, $sec = 10) { foreach ($i in 1..$sec) { $s = Stored; if ($s.key -eq $want) { break }; Start-Sleep 1 }; $s }
# Starts the app with a license checked $age days ago, whose updates end in $end days.
function Start-With($age, $end, $answers = @{}) {
  if (Get-Process backstage -EA SilentlyContinue) { CloseApp }
  python $maker store $data $key $age $end; Say "--- license checked $age days ago, end in $end days"; Answers $answers; Launch
}
# 'active' or 'free', as Settings says. Leaves Settings open.
function Billing($shot) {
  Click '^Settings$' 'Button'; Start-Sleep 1; Click '^General$' 'TabItem'; $e = WaitFor '^(Activate|Deactivate)$' 10 'Button'
  try { $e.GetCurrentPattern([Windows.Automation.ScrollItemPattern]::Pattern).ScrollIntoView(); Start-Sleep -Milliseconds 500 } catch {}
  Shot $shot; Dump $shot; $state = if (-not $e) { 'unknown' } elseif ($e.Current.Name -eq 'Deactivate') { 'active' } else { 'free' }; Say "Settings: the license is $state"; $state
}
function Leave { Keys '{ESC}'; Start-Sleep 2 }
# 'none', 'badge' or 'closed': whether the open Export window speaks of the badge.
function Export-Note($shot, $sec = 20) {
  $open = WaitFor '^Export Image$' $sec; Start-Sleep 3; Shot $shot; Dump $shot
  $state = if (-not $open) { 'closed' } elseif (Find 'Free exports have a small' ) { 'badge' } else { 'none' }; Say "Export window: $state"; $state
}
function Open-Export($shot) { Menu 'DC Text' 'Export'; Export-Note $shot }
# Exports from the open window and tells whether the file has the badge.
function Export-To($name) {
  $file = "C:\data-care\$name"; Click '^Export \(1\)$' 'Button'; Path $file; foreach ($i in 1..30) { if (Test-Path $file) { break }; Start-Sleep 1 }; Start-Sleep 3; if (Find '^Export Image$') { Leave }
  if (-not (Test-Path $file)) { Say "no file $name"; return 'no file' }
  Copy-Item $file "$Out\export-$name"; $b = python $maker badge $file; Say "exported ${name}: $b"; if (($b | ConvertFrom-Json).other -gt 500) { 'badge' } else { 'clean' }
}
# From the activation page: enters the key of this test.
function Enter-Key($shot) {
  Click 'I already have a key' 'Button'; Start-Sleep 2; Set-Clipboard $key; Keys '^a'; Keys '^v'; Start-Sleep 1; Shot $shot; Dump $shot
  $script:pressed = Get-Date; Click '^Activate$' 'Button'
}
if ($Part -ne 'licensea') { return }

try {
python $helper text $data; Check 'a project to export made' ($LASTEXITCODE -eq 0)
if (-not (LicenseStart)) { return }

# ---------- The year has ended (#232) ----------
# Checked 40 days ago: too old for the offline copy, so only a right reading of the answer keeps it.
# The year ended 2 days ago and this version is 5 days old: the license covers it.
Start-With 40 -2 @{ validate = 'ended' }
Check 'ended: the app asked, and heard that the key has expired' ((WaitAsked 'validate') -and (Actions) -match 'validate:ended')
$s = Stored
Check 'ended: the license is still in its file (#232)' ($s.key -eq 'own' -and $s.activation -eq 'dc-activation-1' -and $s.details)
Check 'ended: with the end date it had, checked just now (#232)' ($s.endDays -lt -1.9 -and $s.endDays -gt -2.1 -and $s.checkedMinutesAgo -lt 5)
Check 'ended: Settings shows the license as active (#232)' ((Billing '50-ended') -eq 'active'); Leave
Check 'ended: the Export window has no badge for a version from inside the year (#232)' ((Open-Export '50-ended-export') -eq 'none')
Check 'ended: the exported picture has no badge (#232)' ((Export-To 'ended.png') -eq 'clean')

# ---------- A refusal that is not from the license server (#232) ----------
foreach ($page in 'proxy403', 'proxy404') {
  Start-With 1 300 @{ validate = $page }; [void](WaitAsked 'validate'); Say "asked: $(Actions)"; $s = Stored
  Check "${page}: the license stays in its file (#232)" ((Actions) -match "validate:$page" -and $s.key -eq 'own' -and $s.activation -eq 'dc-activation-1')
  Check "${page}: Settings shows the license as active (#232)" ((Billing "51-$page") -eq 'active')
}

# ---------- Not good any more: removed (#232) ----------
foreach ($why in 'revoked', 'disabled', 'unknown') {
  Start-With 1 300 @{ validate = $why }; [void](WaitAsked 'validate'); $s = WaitStored 'none'
  Check "${why}: the license is removed from its file (#232)" ((Actions) -match "validate:$why" -and $s.key -eq 'none' -and -not $s.activation -and -not $s.details)
  Check "${why}: Settings shows no active license (#232)" ((Billing "52-$why") -eq 'free')
}
Leave

# ---------- Activate, and no answer (#233) ----------
Check 'without a license the Export window speaks of the badge' ((Open-Export '53-free') -eq 'badge')
Answers @{ activate = 'silent' }; Click '^Remove watermark$' 'Button'; Enter-Key '53-key'
Check 'the server got the activation and does not answer' (WaitAsked 'activate'); Shot '53-waiting'
$told = Message 'did not answer' '53-silent' 60; $sec = [int]((Get-Date) - $script:pressed).TotalSeconds; Say "after $sec s"
Check 'Activate says that the server did not answer (#233)' ($told -match 'license server did not answer' -and $sec -le 45)
$again = Find '^Activate$' 'Button'; Check 'Activate can be pressed again (#233)' ($again -and $again.Current.IsEnabled)
Answers @{ activate = 'valid' }; Click '^Activate$' 'Button'; [void](WaitAsked 'activate'); $s = WaitStored 'own'
Check 'the next try activates the license' ($s.key -eq 'own' -and $s.activation -eq 'dc-activation-2')
Check 'the Export window is back, without the badge' ((Export-Note '53-active') -eq 'none')

# ---------- The start, and no answer (#233) ----------
CloseApp; python $maker store $data $key 1 300; Answers @{ validate = 'silent' }
Start-Process $app; Check 'the start asks the license server, which does not answer' (WaitAsked 'validate' 60); $t = Get-Date
Shot '54-waiting'; $held = -not (Find '^DC Alpha$' 'Image')
$shown = [bool](WaitFor '^DC Alpha$' 60 'Image'); $sec = [int]((Get-Date) - $t).TotalSeconds; Shot '54-started'; Dump '54-started'; Say "projects shown: $shown, $sec s after the question; not shown at first: $held"
Check 'the app starts a few seconds later without an answer (#233)' ($shown -and $held -and $sec -le 20)
Start-Sleep 2; Front; $s = Stored; Check 'it starts with the saved license (#233)' ($s.key -eq 'own' -and (Billing '54-billing') -eq 'active')
} catch { Say "stopped: $_ $($_.InvocationInfo.PositionMessage)"; Check 'the part ran to its end' $false } finally { LicenseEnd }
