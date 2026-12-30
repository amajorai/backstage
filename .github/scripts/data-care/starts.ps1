# The setup of the library database once stopped in half of the first starts on
# a Mac (#252), so one start proves little: 20 first starts, each with no data.
# Dot-sourced by data-care-windows.ps1.
$look = @'
import sqlite3, sys
db = sqlite3.connect(sys.argv[1])
version = db.execute("pragma user_version").fetchone()[0]
print("tables", db.execute("select count(*) from sqlite_master where type = 'table'").fetchone()[0], "version", version)
db.execute("select count(*) from thumbnails, recordings").fetchone()
sys.exit(version < 10)
'@
Set-Content 'C:\data-care\look.py' $look
$whole = 0
foreach ($n in 1..20) {
  Get-Process backstage -EA SilentlyContinue | Stop-Process -Force; Start-Sleep 2
  Remove-Item $data, $cache -Recurse -Force -EA SilentlyContinue
  if (Test-Path "$data\gallery.db") { Check "first start $n has no data before it" $false; continue }
  Start-Process $app
  foreach ($i in 1..30) { if (Test-Path "$data\gallery.db") { break }; Start-Sleep 1 }
  Start-Sleep 7
  $text = python 'C:\data-care\look.py' "$data\gallery.db" 2>&1; $ok = $LASTEXITCODE -eq 0; if ($ok) { $whole++ }
  Say "first start ${n}: $($text -join ' ')"; Check "first start $n makes the whole library database (#252)" $ok
}
Say "$whole of 20 first starts made the whole library database"; Shot 'starts'
CloseApp
