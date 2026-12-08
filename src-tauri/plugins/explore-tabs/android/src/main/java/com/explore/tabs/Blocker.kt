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
  private val count = AtomicLong()

  /** Requêtes bloquées depuis le lancement. */
  val blocked: Long get() = count.get()

  fun update(enabled: Boolean, domains: Collection<String>) {
    this.domains = domains.mapTo(HashSet(domains.size)) { it.lowercase() }
    this.enabled = enabled
  }

  fun shouldBlock(host: String?): Boolean {
    if (!enabled || host.isNullOrEmpty()) return false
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
