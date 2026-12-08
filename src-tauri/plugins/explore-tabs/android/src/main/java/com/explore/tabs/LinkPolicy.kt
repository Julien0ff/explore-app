package com.explore.tabs

/** Règles pour les liens qu'une page confie au système (intent:, mailto:, applications). */
object LinkPolicy {
  /** FLAG_GRANT_READ/WRITE/PERSISTABLE/PREFIX_URI_PERMISSION : une page ne doit jamais donner accès à nos fichiers. */
  private const val GRANTS = 0x1 or 0x2 or 0x40 or 0x80

  /** Page de repli d'un lien intent: — seulement une adresse web (jamais javascript:, file:…). */
  fun fallbackAllowed(url: String?): Boolean =
    url != null && (url.startsWith("https://", ignoreCase = true) || url.startsWith("http://", ignoreCase = true))

  /** Ouvrir une autre application : seulement sur un lien touché, dans la page principale (pas une pub en iframe ni une redirection). */
  fun mayLaunch(hasGesture: Boolean, mainFrame: Boolean): Boolean = hasGesture && mainFrame

  fun stripGrants(flags: Int): Int = flags and GRANTS.inv()
}
