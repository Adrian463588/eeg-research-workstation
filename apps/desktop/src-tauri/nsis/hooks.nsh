!macro NSIS_HOOK_POSTINSTALL
  ${If} ${FileExists} "$INSTDIR\resources\python\python-runtime.tar.gz"
    DetailPrint "Installing offline Python 3.12 scientific runtime (MNE, SciPy, PyTorch, ONNX)..."
    Push $0
    Push $R8
    Push $R9
    nsExec::Exec '"$SYSDIR\cmd.exe" /d /s /c "(if exist "$INSTDIR\resources\python\runtime" rmdir /s /q "$INSTDIR\resources\python\runtime")"'
    Pop $0
    RMDir /r "$INSTDIR\resources\python\runtime"
    CreateDirectory "$INSTDIR\resources\python\runtime"
    ${If} ${FileExists} "$WINDIR\Sysnative\tar.exe"
      StrCpy $R9 "$WINDIR\Sysnative\tar.exe"
    ${Else}
      StrCpy $R9 "$SYSDIR\tar.exe"
    ${EndIf}
    nsExec::ExecToLog '"$R9" -xzf "$INSTDIR\resources\python\python-runtime.tar.gz" -C "$INSTDIR\resources\python\runtime"'
    Pop $0
    ${If} $0 != "0"
      DetailPrint "Failed to extract offline Python runtime (exit code $0)."
      Abort "Failed to install the offline Python scientific runtime (exit code $0). Verify free disk space in $INSTDIR and retry."
    ${EndIf}
    ${IfNot} ${FileExists} "$INSTDIR\resources\python\runtime\python.exe"
      Pop $R9
      Pop $R8
      Pop $0
      Abort "Offline Python runtime extraction completed without creating python.exe."
    ${EndIf}
    Delete "$INSTDIR\resources\python\python-runtime.tar.gz"
    ReadRegDWORD $0 SHCTX "${UNINSTKEY}" "EstimatedSize"
    IntOp $0 $0 + 850000
    IntFmt $0 "0x%08X" $0
    WriteRegDWORD SHCTX "${UNINSTKEY}" "EstimatedSize" "$0"
    Pop $R9
    Pop $R8
    Pop $0
  ${EndIf}
  SetOutPath "$INSTDIR"
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  DetailPrint "Removing offline Python 3.12 scientific runtime and bytecode caches..."
  Push $0
  nsExec::Exec '"$SYSDIR\cmd.exe" /d /s /c "(if exist "$INSTDIR\resources\python\runtime" rmdir /s /q "$INSTDIR\resources\python\runtime") & (if exist "$INSTDIR\resources\python\eeg_worker\__pycache__" rmdir /s /q "$INSTDIR\resources\python\eeg_worker\__pycache__")"'
  Pop $0
  Pop $0
  RMDir /r "$INSTDIR\resources\python\runtime"
  RMDir /r "$INSTDIR\resources\python\eeg_worker\__pycache__"
  Delete "$INSTDIR\resources\python\python-runtime.tar.gz"
!macroend
