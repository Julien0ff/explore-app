package com.explore.tabs

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class IncomingLinkTest {
  private val view = "android.intent.action.VIEW"
  private val send = "android.intent.action.SEND"

  @Test fun webLinkOpened() = assertEquals("https://a.fr/x", IncomingLink.from(view, "https://a.fr/x", null))
  @Test fun authLinkPassed() = assertEquals("explore://auth?state=1", IncomingLink.from(view, "explore://auth?state=1", null))
  @Test fun otherSchemeRefused() = assertNull(IncomingLink.from(view, "file:///sdcard/x.html", null))
  @Test fun javascriptRefused() = assertNull(IncomingLink.from(view, "javascript:alert(1)", null))
  @Test fun launcherIgnored() = assertNull(IncomingLink.from("android.intent.action.MAIN", null, null))
  @Test fun sharedTextKeepsItsUrl() = assertEquals("https://b.com/p?q=1", IncomingLink.from(send, null, "Regarde ça : https://b.com/p?q=1 !"))
  @Test fun sharedWordsBecomeASearch() = assertEquals("recette crêpes", IncomingLink.from(send, null, "  recette crêpes "))
  @Test fun emptyShareIgnored() = assertNull(IncomingLink.from(send, null, "   "))
  @Test fun longShareTrimmed() = assertEquals(500, IncomingLink.from(send, null, "a".repeat(2000))!!.length)
}
