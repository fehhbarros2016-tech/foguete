!macro NSIS_HOOK_POSTINSTALL
  ; Driver de sensores assinado (PawnIO) - necessário pra temperatura da placa-mãe e fans
  IfFileExists "$INSTDIR\bin\PawnIO_setup.exe" 0 +2
    ExecWait '"$INSTDIR\bin\PawnIO_setup.exe" -install -silent'
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  ; devolve as fans pra placa e fecha o app
  nsExec::Exec 'taskkill /F /IM FogueteHw.exe'
  nsExec::Exec 'taskkill /F /IM PresentMon.exe'
  nsExec::Exec 'schtasks /Delete /TN Foguete /F'
!macroend
