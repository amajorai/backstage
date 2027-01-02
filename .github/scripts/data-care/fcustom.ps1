# The custom endpoint can be removed, and an empty address cannot be saved (#330).
. "$PSScriptRoot\f-ai.ps1"
$folder = 'C:\data-care\custom'; $url = 'http://localhost:8099/v1'; [void](Serve 'clouds' 'C:\data-care\clouds'); [void](Serve 'provider' $folder 8099)
$keyfile = 'ai_provider_key_custom'; $permit = 'ai_custom_endpoint_origin'
function Address { (Setting 'ai_settings').endpoints.custom.baseUrl }

Launch; Tab 'AI'; $asked = Save-Provider 'Custom endpoint' 'Base URL' $url 'dc-made-up-custom-key'; $badge = Badge-Of 'Custom endpoint'; $address = Address; Shot '330-connected'; Dump '330-connected'
Check "#330 before: the custom endpoint is $badge; address $address, key file and permission file are there" ($badge -eq 'Connected' -and $address -eq $url -and (Saved $keyfile) -and (Saved $permit) -and $asked)

# ---------- An empty address ----------
Open-Key 'Custom endpoint'; $before = (Can-Press 'Save') -and (Can-Press 'Test'); Fill 'Base URL' ''; $save = Can-Press 'Save'; $test = Can-Press 'Test'; Shot '330-custom-empty'
Check '#330 custom endpoint: with its address Save and Test can be pressed, with an empty one they cannot' ($before -and -not $save -and -not $test)
Keys '{ESC}'; Start-Sleep 1; $address = Address; Check "#330 after that the address is still $address, and the row says $(Badge-Of 'Custom endpoint')" ($address -eq $url)
CloseApp; Launch; Tab 'AI'
foreach ($p in @(@('Azure OpenAI', 'Resource name', 'dc-studio-1', 'azure'), @('Amazon Bedrock', 'Region', 'us-east-1', 'bedrock'))) {
  [void](Save-Provider $p[0] $p[1] $p[2] "dc-made-up-$($p[3])-key"); Open-Key $p[0]; Fill 'API key' 'dc-made-up-second-key'; $before = Can-Press 'Save'
  Fill $p[1] ''; $save = Can-Press 'Save'; Shot "330-$($p[3])-empty"
  Check "#330 $($p[0]): Save can be pressed with the $($p[1]), and not when it is empty" ($before -and -not $save); Keys '{ESC}'; Start-Sleep 1
}

# ---------- Remove ----------
CloseApp; Launch; Tab 'AI'; $there = [bool](WaitFor '^Remove Custom endpoint$' 10 'Button'); Check '#330 the row has a button Remove Custom endpoint' $there
Click '^Remove Custom endpoint$' 'Button'; [void](Until { -not (Saved $keyfile) -and -not (Saved $permit) } 15); Start-Sleep 2; $badge = Badge-Of 'Custom endpoint'; $address = Address; Shot '330-removed'; Dump '330-removed'
Check "#330 Remove: the key file is gone ($(-not (Saved $keyfile))), the permission file is gone ($(-not (Saved $permit))), the address is gone ('$address')" (-not (Saved $keyfile) -and -not (Saved $permit) -and -not $address)
Check "#330 Remove: the row says $badge and has no Remove button" ($badge -eq 'Not set up' -and -not (Find '^Remove Custom endpoint$' 'Button'))
$others = (Saved 'ai_provider_key_azure') -and (Saved 'ai_provider_key_bedrock'); Check '#330 Remove: the keys of Azure and Bedrock are still there' $others
CloseApp; Launch; Tab 'AI'; $badge = Badge-Of 'Custom endpoint'; $address = Address; Shot '330-removed-restarted'
Check "#330 after a restart it is still $badge, address '$address'" ($badge -eq 'Not set up' -and -not $address)
Open-Key 'Custom endpoint'; $holds = Value-Of (Find '^Base URL' 'Edit'); Shot '330-again'; Check "#330 its dialog starts with an empty address ('$holds')" ((Dialog 'Custom endpoint') -and -not $holds); Keys '{ESC}'; Start-Sleep 1
$asked = Save-Provider 'Custom endpoint' 'Base URL' $url ''; Check "#330 adding it again asks for the permission again: $asked" ([bool]$asked)
CloseApp
