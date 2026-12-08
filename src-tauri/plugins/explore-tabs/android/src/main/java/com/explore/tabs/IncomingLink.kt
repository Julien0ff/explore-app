package com.explore.tabs

/**
 * Lien reçu d'une autre app : adresse web ouverte par le système (Explore navigateur par défaut),
 * retour de connexion explore://, ou texte partagé (« Partager » → Explore).
 * Rend l'adresse ou le texte à ouvrir (un texte sans adresse devient une recherche), ou null.
 */
object IncomingLink {
  private const val VIEW = "android.intent.action.VIEW"
  private const val SEND = "android.intent.action.SEND"
  private const val MAX_TEXT = 500
  private val URL = Regex("""https?://[^\s<>"']+""")

  fun from(action: String?, data: String?, text: String?): String? = when (action) {
    VIEW -> data?.takeIf { it.startsWith("https://") || it.startsWith("http://") || it.startsWith("explore://") }
    SEND -> text?.let { shared ->
      URL.find(shared)?.value?.trimEnd('.', ',', ';', ':', '!', '?', ')')
        ?: shared.trim().take(MAX_TEXT).takeIf { it.isNotEmpty() }
    }
    else -> null
  }
}
