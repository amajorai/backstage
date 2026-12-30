# Deactivate without a connection and a key this device already holds (#234), the
# badge after a renewal, and Remove watermark with a license that does not cover
# this version (#235). Dot-sourced by data-care-windows.ps1. The license server
# is the one of licensea.ps1, on this test machine only.
. "$PSScriptRoot\licensea.ps1"
$notice = '^Your license covers up to v'
# Presses a button in Settings or in the notice, where Windows does not list the
# messages, and reads the message from pictures.
function Told($press, $rx, $shot) { Click $press 'Button'; $script:pressed = Get-Date; Toast $rx $shot { ((Get-Date) - $script:pressed).TotalSeconds -gt 6 } 14 }

try {
python $helper text $data; Check 'a project to export made' ($LASTEXITCODE -eq 0)
if (-not (LicenseStart)) { return }

# ---------- The key this device already holds (#234) ----------
# Offline for 40 days: the app runs as free and keeps the key. Its only place is taken by this device.
ServerOff; Start-With 40 300
Check 'offline for 40 days: free, with the key still in its file' ((Stored).key -eq 'own' -and (Billing '60-offline') -eq 'free'); Leave
ServerOn; Answers @{ validate = 'valid'; activate = 'full' }
[void](Open-Export '60-export'); Click '^Remove watermark$' 'Button'; Enter-Key '60-key'; [void](WaitAsked 'validate' 10); Start-Sleep 5; Shot '60-entered'; Dump '60-entered'; Say "asked: $(Actions)"
Check 'the own key is checked, and no second place is asked for (#234)' ((Actions) -eq 'validate:valid')
$s = Stored; Check 'the own key is active again in its old place (#234)' ($s.activation -eq 'dc-activation-1' -and $s.checkedMinutesAgo -lt 5 -and (Export-Note '60-active' 5) -eq 'none')

# ---------- Deactivate without a connection (#234) ----------
Start-With 1 300; Check 'before: the license is active' ((Billing '61-before') -eq 'active')
ServerOff; $told = Told '^Deactivate$' 'License (not )?deactivated' '61-offline'; $s = Stored
Check 'offline: a message says that the license is not deactivated (#234)' ($told -match 'Licensenotdeactivated')
Check 'offline: the license and its place are still in the file (#234)' ($s.key -eq 'own' -and $s.activation -eq 'dc-activation-1')
Check 'offline: Settings still shows it as active (#234)' ([bool](Find '^Deactivate$' 'Button'))
# From a new start: a new message takes the place of the one before, so the same one twice looks like one.
ServerOn; Start-With 1 300 @{ deactivate = 'busy' }; [void](Billing '61-again')
$told = Told '^Deactivate$' 'License (not )?deactivated' '61-busy'; $s = Stored
Check 'server error: the same, the license stays (#234)' ((Actions) -match 'deactivate:busy' -and $told -match 'Licensenotdeactivated' -and $s.key -eq 'own')
Answers; Start-Sleep 5; $told = Told '^Deactivate$' 'License deactivated' '61-online'; $s = Stored; $last = Asked | Select-Object -Last 1
Check 'online again: the server frees this place (#234)' ($last.action -eq 'deactivate' -and $last.activation -eq 'dc-activation-1')
Check 'online again: the license is gone here too, with a message (#234)' ($told -match 'Licensedeactivated' -and $told -notmatch 'not ?deactivated' -and $s.key -eq 'none' -and [bool](WaitFor '^Activate$' 5 'Button'))

# ---------- A version from after the year (#235) ----------
# The year ended 10 days ago and this version is 5 days old. Here the server
# still says "granted" with the past date, which every version of the app takes.
Start-With 1 -10 @{ end = -10 }; $id = (Proc).Id
Check 'uncovered: the notice shows after the start' ([bool](WaitFor $notice 20)); Shot '62-notice'; Dump '62-notice'
Click '^Keep using this version$' 'Button'; Start-Sleep 1
Check 'uncovered: the Export window speaks of the badge' ((Open-Export '62-export') -eq 'badge')
Check 'uncovered: the exported picture has the badge' ((Export-To 'uncovered.png') -eq 'badge')
[void](Open-Export '62-again'); Click '^Remove watermark$' 'Button'
Check 'Remove watermark opens the notice (#235)' ([bool](WaitFor $notice 8)); Shot '62-remove'; Dump '62-remove'
Click '^Keep using this version$' 'Button'; Check 'after the notice the Export window is back (#235)' ((Export-Note '62-back') -eq 'badge'); Leave
# Another license, or the same one renewed, without a restart.
[void](Billing '62-billing'); Click '^Deactivate$' 'Button'; $s = WaitStored 'none'; Leave
Answers @{ activate = 'valid'; end = 365 }; [void](Open-Export '62-free'); Click '^Remove watermark$' 'Button'; Enter-Key '62-key'; [void](WaitAsked 'activate'); $s = WaitStored 'own'
Check 'the renewed license is active' ($s.key -eq 'own' -and $s.endDays -gt 364)
Check 'the badge goes at once from the Export window, without a restart (#235)' ((Export-Note '62-renewed') -eq 'none' -and (Proc).Id -eq $id)
Check 'the exported picture has no badge, without a restart (#235)' ((Export-To 'renewed.png') -eq 'clean' -and (Proc).Id -eq $id)

# ---------- Refresh in the notice: each result its own message (#235) ----------
# Here the server answers as Polar does: the key has expired.
Start-With 1 -10 @{ validate = 'ended' }; $id = (Proc).Id
Check 'ended: the notice shows after the start' ([bool](WaitFor $notice 20)); $any = 'Still outside|License refreshed|not active|reach license'
$told = Told 'already renewed' $any '63-ended'; $s = Stored
Check 'not renewed yet: says so, the notice and the license stay (#235)' ($told -match 'Stilloutside' -and $s.key -eq 'own' -and [bool](Find $notice))
Click '^Keep using this version$' 'Button'; [void](Open-Export '63-export'); Click '^Remove watermark$' 'Button'; [void](WaitFor $notice 8)
ServerOff; $told = Told 'already renewed' $any '63-offline'; $s = Stored
Check 'offline: says that the server is out of reach, the notice and the license stay (#235)' ($told -match 'reachlicense' -and $s.key -eq 'own' -and [bool](Find $notice))
ServerOn; Answers @{ end = 365 }; Start-Sleep 5
# Only this text: the message of before stays until it is closed, and would be found first.
$told = Told 'already renewed' 'License refreshed' '63-renewed'; $s = Stored
Check 'renewed: says that the license is refreshed, and the notice closes (#235)' ($told -match 'Licenserefreshed' -and $s.endDays -gt 364 -and -not (Find $notice))
Check 'renewed: the Export window is back without the badge, without a restart (#235)' ((Export-Note '63-back') -eq 'none' -and (Proc).Id -eq $id)

# The same two with "granted" and the past date first, which every version of the app takes.
Start-With 1 -10 @{ end = -10 }; [void](WaitFor $notice 20); Answers @{ end = 365 }
$told = Told 'already renewed' $any '64-renewed'; $s = Stored
Check 'renewed, at the first try: the message, and the notice closes (#235)' ($told -match 'Licenserefreshed' -and $s.endDays -gt 364 -and -not (Find $notice))
Check 'renewed, at the first try: no badge in the Export window, without a restart (#235)' ((Open-Export '64-export') -eq 'none')

Start-With 1 -10 @{ end = -10 }; [void](WaitFor $notice 20); Answers @{ validate = 'revoked' }
$told = Told 'already renewed' $any '64-revoked'; $s = Stored
Check 'revoked: says that the license is not active, not that it is refreshed (#235)' ((Actions) -match 'validate:revoked' -and $told -match 'notactive' -and $told -notmatch 'refreshed')
Check 'revoked: the license is removed' ($s.key -eq 'none')
} catch { Say "stopped: $_ $($_.InvocationInfo.PositionMessage)"; Check 'the part ran to its end' $false } finally { LicenseEnd }
