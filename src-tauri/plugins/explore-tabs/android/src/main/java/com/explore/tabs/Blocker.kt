package com.explore.tabs

import java.util.concurrent.atomic.AtomicLong

/**
 * Bloqueur de pubs du mobile : mêmes domaines que le bouclier du PC (liste reçue de Rust).
 * Un hôte est bloqué s'il est dans la liste, ou l'un de ses domaines parents. Appelé depuis les
 * fils de la WebView (shouldInterceptRequest) : la liste est remplacée d'un bloc, jamais modifiée.
 */
class Blocker {
  @Volatile private var enabled = false
  @Volatile private var domains: Set<String> = emptySet()
  /** Sites où l'utilisateur a coupé le bouclier (hôtes, sans « www. »). */
  @Volatile private var excepted: Set<String> = emptySet()
  private val count = AtomicLong()

  /** Requêtes bloquées depuis le lancement. */
  val blocked: Long get() = count.get()

  fun update(enabled: Boolean, domains: Collection<String>) {
    this.domains = domains.mapTo(HashSet(domains.size)) { it.lowercase() }
    this.enabled = enabled
  }

  fun exceptions(sites: Collection<String>) {
    excepted = sites.mapTo(HashSet(sites.size)) { it.trim().lowercase() }
  }

  /** Le bouclier est-il coupé pour une page de cet hôte ? */
  fun excepts(page: String?): Boolean {
    if (page.isNullOrEmpty()) return false
    val host = page.lowercase().removePrefix("www.")
    return excepted.any { host == it || host.endsWith(".$it") }
  }

  /** `page` : hôte de la page qui demande (null s'il n'est pas connu). */
  fun shouldBlock(host: String?, page: String? = null): Boolean {
    if (!enabled || host.isNullOrEmpty() || excepts(page)) return false
    val list = domains
    var candidate = host.trimEnd('.').lowercase()
    while (true) {
      if (candidate in list) {
        count.incrementAndGet()
        return true
      }
      val dot = candidate.indexOf('.')
      if (dot < 0) return false
      candidate = candidate.substring(dot + 1)
    }
  }
}
