# The upscaler (45 MB) on a slow connection (#315): it used to get 120 seconds.
. "$PSScriptRoot\f-ai.ps1"
$folder = 'C:\data-care\net'; $exe = "$data\upscaler\realesrgan-ncnn-vulkan.exe"
if (-not (Serve 'slow' $folder 240000)) { NotTested '#315' 'the stand-in for github.com did not start'; return }
function Upscaled($file) { Menu 'DC Alpha' 'Export'; [void](WaitFor '^Export Image$' 20); Start-Sleep 2; Click '^PNG$'; Click '^AI Upscale$'; [void](WaitFor '^2x$' 5); Click '^Export( \(\d+\))?$' 'Button'; Path $file }
New-Item -ItemType Directory -Force 'C:\data-care\made' | Out-Null; Launch; Check '#315 before: there is no upscaler on this machine' (-not (Test-Path $exe)); $old = (Lines "$folder\log.txt").Count; Upscaled 'C:\data-care\made\slow.png'
$began = Until { Lines "$folder\log.txt" | Select-Object -Skip $old | Where-Object { $_ -match 'open (release-assets|objects)' } } 60; $t = Get-Date; Start-Sleep 5
$says = Message 'Downloading upscaler' '315-slow-begin' 10; Check "#315 before: the download runs, no faster than 240 KB a second ($says)" ($began -and $says)
[void](Until { ((Get-Date) - $t).TotalSeconds -gt 130 -or (Test-Path $exe) } 140); $says = Message 'Downloading upscaler|Export failed' '315-slow-130' 5; $last = Lines "$folder\log.txt" | Select-Object -Last 1
Check "#315 after 130 seconds, past the old limit, it still goes on ($says; $last)" ($says -match 'Downloading' -and -not (Test-Path $exe))
$there = Until { (Test-Path $exe) -or (Find '^Export failed') } 240; $sec = [int]((Get-Date) - $t).TotalSeconds; Start-Sleep 3; Shot '315-slow-end'; Dump '315-slow-end'
Lines "$folder\log.txt" | ForEach-Object { Say "connection: $_" }; Copy-Item "$folder\log.txt" "$Out\315-slow-log.txt"
$size = (Get-Item $exe -EA SilentlyContinue).Length; Check "#315 the slow download finishes: the upscaler is there after $sec s, $size bytes" ((Test-Path $exe) -and $sec -gt 125 -and $size -gt 100000)
Get-Process realesrgan-ncnn-vulkan -EA SilentlyContinue | Stop-Process -Force; CloseApp
