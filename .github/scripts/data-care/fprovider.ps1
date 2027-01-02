# Azure and Amazon Bedrock both set up (#317): each request goes to the address
# of its own provider. The addresses lead to this machine, which writes down
# what was asked for; no AI service is ever reached.
. "$PSScriptRoot\f-ai.ps1"
$folder = 'C:\data-care\clouds'; if (-not (Serve 'clouds' $folder)) { NotTested '#317' 'the stand-in for the AI services did not start'; return }
function Asked { @(Lines "$folder\log.txt" | Where-Object { $_ -match ' asked ' } | ForEach-Object { ($_ -split ' asked ')[1] }) }
$right = 'bedrock-runtime.us-east-1.amazonaws.com'; $wrong = 'bedrock-runtime.dc-studio-1.amazonaws.com'; $azure = 'dc-studio-1.openai.azure.com'
curl.exe -s -m 10 "https://$wrong/dc" | Out-Null; Start-Sleep 1
Check "#317 before: the log sees who asks for the wrong address ($wrong)" ((Asked) -contains $wrong)
Remove-Item "$folder\log.txt"

Launch; Tab 'AI'
[void](Save-Provider 'Azure OpenAI' 'Resource name' 'dc-studio-1' 'dc-made-up-azure-key'); [void](Save-Provider 'Amazon Bedrock' 'Region' 'us-east-1' 'dc-made-up-bedrock-key')
$a = Badge-Of 'Azure OpenAI'; $b = Badge-Of 'Amazon Bedrock'; Shot '317-both'; $set = Setting 'ai_settings'
Check "#317 before: both are set up ($a, $b), Azure with dc-studio-1 and Bedrock with us-east-1" ($a -eq 'Connected' -and $b -eq 'Connected' -and $set.endpoints.azure.resourceName -eq 'dc-studio-1' -and $set.endpoints.bedrock.region -eq 'us-east-1')
if ($set.routing.text.providerId -ne 'bedrock') { Pick 'Text provider' 'Amazon Bedrock' }
$r = Route 'text'; $seen = Shown 'Text provider'; Shot '317-bedrock-picked'
Check "#317 before: Text uses a Bedrock model ($($r.modelId)), on the screen: $seen" ($r.providerId -eq 'bedrock' -and $r.modelId)

Auto-Rename 'DC Alpha'; [void](Until { (Asked).Count -ge 1 } 30); Start-Sleep 12; Shot '317-bedrock-asked'; Dump '317-bedrock-asked'
$hosts = Asked; Say "asked for: $($hosts -join ', ')"; Copy-Item "$folder\log.txt" "$Out\317-bedrock-log.txt" -EA SilentlyContinue
Check "#317 a Bedrock model asks Bedrock in its own region: $right, $(@($hosts | Where-Object { $_ -eq $right }).Count) times" ($hosts -contains $right)
Check "#317 never the address with the name of Azure in it ($wrong), and nobody else: $(($hosts | Sort-Object -Unique) -join ', ')" ($hosts.Count -gt 0 -and -not ($hosts | Where-Object { $_ -ne $right }))
CloseApp; Remove-Item "$folder\log.txt" -EA SilentlyContinue

Launch; Tab 'AI'; Pick 'Text provider' 'Azure OpenAI'; Type-Model 'Text provider' 'dc-deployment'; $r = Route 'text'; Shot '317-azure-picked'
Check '#317 before: Text uses the Azure deployment dc-deployment' ($r.providerId -eq 'azure' -and $r.modelId -eq 'dc-deployment')
Auto-Rename 'DC Alpha'; [void](Until { (Asked).Count -ge 1 } 30); Start-Sleep 8; Shot '317-azure-asked'; Dump '317-azure-asked'
$hosts = Asked; Say "asked for: $($hosts -join ', ')"; Copy-Item "$folder\log.txt" "$Out\317-azure-log.txt" -EA SilentlyContinue
Check "#317 Azure still asks its own address: $(($hosts | Sort-Object -Unique) -join ', ')" ($hosts.Count -gt 0 -and -not ($hosts | Where-Object { $_ -ne $azure }))
NotTested '#317 the answer of Amazon Bedrock' 'that needs a real account; seen is the address each request goes to'
CloseApp
