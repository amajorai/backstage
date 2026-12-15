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

; The welcome and finish pages' sidebar art (bundle.windows.nsis.sidebarImage,
; installer-sidebar.bmp, 164x314). MUI stretches that one bitmap to the page's
; size, so at 125%, 150% or 200% display scale it would come out blocky. MUI's
; .onGUIInit unpacks it to $PLUGINSDIR\modern-wizard.bmp and then calls this
; function, which swaps in the copy drawn at the window's scale. Only the UI
; runs .onGUIInit, so /S installs skip it. On Windows without GetDpiForWindow
; (before 10 1607) the call yields no number and the 1x art stays.
!ifndef MUI_CUSTOMFUNCTION_GUIINIT
  !define MUI_CUSTOMFUNCTION_GUIINIT BackstageSidebarForScale
!endif

Function BackstageSidebarForScale
  Push $0
  System::Call "user32::GetDpiForWindow(p $HWNDPARENT) i .r0"
  ; 96 dpi is 100%. Halfway points pick the nearest drawn scale.
  IntCmp $0 168 sidebar200 0 sidebar200
  IntCmp $0 132 sidebar150 0 sidebar150
  IntCmp $0 108 sidebar125 0 sidebar125
  Goto done
  sidebar200:
    File "/oname=$PLUGINSDIR\modern-wizard.bmp" "${__FILEDIR__}\installer-sidebar-200.bmp"
    Goto done
  sidebar150:
    File "/oname=$PLUGINSDIR\modern-wizard.bmp" "${__FILEDIR__}\installer-sidebar-150.bmp"
    Goto done
  sidebar125:
    File "/oname=$PLUGINSDIR\modern-wizard.bmp" "${__FILEDIR__}\installer-sidebar-125.bmp"
  done:
  Pop $0
FunctionEnd
