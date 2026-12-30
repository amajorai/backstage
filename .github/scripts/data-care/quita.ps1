# Quitting right after an edit, and a settings file that a crash cut off:
# image tabs (#241), the video editor (#247), settings.json (#242).
. "$PSScriptRoot\savea.ps1"
$private = "$data\private\settings.json"

# "Keep Backstage in the tray" off: then the cross of the window really quits.
function CrossQuits { python -c "import json,sys; p=sys.argv[1]; s=json.load(open(p,encoding='utf-8')); s['capture']={**(s.get('capture') or {}),'keepInTray':False}; json.dump(s,open(p,'w',encoding='utf-8'))" $private }
# Closes the window and never kills the app: the seconds until it ended, or -1.
function Quit { $p = Proc; $t = Get-Date; [void]$p.CloseMainWindow(); $gone = $p.WaitForExit(20000); $s = [Math]::Round(((Get-Date) - $t).TotalSeconds, 1); Say "quit: ended=$gone after $s s"; if ($gone) { $s } else { Shot 'quit-hangs'; Get-Process backstage -EA SilentlyContinue | Stop-Process -Force; -1 } }
function Kept($id) { $f = "$data\recovery\$id.json"; if (Test-Path $f) { $n = @((Get-Content $f -Raw | ConvertFrom-Json).pages | ForEach-Object { $_.layers }).Count; Say "recovery copy of ${id}: $n layers"; $n } else { Say "no recovery copy of $id"; 0 } }

python $maker seed $data 1; Check 'projects made' ($LASTEXITCODE -eq 0); CrossQuits

# ---------- 1. Image tabs (#241) ----------
$old = Sha 'sv-orig'
Launch
$first = $null
foreach ($name in 'SV Orig', 'SV Hist') {
  OpenTile $name; Check "$name opens" ([bool](WaitFor "$name Box$" 30 'Button')); Start-Sleep 2
  Keys 'r'; if (-not $first) { $first = Get-Date }; Start-Sleep 1; Shot "1-edit-$($name -replace ' ')"
  if ($name -eq 'SV Orig') { ClickEl (Find '^Home' 'TabItem'); Start-Sleep 1 }
}
$s = Quit; $age = ((Get-Date) - $first).TotalSeconds; Say "first edit was $([int]$age) s before the end"
Check 'image: the test quit before the copy of each minute' ($age -lt 58)
Check 'image: the app ends by itself in a few seconds' ($s -ge 0 -and $s -lt 9)
Check 'image: each unsaved tab has a recovery copy with the new layer' ((Kept 'sv-orig') -eq 3 -and (Kept 'sv-hist') -eq 3)
Check 'image: the project itself is not changed by the quit (sha256)' ((Sha 'sv-orig') -eq $old)
Launch; OpenTile 'SV Orig'; $offer = WaitFor '^Recover Unsaved Work\?$' 20; Shot '1-offer'
Check 'image: the next start offers the unsaved work' ([bool]$offer)
if ($offer) { Click '^Recover$' 'Button'; Start-Sleep 3; Shot '1-recovered'; $saved = Save 'sv-orig'; $disk = OnDisk 'sv-orig'; Check 'image: recovered and saved, the new layer is on the disk' ($saved -and $disk.whole -and @($disk.names).Count -eq 3) }
CloseApp

# ---------- 2. Video editor (#247) ----------
python $helper video $data; Check 'video tools and a video made' ($LASTEXITCODE -eq 0); CrossQuits
Launch; Click '^Open DC Video in the video editor$' 'Button' 30
Check 'video: it opens with its titles' ([bool](WaitFor '^Title "DC Two"' 40)); Start-Sleep 3
$before = Edit; Click '^Title "DC Two"' 'Button'; Start-Sleep 1; Front; $p = Proc
[Windows.Forms.SendKeys]::SendWait('{DELETE}'); Start-Sleep -Milliseconds 150; $s = Quit; $after = Edit
$had = @($before.lanes | ForEach-Object { $_ } | ForEach-Object id); $has = @($after.lanes | ForEach-Object { $_ } | ForEach-Object id); Say "titles on disk before: $($had -join ', '); after: $($has -join ', ')"
Check 'video: the app ends by itself in a few seconds' ($s -ge 0 -and $s -lt 9)
Check 'video: a title deleted right before the quit is deleted on the disk' ($had -contains 'DC Two' -and $has -notcontains 'DC Two' -and $has -contains 'DC One')
Launch; Click '^Open DC Video in the video editor$' 'Button' 30; $one = WaitFor '^Title "DC One"' 40; Start-Sleep 2; Shot '2-reopened'
Check 'video: after the restart the editor shows the edit' ($one -and -not (Find '^Title "DC Two"')); CloseApp

# ---------- 3. A settings file that is cut off (#242) ----------
Launch; CloseApp
$file = "$data\settings.json"; $good = [IO.File]::ReadAllBytes($file)
function Settings { try { Get-Content $file -Raw | ConvertFrom-Json -EA Stop } catch { $null } }
$was = Settings; Check 'settings: usage data is off and the first setup is done' ($was.analytics_enabled -eq $false -and $was.onboarding_completed -eq $true -and (Marked 'settings.json'))
foreach ($kind in 'cut off in the middle', 'empty', 'zeros') {
  [IO.File]::WriteAllBytes($file, $good)
  $bad = switch ($kind) { 'empty' { [byte[]]@() } 'zeros' { New-Object byte[] $good.Length } default { [byte[]]$good[0..([int]($good.Length / 2))] } }
  [IO.File]::WriteAllBytes($file, $bad); Say "settings.json $kind`: $($good.Length) to $($bad.Length) bytes"
  Launch; $setup = [bool](Find 'Skip setup'); Shot "3-$($kind -replace ' ')"; $tile = [bool](Find '^DC Alpha$' 'Image'); CloseApp; $now = Settings
  Check "settings ${kind}: no first setup, the library shows" (-not $setup -and $tile)
  Check "settings ${kind}: usage data is still off and the other settings are back" ($now.analytics_enabled -eq $false -and $now.onboarding_completed -eq $true -and (Marked 'settings.json'))
}
