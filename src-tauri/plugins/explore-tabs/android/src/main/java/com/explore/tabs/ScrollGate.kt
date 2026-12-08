package com.explore.tabs

import kotlin.math.abs

data class ScrollEvent(val direction: String, val atTop: Boolean)

/**
 * Décide quand prévenir l'interface d'un défilement : après `step` px CSS dans le même sens,
 * ou tout de suite en revenant en haut de page. Quitter le haut de quelques pixels ne dit rien :
 * un tremblement ne fait pas clignoter l'îlot.
 */
class ScrollGate(private val step: Float) {
  private var sum = 0f
  private var atTop = true

  /** `y` : position verticale de la page ; `dy` : déplacement depuis le dernier appel (px CSS). */
  fun onScroll(y: Int, dy: Float): ScrollEvent? {
    val top = y <= 0
    if (top && !atTop) {
      atTop = true
      sum = 0f
      return ScrollEvent("up", true)
    }
    atTop = top
    if (dy == 0f) return null
    sum = if (sum == 0f || (dy > 0) == (sum > 0)) sum + dy else dy
    if (abs(sum) < step) return null
    val direction = if (sum > 0) "down" else "up"
    sum = 0f
    return ScrollEvent(direction, false)
  }
}
