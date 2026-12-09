package com.explore.tabs

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BlockerTest {
  private fun blocker(enabled: Boolean = true) = Blocker().apply { update(enabled, listOf("doubleclick.net", "ads.example.com")) }

  @Test fun blocksListedHostAndSubdomains() {
    val b = blocker()
    assertTrue(b.shouldBlock("doubleclick.net"))
    assertTrue(b.shouldBlock("stats.g.doubleclick.net"))
    assertTrue(b.shouldBlock("DoubleClick.NET."))
    assertEquals(3L, b.blocked)
  }

  @Test fun leavesOtherHostsAlone() {
    val b = blocker()
    assertFalse(b.shouldBlock("notdoubleclick.net"))
    assertFalse(b.shouldBlock("example.com"))
    assertFalse(b.shouldBlock(null))
    assertEquals(0L, b.blocked)
  }

  @Test fun parentOfListedHostNotBlocked() = assertFalse(blocker().shouldBlock("example.com"))

  @Test fun disabledBlocksNothing() = assertFalse(blocker(enabled = false).shouldBlock("doubleclick.net"))

  @Test fun emptyBeforeFirstList() = assertFalse(Blocker().shouldBlock("doubleclick.net"))
}

class BlockerExceptionTest {
  private val blocker = Blocker().apply {
    update(true, listOf("doubleclick.net"))
    exceptions(listOf("lemonde.fr"))
  }

  @Test fun pageOfAnExceptedSiteIsNotFiltered() = assertFalse(blocker.shouldBlock("doubleclick.net", "abonnes.lemonde.fr"))
  @Test fun wwwIsIgnored() = assertFalse(blocker.shouldBlock("doubleclick.net", "www.lemonde.fr"))
  @Test fun lookalikeSiteStillFiltered() = assertTrue(blocker.shouldBlock("doubleclick.net", "faux-lemonde.fr"))
  @Test fun unknownPageStillFiltered() = assertTrue(blocker.shouldBlock("doubleclick.net", null))
}
