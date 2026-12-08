package com.explore.tabs

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ScrollGateTest {
  @Test
  fun `quitter le haut de quelques pixels ne prévient pas`() {
    val gate = ScrollGate(24f)
    assertNull(gate.onScroll(3, 3f))
    assertNull(gate.onScroll(6, 3f))
  }

  @Test
  fun `24 px vers le bas préviennent une fois`() {
    val gate = ScrollGate(24f)
    assertNull(gate.onScroll(10, 10f))
    assertEquals(ScrollEvent("down", false), gate.onScroll(25, 15f))
    assertNull(gate.onScroll(30, 5f))
  }

  @Test
  fun `changer de sens repart de zéro`() {
    val gate = ScrollGate(24f)
    gate.onScroll(320, 20f)
    assertNull(gate.onScroll(310, -10f))
    assertEquals(ScrollEvent("up", false), gate.onScroll(290, -20f))
  }

  @Test
  fun `revenir en haut prévient tout de suite`() {
    val gate = ScrollGate(24f)
    gate.onScroll(100, 30f)
    assertEquals(ScrollEvent("up", true), gate.onScroll(0, -5f))
    assertNull(gate.onScroll(0, 0f))
  }
}
