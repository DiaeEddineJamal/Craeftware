; An installation from before the app was called Craeftware (DECISIONS.md D215) is updated where it is.
;
; Tauri's installer finds the app by its name: its folder, its line in Windows' list of apps, its shortcuts. Under
; the new name alone it would install a second copy and leave the old shortcuts opening the old one. So the old
; folder is used, the old shortcuts take the new name, and the old line leaves the list.
;
; The program was frescokit.exe (D218): it is stopped first, its shortcuts are made again for craeftware.exe, and it
; goes. The projects, settings and sign-ins are elsewhere: the app itself moves them (src/old_names.rs).
;
; This file is read before the installer's own names (PRODUCTNAME, UNINSTKEY) are set, so they are written out.

!define OLD_NAME "FrescoKit"
!define NEW_NAME "Craeftware"
!define APPS_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall"

!macro UseOldFolder
  ; Not when a folder was asked for (/D=), nor when Craeftware is installed already
  ReadRegStr $R0 HKCU "${APPS_KEY}\${NEW_NAME}" "UninstallString"
  ${If} $R0 == ""
  ${AndIf} $INSTDIR == "$LOCALAPPDATA\${NEW_NAME}"
    ; "C:\...\uninstall.exe", with its quotes
    ReadRegStr $R0 HKCU "${APPS_KEY}\${OLD_NAME}" "UninstallString"
    StrCpy $R0 $R0 -1 1
    ${GetParent} $R0 $R0
    ${If} $R0 != ""
    ${AndIf} ${FileExists} "$R0\frescokit.exe"
      StrCpy $INSTDIR $R0
    ${EndIf}
  ${EndIf}
!macroend

; Before the first page, so that the folder page shows the folder that is used; an update from the app too
!define MUI_CUSTOMFUNCTION_GUIINIT OldFolderShown
Function OldFolderShown
  !insertmacro UseOldFolder
FunctionEnd

!macro NSIS_HOOK_PREINSTALL
  !insertmacro CheckIfAppIsRunning "frescokit.exe" "${OLD_NAME}"
  ; A silent install shows no page
  ${If} ${Silent}
    StrCpy $R1 $INSTDIR
    !insertmacro UseOldFolder
    ${If} $R1 != $INSTDIR
      SetOutPath $INSTDIR
      ; made empty a moment ago
      RMDir $R1
    ${EndIf}
  ${EndIf}
!macroend

; An old shortcut goes, and one with the new name opens the new program. One that opens something else stays.
!macro RenameShortcut folder
  !insertmacro IsShortcutTarget "${folder}\${OLD_NAME}.lnk" "$INSTDIR\frescokit.exe"
  Pop $R0
  ${If} $R0 = 1
    Delete "${folder}\${OLD_NAME}.lnk"
    CreateShortcut "${folder}\${NEW_NAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    !insertmacro SetLnkAppUserModelId "${folder}\${NEW_NAME}.lnk"
  ${EndIf}
!macroend

; Run by a person, not by the app updating itself: a mark, by which the app shows its onboarding once (D219,
; installationIn in apps/platform/server/home.ts)
!macro MarkInstallation
  ${If} $UpdateMode <> 1
    Delete "$INSTDIR\installed.txt"
    FileOpen $R0 "$INSTDIR\installed.txt" w
    FileWrite $R0 "Craeftware shows its onboarding once for each installation."
    FileClose $R0
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  ${If} $UpdateMode <> 1
    Delete "$INSTDIR\installed.txt"
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  !insertmacro MarkInstallation
  ReadRegStr $R0 HKCU "${APPS_KEY}\${OLD_NAME}" "UninstallString"
  ${If} $R0 == '"$INSTDIR\uninstall.exe"'
    !insertmacro RenameShortcut "$SMPROGRAMS"
    !insertmacro RenameShortcut "$DESKTOP"
    Delete "$INSTDIR\frescokit.exe"
    DeleteRegKey HKCU "${APPS_KEY}\${OLD_NAME}"
    ; where the old installer kept its folder and language
    DeleteRegKey HKCU "Software\frescokit\${OLD_NAME}"
    DeleteRegKey /ifempty HKCU "Software\frescokit"
    ; the program's icon changed: Windows draws it again (SHCNE_ASSOCCHANGED)
    System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  ${EndIf}
!macroend
