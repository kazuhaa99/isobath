; Установщик оставляет свою копию для автообновления, а его в приложении нет.
; Незачем занимать лишние 115 МБ.
!macro customInstall
  Delete "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}"
  RMDir "$LOCALAPPDATA\isobath-updater"
!macroend
