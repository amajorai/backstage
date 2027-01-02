# Ollama and LM Studio picked without a model (#329), and a saved model name
# that can be changed (#318), each over a restart. At the end a stand-in for
# Ollama on this machine is asked for the changed name.
. "$PSScriptRoot\f-ai.ps1"
[void](Serve 'clouds' 'C:\data-care\clouds')
No-Model 'LM Studio' 'LM\s*Studio' 'lmstudio' -Search
No-Model 'Ollama' 'Ollama' 'ollama' -Search
$folder = 'C:\data-care\ollama'; if (-not (Serve 'provider' $folder 11434)) { NotTested '#318 the changed name in a request' 'the stand-in for Ollama did not start'; return }
Launch; Auto-Rename 'DC Alpha'; $new = WaitFor '^DC Renamed Desk$' 40; Start-Sleep 2; Shot '318-used'; Dump '318-used'
Lines "$folder\log.txt" | ForEach-Object { Say "provider: $_" }; Copy-Item "$folder\log.txt" "$Out\318-provider-log.txt" -EA SilentlyContinue
Check '#318 the changed model name is the one that is asked for (dc-two-ollama), and its answer renames the project' ($new -and (Lines "$folder\log.txt" | Where-Object { $_ -match 'POST .*model=dc-two-ollama$' }) -and -not (Lines "$folder\log.txt" | Where-Object { $_ -match 'model=dc-one' }))
CloseApp
