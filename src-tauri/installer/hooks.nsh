; Désinstallation : retire la déclaration d'Explore comme navigateur (écrite par Réglages → Navigateur par défaut).
!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegKey HKCU "Software\Clients\StartMenuInternet\Explore"
  DeleteRegKey HKCU "Software\Classes\ExploreHTML"
  DeleteRegValue HKCU "Software\RegisteredApplications" "Explore"
!macroend
