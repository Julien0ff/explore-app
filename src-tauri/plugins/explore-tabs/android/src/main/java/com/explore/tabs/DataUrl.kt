package com.explore.tabs

import java.io.ByteArrayOutputStream

/** Fichier créé par la page elle-même (adresse data:, ou blob: relu par la page). */
class PageFile(val mime: String, val bytes: ByteArray)

/** Téléchargements qui ne passent pas par le réseau : adresses data: et noms de fichiers sûrs. */
object DataUrl {
  private const val ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

  /** « data:[type][;base64],contenu » → le fichier, ou null s'il est mal formé. */
  fun decode(url: String): PageFile? {
    if (!url.startsWith("data:", ignoreCase = true)) return null
    val comma = url.indexOf(',')
    if (comma < 0) return null
    val meta = url.substring(5, comma).split(';')
    val mime = meta.first().trim().ifEmpty { "text/plain" }.lowercase()
    val body = url.substring(comma + 1)
    val bytes = if (meta.any { it.equals("base64", ignoreCase = true) }) base64(percent(body).toString(Charsets.US_ASCII)) else percent(body)
    return bytes?.let { PageFile(mime, it) }
  }

  /** Nom sans dossier ni caractères interdits ; à défaut, « download » avec l'extension du type. */
  fun safeName(name: String?, mime: String?): String {
    val clean = (name ?: "").replace(Regex("""[\\/:*?"<>|\u0000-\u001f]"""), "_").trim().trimStart('.', '_').trim()
    if (clean.isNotEmpty()) return clean.take(120)
    val ext = when (mime?.substringBefore(';')?.trim()?.lowercase()) {
      "image/png" -> "png"; "image/jpeg" -> "jpg"; "image/gif" -> "gif"; "image/webp" -> "webp"; "image/svg+xml" -> "svg"
      "application/pdf" -> "pdf"; "application/json" -> "json"; "application/zip" -> "zip"
      "text/plain" -> "txt"; "text/csv" -> "csv"; "text/html" -> "html"
      "audio/mpeg" -> "mp3"; "video/mp4" -> "mp4"
      else -> "bin"
    }
    return "download.$ext"
  }

  private fun percent(s: String): ByteArray {
    val out = ByteArrayOutputStream(s.length)
    var i = 0
    while (i < s.length) {
      val c = s[i]
      if (c == '%' && i + 2 < s.length) {
        val v = s.substring(i + 1, i + 3).toIntOrNull(16)
        if (v != null) { out.write(v); i += 3; continue }
      }
      out.write(c.toString().toByteArray(Charsets.UTF_8))
      i++
    }
    return out.toByteArray()
  }

  private fun base64(s: String): ByteArray? {
    val out = ByteArrayOutputStream(s.length * 3 / 4)
    var buffer = 0
    var bits = 0
    for (c in s) {
      if (c == '=') break
      if (c.isWhitespace()) continue
      val v = when (c) { '-' -> 62; '_' -> 63; else -> ALPHABET.indexOf(c) }
      if (v < 0) return null
      buffer = (buffer shl 6) or v
      bits += 6
      if (bits >= 8) {
        bits -= 8
        out.write((buffer shr bits) and 0xff)
      }
    }
    return out.toByteArray()
  }
}
