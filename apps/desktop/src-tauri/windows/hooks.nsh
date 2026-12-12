; Crit was called Rift. Installing Crit removes a Rift install, and leaves what the player recorded:
; Crit takes Rift's folders over the first time it starts (src/renamed.rs).
!macro NSIS_HOOK_POSTINSTALL
  ReadRegStr $R0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Rift" "UninstallString"
  ReadRegStr $R1 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Rift" "InstallLocation"
  ${If} $R0 != ""
  ${AndIf} $R1 != ""
    ; The folder is stored in quotes, and `_?=` takes it bare.
    StrCpy $R2 $R1 1
    ${If} $R2 == '"'
      StrCpy $R1 $R1 -1 1
    ${EndIf}
    ; `_?=` runs the uninstaller where it is, so this waits until Rift is gone.
    ExecWait '$R0 /S _?=$R1'
    Delete "$R1\uninstall.exe"
    RMDir "$R1"
  ${EndIf}
!macroend
