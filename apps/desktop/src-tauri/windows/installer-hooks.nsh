; NSIS hooks for the Backstage installer (tauri.conf.json bundle.windows.nsis.installerHooks).
;
; The uninstaller's icon. Tauri's NSIS template sets only the installer's icon
; (MUI_ICON) in this CLI version, so uninstall.exe kept the stock NSIS icon.
; This file is included before the template's MUI pages, so the define takes
; effect for MUI_UNPAGE_*. ${__FILEDIR__} is this file's folder
; (src-tauri\windows), so the path does not depend on where makensis runs.
!ifndef MUI_UNICON
  !define MUI_UNICON "${__FILEDIR__}\..\icons\icon.ico"
!endif
