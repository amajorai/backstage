; Setup in the colours of Windows: light, or dark when Windows apps are set to
; dark. Included by installer-hooks.nsh, before the template's MUI pages.
;
; NSIS has no dark mode of its own. MUI paints its pages white first, then the
; code here repaints them when Windows is dark. Every call into Windows below
; does nothing where that Windows version does not know it (for example no dark
; title bar before Windows 10 1809), so Setup still runs there. /S installs
; show no window and run none of this.

!include LogicLib.nsh
!include Util.nsh
!include WinMessages.nsh
!include nsDialogs.nsh

; Windows' own dark surface, a raised field on it, a thin line, and the text.
!define BACKSTAGE_DARK_PAGE "202020"
!define BACKSTAGE_DARK_FIELD "2B2B2B"
!define BACKSTAGE_DARK_LINE "3F3F46"
!define BACKSTAGE_DARK_TEXT "F4F4F5"
; The same for SendMessage, which takes blue, green, red.
!define BACKSTAGE_DARK_FIELD_BGR 0x2B2B2B
!define BACKSTAGE_DARK_LINE_BGR 0x463F3F
!define BACKSTAGE_DARK_TEXT_BGR 0xF5F4F4

; This folder. Kept here because the art is unpacked from inside a macro.
!define BACKSTAGE_ART_DIR "${__FILEDIR__}"

; 1 while Setup is dark, else 0.
Var BackstageDark

; The art of the welcome and finish pages, one drawing for every size its place
; has on the page (scripts/windows-icons/installer-art.mjs explains the sizes).
; DO is a macro that takes the end of the file name, the width and the height.
!macro BackstageEachArt DO
  !insertmacro ${DO} "" 164 314
  !insertmacro ${DO} "-191x386" 191 386
  !insertmacro ${DO} "-218x386" 218 386
  !insertmacro ${DO} "-245x458" 245 458
  !insertmacro ${DO} "-245x483" 245 483
  !insertmacro ${DO} "-273x555" 273 555
  !insertmacro ${DO} "-300x579" 300 579
  !insertmacro ${DO} "-327x603" 327 603
  !insertmacro ${DO} "-327x627" 327 627
!macroend

; Keeps this art in $3 when it is nearer to the place, $0 x $1 pixels, than the
; best one so far, which is $2 pixels off.
!macro BackstageNearerArt FILE W H
  IntOp $4 $0 - ${W}
  ${If} $4 < 0
    IntOp $4 0 - $4
  ${EndIf}
  IntOp $5 $1 - ${H}
  ${If} $5 < 0
    IntOp $5 0 - $5
  ${EndIf}
  IntOp $4 $4 + $5
  ${If} $4 < $2
    StrCpy $2 $4
    StrCpy $3 "art${FILE}"
  ${EndIf}
!macroend

; Unpacks the art in $3 over the light 100% copy that MUI unpacked.
!macro BackstageUnpackArt FILE W H
  ${If} $3 == "art${FILE}"
    ${If} $BackstageDark = 1
      File "/oname=$PLUGINSDIR\modern-wizard.bmp" "${BACKSTAGE_ART_DIR}\installer-sidebar-dark${FILE}.bmp"
    ${Else}
      File "/oname=$PLUGINSDIR\modern-wizard.bmp" "${BACKSTAGE_ART_DIR}\installer-sidebar${FILE}.bmp"
    ${EndIf}
  ${EndIf}
!macroend

; Called once, when Setup's window exists and is not on screen yet.
Function BackstageTheme
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  Push $5

  ; Settings, Personalization, Colors, "Choose your default app mode". No such
  ; value means light. High contrast has its own colours: leave those alone.
  StrCpy $BackstageDark 0
  ReadRegDWORD $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Themes\Personalize" "AppsUseLightTheme"
  ClearErrors
  ${If} $0 == "0"
  ${AndIfNot} ${IsHighContrastModeActive}
    StrCpy $BackstageDark 1
  ${EndIf}

  ; The art's place is 109 x 193 dialog units (MUI's Welcome.nsh). Windows
  ; says how many pixels that is here. At a scale without its own drawing MUI
  ; stretches the nearest one.
  System::Call "*(i 0, i 0, i 109, i 193) p .r2"
  System::Call "user32::MapDialogRect(p $HWNDPARENT, p r2)"
  System::Call "*$2(i, i, i .r0, i .r1)"
  System::Free $2
  StrCpy $2 0x7FFFFFFF
  !insertmacro BackstageEachArt BackstageNearerArt
  !insertmacro BackstageEachArt BackstageUnpackArt

  ${If} $BackstageDark = 1
    ; Dark title bar: DWMWA_USE_IMMERSIVE_DARK_MODE is 20, and was 19 before
    ; Windows 10 2004.
    System::Call "dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 20, *i 1, i 4) i .r0"
    ${If} $0 <> 0
      System::Call "dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 19, *i 1, i 4) i .r0"
    ${EndIf}
    ; The header, the lines and the buttons below the pages.
    Push $HWNDPARENT
    Call BackstageDarkDialog
  ${EndIf}

  Pop $5
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

; Repaints a dialog and the controls in it. Takes the dialog from the stack.
Function BackstageDarkDialog
  Exch $R0 ; the dialog
  Push $R1 ; a control in it
  Push $R2 ; its class
  Push $R3 ; its style

  SetCtlColors $R0 "${BACKSTAGE_DARK_TEXT}" "${BACKSTAGE_DARK_PAGE}"
  StrCpy $R1 0
  ${Do}
    FindWindow $R1 "" "" $R0 $R1
    ${If} $R1 = 0
      ${ExitDo}
    ${EndIf}
    System::Call "user32::GetClassName(p $R1, t .R2, i ${NSIS_MAX_STRLEN})"
    System::Call "user32::GetWindowLong(p $R1, i ${GWL_STYLE}) i .R3"

    ${If} $R2 == "Static"
      IntOp $R2 $R3 & 0x1F ; SS_TYPEMASK
      ${If} $R2 = ${SS_ETCHEDHORZ}
        ; Windows draws an etched line half white. As a plain label it is
        ; filled with one colour.
        IntOp $R3 $R3 - ${SS_ETCHEDHORZ}
        System::Call "user32::SetWindowLong(p $R1, i ${GWL_STYLE}, i $R3)"
        SetCtlColors $R1 "" "${BACKSTAGE_DARK_LINE}"
      ${Else}
        SetCtlColors $R1 "${BACKSTAGE_DARK_TEXT}" "${BACKSTAGE_DARK_PAGE}"
      ${EndIf}

    ${ElseIf} $R2 == "Button"
      SetCtlColors $R1 "${BACKSTAGE_DARK_TEXT}" "${BACKSTAGE_DARK_PAGE}"
      IntOp $R2 $R3 & ${BS_TYPEMASK}
      ${If} $R2 = ${BS_GROUPBOX}
        ; The frame around the folder field has black text in every Windows
        ; theme. The page's own text says what the field is for.
        ShowWindow $R1 ${SW_HIDE}
      ${ElseIf} $R2 >= ${BS_CHECKBOX}
        ; Check boxes and radio buttons ignore SetCtlColors while they have a
        ; Windows theme (NSIS bug #443, see MUI's Finish.nsh).
        IntOp $R3 $R3 | ${BS_FLAT}
        System::Call "user32::SetWindowLong(p $R1, i ${GWL_STYLE}, i $R3)"
        System::Call 'uxtheme::SetWindowTheme(p $R1, w " ", w " ")'
      ${Else}
        System::Call 'uxtheme::SetWindowTheme(p $R1, w "DarkMode_Explorer", p 0)'
      ${EndIf}

    ${ElseIf} $R2 == "Edit"
      SetCtlColors $R1 "${BACKSTAGE_DARK_TEXT}" "${BACKSTAGE_DARK_FIELD}"
      System::Call 'uxtheme::SetWindowTheme(p $R1, w "DarkMode_CFD", p 0)'

    ${ElseIf} $R2 == "msctls_progress32"
      ; The bar takes its own colours only without a Windows theme.
      IntOp $R3 $R3 | 1 ; PBS_SMOOTH
      System::Call "user32::SetWindowLong(p $R1, i ${GWL_STYLE}, i $R3)"
      System::Call 'uxtheme::SetWindowTheme(p $R1, w " ", w " ")'
      SendMessage $R1 ${PBM_SETBARCOLOR} 0 ${BACKSTAGE_DARK_TEXT_BGR}
      SendMessage $R1 ${PBM_SETBKCOLOR} 0 ${BACKSTAGE_DARK_LINE_BGR}

    ${ElseIf} $R2 == "SysListView32"
      ; The list behind "Show details".
      System::Call 'uxtheme::SetWindowTheme(p $R1, w "DarkMode_Explorer", p 0)'
      SendMessage $R1 0x1001 0 ${BACKSTAGE_DARK_FIELD_BGR} ; LVM_SETBKCOLOR
      SendMessage $R1 0x1026 0 ${BACKSTAGE_DARK_FIELD_BGR} ; LVM_SETTEXTBKCOLOR
      SendMessage $R1 0x1024 0 ${BACKSTAGE_DARK_TEXT_BGR} ; LVM_SETTEXTCOLOR
    ${EndIf}
  ${Loop}

  Pop $R3
  Pop $R2
  Pop $R1
  Pop $R0
FunctionEnd

; Repaints the page that is about to show. NSIS closes the page before it only
; after that, so on the last page the first dialog in the window is still the
; one with the progress bar. All of them are painted.
Function BackstageDarkPage
  ${If} $BackstageDark = 1
    Push $0
    StrCpy $0 0
    ${Do}
      FindWindow $0 "#32770" "" $HWNDPARENT $0
      ${If} $0 = 0
        ${ExitDo}
      ${EndIf}
      Push $0
      Call BackstageDarkDialog
    ${Loop}
    Pop $0
  ${EndIf}
FunctionEnd

; MUI runs this macro at fixed points of every page. SHOW comes when all of the
; page's controls exist. The body is MUI's own (Pages.nsh) plus the call. The
; uninstaller has no art and stays as it is.
!macroundef MUI_PAGE_FUNCTION_CUSTOM
!macro MUI_PAGE_FUNCTION_CUSTOM TYPE
  !ifdef MUI_PAGE_CUSTOMFUNCTION_${TYPE}
    Call "${MUI_PAGE_CUSTOMFUNCTION_${TYPE}}"
    !undef MUI_PAGE_CUSTOMFUNCTION_${TYPE}
  !endif
  !ifndef __UNINSTALL__
    !if "${TYPE}" == "SHOW"
      Call BackstageDarkPage
    !endif
  !endif
!macroend

; The template's "Already installed" page is not a MUI page. Setting the focus
; is the last thing it does before it shows. The body is nsDialogs' own.
!macroundef __NSD_SetFocus
!macro __NSD_SetFocus HWND
  System::Call "user32::SetFocus(p${HWND})"
  !ifndef __UNINSTALL__
    Call BackstageDarkPage
  !endif
!macroend
