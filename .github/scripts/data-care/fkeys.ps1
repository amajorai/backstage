# Gemini pre-processing while the saved keys cannot be read (#332).
. "$PSScriptRoot\f-ai.ps1"
[void](Serve 'clouds' 'C:\data-care\clouds'); $key = 'gemini_api_key'; $who = "$env:USERDOMAIN\$env:USERNAME"; $title = 'Gemini Pre-processing'
function On { $v = (Setting 'bg_removal_gemini_enabled') -eq $true; $v }
# One start of the app with Settings > AI open: what is saved, and what the switch shows.
function Visit($shot) { Launch; Tab 'AI'; Start-Sleep 6; $script:shown = State-Of $title; Shot $shot; Dump $shot; $script:badge = Badge-Of 'Google Gemini'; CloseApp; $script:on = On }

Launch; Tab 'AI'; [void](Save-Provider 'Google Gemini' '' '' 'dc-made-up-gemini-key'); $s = Switch-Of $title; if ($s) { ClickEl $s }; Start-Sleep 2; $shown = State-Of $title; Shot '332-on'; CloseApp
Check "#332 before: a key is saved and $title is $shown" ((Saved $key) -and $shown -eq 'On' -and (On))

$hold = Lock "secure_storage\$key.enc"; try { Visit '332-locked' } finally { $hold.Dispose() }
Check "#332 the key file cannot be read: the row says '$badge', $title stays saved as on (switch: $shown)" ($on -and (Saved $key) -and $badge -ne 'Connected')
Visit '332-locked-after'; Check "#332 the key can be read again: '$badge', the switch is $shown" ($on -and $shown -eq 'On' -and $badge -eq 'Connected')

$master = (Get-FileHash "$vault\.mk" -EA SilentlyContinue).Hash; icacls $vault /deny "${who}:(OI)(CI)(RD)" | Out-Null
$blocked = $false; try { [void][IO.File]::ReadAllBytes("$vault\$key.enc") } catch { $blocked = $true }
try { Visit '332-denied' } finally { icacls $vault /remove:d $who /T | Out-Null }
Check "#332 no saved key can be read at all: $title stays saved as on (row '$badge', switch $shown)" ($blocked -and $on -and (Saved $key))
Visit '332-denied-after'; Check "#332 after that the key works as before: '$badge', the switch is $shown" ($on -and $shown -eq 'On' -and $badge -eq 'Connected' -and $master -eq (Get-FileHash "$vault\.mk" -EA SilentlyContinue).Hash)

Remove-Item "$vault\$key.enc"; Visit '332-gone'; Check "#332 control: with the key really gone it goes off (row '$badge', switch $shown)" (-not $on -and $badge -eq 'No key')
