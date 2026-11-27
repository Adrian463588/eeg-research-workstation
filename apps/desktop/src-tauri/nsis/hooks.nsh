!macro NSIS_HOOK_POSTINSTALL
  ${If} ${FileExists} "$INSTDIR\resources\python\python-runtime.tar.gz"
    DetailPrint "Installing offline Python 3.12 scientific runtime (MNE, SciPy, PyTorch, ONNX)..."
    RMDir /r "$INSTDIR\resources\python\runtime"
    CreateDirectory "$INSTDIR\resources\python\runtime"
    Push $R9
    ${If} ${FileExists} "$WINDIR\Sysnative\tar.exe"
      StrCpy $R9 "$WINDIR\Sysnative\tar.exe"
    ${Else}
      StrCpy $R9 "$SYSDIR\tar.exe"
    ${EndIf}
    nsExec::ExecToLog '"$R9" -xzf "$INSTDIR\resources\python\python-runtime.tar.gz" -C "$INSTDIR\resources\python\runtime"'
    Pop $0
    Pop $R9
    ${If} $0 != "0"
      DetailPrint "Failed to extract offline Python runtime (exit code $0)."
      Abort "Failed to install the offline Python scientific runtime (exit code $0). Verify free disk space in $INSTDIR and retry."
    ${EndIf}
    ${IfNot} ${FileExists} "$INSTDIR\resources\python\runtime\python.exe"
      Abort "Offline Python runtime extraction completed without creating python.exe."
    ${EndIf}
    Delete "$INSTDIR\resources\python\python-runtime.tar.gz"
  ${EndIf}
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  RMDir /r "$INSTDIR\resources\python\runtime"
  Delete "$INSTDIR\resources\python\python-runtime.tar.gz"
!macroend
