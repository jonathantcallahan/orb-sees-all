; Mochi was called Demian, and Windows keys an install by the app's name: the update that brought the
; new name installed Mochi in a folder of its own and left Demian's in place, with its shortcuts and
; its entry in Installed apps. Once Mochi is installed, this takes that old install away. The data
; both used (in the app's identifier's folders) is left alone: Mochi reads it.
!macro NSIS_HOOK_POSTINSTALL
  ReadRegStr $R0 SHCTX "Software\${MANUFACTURER}\Demian" ""
  ${If} $R0 == ""
    StrCpy $R0 "$LOCALAPPDATA\Demian"
  ${EndIf}
  ${If} $R0 != $INSTDIR
  ${AndIf} ${FileExists} "$R0\${MAINBINARYNAME}.exe"
    ; Its shortcuts, only where they open the old program.
    !insertmacro IsShortcutTarget "$SMPROGRAMS\Demian.lnk" "$R0\${MAINBINARYNAME}.exe"
    Pop $0
    ${If} $0 = 1
      !insertmacro UnpinShortcut "$SMPROGRAMS\Demian.lnk"
      Delete "$SMPROGRAMS\Demian.lnk"
    ${EndIf}
    !insertmacro IsShortcutTarget "$SMPROGRAMS\Demian\Demian.lnk" "$R0\${MAINBINARYNAME}.exe"
    Pop $0
    ${If} $0 = 1
      !insertmacro UnpinShortcut "$SMPROGRAMS\Demian\Demian.lnk"
      Delete "$SMPROGRAMS\Demian\Demian.lnk"
      RMDir "$SMPROGRAMS\Demian"
    ${EndIf}
    !insertmacro IsShortcutTarget "$DESKTOP\Demian.lnk" "$R0\${MAINBINARYNAME}.exe"
    Pop $0
    ${If} $0 = 1
      !insertmacro UnpinShortcut "$DESKTOP\Demian.lnk"
      Delete "$DESKTOP\Demian.lnk"
    ${EndIf}
    ; Its program and uninstaller, then its folder if nothing else is in it. The old program may
    ; still be closing after the update started: then it goes at the next restart.
    Delete /REBOOTOK "$R0\${MAINBINARYNAME}.exe"
    Delete /REBOOTOK "$R0\uninstall.exe"
    RMDir /REBOOTOK "$R0"
  ${EndIf}
  ; Its entry in Installed apps, where it kept its folder, and starting with Windows under its name.
  DeleteRegKey SHCTX "Software\Microsoft\Windows\CurrentVersion\Uninstall\Demian"
  DeleteRegKey SHCTX "Software\${MANUFACTURER}\Demian"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Demian"
!macroend
