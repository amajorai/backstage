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

; The setup exe's Company in Explorer (version info CompanyName). Tauri's
; template writes ProductName, FileDescription, LegalCopyright and the
; versions, but not CompanyName, so Explorer showed no publisher for the
; installer. Keep it equal to bundle.publisher in tauri.conf.json (the
; Windows bundle test checks that).
VIAddVersionKey "CompanyName" "A Major Pte. Ltd."

; Windows keeps icons in its shell icon cache by file path, so after an
; upgrade Explorer can go on drawing the old uninstall.exe icon at 36 and
; 48 px. SHChangeNotify(SHCNE_ASSOCCHANGED) tells the shell to refresh its
; icons, the same call installers make after they change file icons.
!macro NSIS_HOOK_POSTINSTALL
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0x0000, p 0, p 0)'
!macroend

; Light or dark, with the matching art (installer-sidebar*.bmp) at the size it
; has on the page. MUI's .onGUIInit unpacks bundle.windows.nsis.sidebarImage and then
; calls this function. Only the UI runs .onGUIInit, so /S installs skip it.
!include "${__FILEDIR__}\installer-theme.nsh"
!ifndef MUI_CUSTOMFUNCTION_GUIINIT
  !define MUI_CUSTOMFUNCTION_GUIINIT BackstageTheme
!endif
