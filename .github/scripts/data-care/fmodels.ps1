# Azure and the custom endpoint picked without a model (#329), and a saved
# model name that can be changed (#318), each over a restart.
. "$PSScriptRoot\f-ai.ps1"
[void](Serve 'clouds' 'C:\data-care\clouds')
Launch; Tab 'AI'
[void](Save-Provider 'Azure OpenAI' 'Resource name' 'dc-studio-1' 'dc-made-up-azure-key'); [void](Save-Provider 'Custom endpoint' 'Base URL' 'http://localhost:8099/v1' '')
Shot '329-set-up'; CloseApp
No-Model 'Azure OpenAI' 'Azure' 'azure' -Images -Search
No-Model 'Custom endpoint' 'Custom' 'custom' -Search
