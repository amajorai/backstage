# The download of the upscaler comes to a stand (#315): it is given up, with a message.
. "$PSScriptRoot\f-ai.ps1"
$folder = 'C:\data-care\net'; $exe = "$data\upscaler\realesrgan-ncnn-vulkan.exe"
if (-not (Serve 'still' $folder 6000000)) { NotTested '#315' 'the stand-in for github.com did not start'; return }
New-Item -ItemType Directory -Force 'C:\data-care\made' | Out-Null; Launch; Menu 'DC Alpha' 'Export'; [void](WaitFor '^Export Image$' 20); Start-Sleep 2; Click '^PNG$'; Click '^AI Upscale$'; [void](WaitFor '^2x$' 5); Click '^Export( \(\d+\))?$' 'Button'; Path 'C:\data-care\made\still.png'
$stands = Until { Lines "$folder\log.txt" | Where-Object { $_ -match ' still ' } } 90; $t = Get-Date; Start-Sleep 5; $says = Message 'Downloading upscaler' '315-still-begin' 10
Check "#315 before: nothing comes any more, the line stays open ($(Lines "$folder\log.txt" | Select-Object -Last 1)), the app waits: $says" ($stands -and $says)
Start-Sleep 20; $waits = [bool](Find 'Downloading upscaler'); Check '#315 a pause of 25 seconds is not enough to give up' $waits
$failed = WaitFor '^Export failed' 120; $sec = [int]((Get-Date) - $t).TotalSeconds; Start-Sleep 1; Shot '315-still-end'; Dump '315-still-end'; $why = (Lines "$Out\315-still-end.txt" | Where-Object { $_ -match 'Export failed|download|timed|upscaler' }) -join ' | '
Lines "$folder\log.txt" | ForEach-Object { Say "connection: $_" }; Copy-Item "$folder\log.txt" "$Out\315-still-log.txt"
Check "#315 it is given up $sec s after the last byte, with a message: $why" ($failed -and $sec -ge 40 -and $sec -le 90)
$left = @(Get-ChildItem "$data\upscaler" -Recurse -File -EA SilentlyContinue | ForEach-Object Name) -join ', '; Check "#315 no half upscaler is installed (files there: '$left')" (-not (Test-Path $exe))
CloseApp
