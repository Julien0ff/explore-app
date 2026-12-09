package com.explore.tabs

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class DataUrlTest {
  @Test
  fun decodesBase64() {
    val file = DataUrl.decode("data:text/plain;base64,SGVsbG8=")!!
    assertEquals("text/plain", file.mime)
    assertArrayEquals("Hello".toByteArray(), file.bytes)
  }

  @Test
  fun decodesPercentEncodedText() {
    val file = DataUrl.decode("data:text/csv;charset=utf-8,a%2Cb%0A1%2C2")!!
    assertEquals("text/csv", file.mime)
    assertEquals("a,b\n1,2", String(file.bytes))
  }

  @Test
  fun defaultsToPlainText() {
    assertEquals("text/plain", DataUrl.decode("data:,x")!!.mime)
  }

  @Test
  fun rejectsWhatIsNotADataUrl() {
    assertNull(DataUrl.decode("https://example.com/a.txt"))
    assertNull(DataUrl.decode("data:text/plain;base64"))
    assertNull(DataUrl.decode("data:text/plain;base64,@@@"))
  }

  @Test
  fun keepsFileNamesSafe() {
    assertEquals("rapport.pdf", DataUrl.safeName("rapport.pdf", "application/pdf"))
    assertEquals("etc_passwd", DataUrl.safeName("../etc/passwd", null))
    assertEquals("download.png", DataUrl.safeName("", "image/png"))
    assertEquals("download.bin", DataUrl.safeName("  ", null))
  }
}
