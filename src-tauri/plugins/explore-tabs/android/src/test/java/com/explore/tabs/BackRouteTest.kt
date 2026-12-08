package com.explore.tabs

import org.junit.Assert.assertEquals
import org.junit.Test

class BackRouteTest {
  @Test fun siteWithHistoryGoesBackInIsland() = assertEquals(BackRoute.SITE_BACK, BackRoute.decide("island", true))
  @Test fun siteWithHistoryGoesBackInPill() = assertEquals(BackRoute.SITE_BACK, BackRoute.decide("pill", true))
  @Test fun startOfHistoryAsksTheUi() = assertEquals(BackRoute.TO_UI, BackRoute.decide("island", false))
  @Test fun fullScreenUiAlwaysDecides() = assertEquals(BackRoute.TO_UI, BackRoute.decide("full", true))
}
