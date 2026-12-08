package com.explore.tabs

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LinkPolicyTest {
  @Test fun httpsFallbackAllowed() = assertTrue(LinkPolicy.fallbackAllowed("https://play.google.com/x"))
  @Test fun javascriptFallbackRefused() = assertFalse(LinkPolicy.fallbackAllowed("javascript:alert(1)"))
  @Test fun fileFallbackRefused() = assertFalse(LinkPolicy.fallbackAllowed("file:///data/x"))
  @Test fun nullFallbackRefused() = assertFalse(LinkPolicy.fallbackAllowed(null))
  @Test fun noGestureNoLaunch() = assertFalse(LinkPolicy.mayLaunch(hasGesture = false, mainFrame = true))
  @Test fun subframeNoLaunch() = assertFalse(LinkPolicy.mayLaunch(hasGesture = true, mainFrame = false))
  @Test fun tappedLinkLaunches() = assertTrue(LinkPolicy.mayLaunch(hasGesture = true, mainFrame = true))
  @Test fun grantFlagsStripped() {
    val grants = 0x1 or 0x2 or 0x40 or 0x80 // READ, WRITE, PERSISTABLE, PREFIX
    assertEquals(0x10000000, LinkPolicy.stripGrants(0x10000000 or grants))
  }
}
