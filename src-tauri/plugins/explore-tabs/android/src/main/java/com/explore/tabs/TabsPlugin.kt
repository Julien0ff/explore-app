package com.explore.tabs

import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.Bitmap
import android.graphics.Color
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@InvokeArg
class TabArgs {
  lateinit var id: String
  var url: String? = null
}

/** Place de l'interface : plein écran, ou un cadre ancré en bas (îlot, pastille). Valeurs en px CSS. */
@InvokeArg
class UiLayout {
  lateinit var mode: String
  var anchor: String? = null
  var width: Double? = null
  /** Largeur maximale de l'îlot, centré ; la pastille s'aligne sur son bord droit. */
  var frame: Double = 520.0
  var height: Double = 0.0
  var margin: Double = 0.0
  var bottom: Double = 0.0
}

/** Défilement cumulé avant de prévenir l'interface (px CSS) : un tremblement ne fait pas clignoter l'îlot. */
private const val SCROLL_STEP = 24f

/**
 * Explore mobile : chaque onglet est une WebView du système, dans un calque placé sous la vue
 * de l'interface (Tauri). L'interface ne couvre que l'îlot ou la pastille, sauf quand un panneau
 * est ouvert : elle passe alors en plein écran.
 */
@TauriPlugin
class TabsPlugin(private val activity: Activity) : Plugin(activity) {
  private lateinit var ui: WebView
  private lateinit var root: ViewGroup
  private val sites by lazy { FrameLayout(activity) }
  private val tabs = LinkedHashMap<String, WebView>()
  private var active: String? = null
  private var layout = UiLayout().apply { mode = "full" }
  private var insetTop = 0
  private var insetBottom = 0
  /** Barre de navigation à 3 boutons sur le côté (paysage) : l'îlot et la pastille l'évitent. */
  private var insetLeft = 0
  private var insetRight = 0
  /** Hauteur du clavier : en plein écran, l'interface s'arrête au-dessus (le panneau d'adresse reste visible). */
  private var insetIme = 0
  private val density get() = activity.resources.displayMetrics.density

  override fun load(webView: WebView) {
    ui = webView
    activity.runOnUiThread { install() }
  }

  private fun install() {
    // Bord à bord : les sites passent sous la barre de gestes, l'interface flotte par-dessus.
    WindowCompat.setDecorFitsSystemWindows(activity.window, false)
    activity.window.statusBarColor = Color.parseColor("#0d1426")
    activity.window.navigationBarColor = Color.TRANSPARENT

    val parent = ui.parent as ViewGroup
    root = if (parent is FrameLayout) parent else FrameLayout(activity).also { frame ->
      val index = parent.indexOfChild(ui)
      parent.removeView(ui)
      parent.addView(frame, index, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
      frame.addView(ui)
    }
    root.addView(sites, 0, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
    ui.setBackgroundColor(Color.TRANSPARENT)

    ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
      insetTop = bars.top
      insetBottom = bars.bottom
      insetLeft = bars.left
      insetRight = bars.right
      insetIme = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
      (sites.layoutParams as FrameLayout.LayoutParams).topMargin = insetTop
      sites.requestLayout()
      applyLayout()
      insets
    }
    root.addOnLayoutChangeListener { _, l, t, r, b, ol, ot, or_, ob ->
      if (r - l != or_ - ol || b - t != ob - ot) root.post { applyLayout() }
    }

    (activity as? ComponentActivity)?.onBackPressedDispatcher?.addCallback(activity, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        val site = active?.let { tabs[it] }
        when {
          layout.mode == "full" -> trigger("back", JSObject())
          site != null && site.canGoBack() -> site.goBack()
          else -> {
            isEnabled = false
            activity.onBackPressed()
            isEnabled = true
          }
        }
      }
    })
  }

  /** Taille et position de la vue de l'interface, d'après la dernière demande et les barres système. */
  private fun applyLayout() {
    if (!::ui.isInitialized) return
    val l = layout
    val params = if (l.mode == "full") {
      FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT).apply {
        bottomMargin = insetIme
      }
    } else {
      val px = { v: Double -> (v * density).toInt() }
      // Cadre de l'îlot : toute la largeur moins les marges, sans dépasser `frame` (paysage), centré.
      val usable = root.width - insetLeft - insetRight
      val frameWidth = minOf(usable - 2 * px(l.margin), px(l.frame)).coerceAtLeast(0)
      val side = (usable - frameWidth) / 2
      if (l.anchor == "bottom-right") {
        FrameLayout.LayoutParams(px(l.width ?: l.height), px(l.height), Gravity.BOTTOM or Gravity.END).apply {
          rightMargin = side + insetRight
          bottomMargin = px(l.bottom) + insetBottom
        }
      } else {
        FrameLayout.LayoutParams(frameWidth, px(l.height), Gravity.BOTTOM or Gravity.START).apply {
          leftMargin = insetLeft + side
          bottomMargin = px(l.bottom) + insetBottom
        }
      }
    }
    ui.layoutParams = params
  }

  @Command
  fun setUi(invoke: Invoke) {
    val args = invoke.parseArgs(UiLayout::class.java)
    activity.runOnUiThread {
      layout = args
      applyLayout()
      invoke.resolve()
    }
  }

  @Command
  fun open(invoke: Invoke) {
    val args = invoke.parseArgs(TabArgs::class.java)
    activity.runOnUiThread {
      val view = tabs.getOrPut(args.id) { createSite(args.id) }
      args.url?.let { view.loadUrl(it) }
      showTab(args.id)
      invoke.resolve()
    }
  }

  @Command
  fun navigate(invoke: Invoke) {
    val args = invoke.parseArgs(TabArgs::class.java)
    activity.runOnUiThread {
      val url = args.url
      val view = tabs[args.id]
      if (view == null || url == null) invoke.reject("onglet inconnu : ${args.id}")
      else {
        view.loadUrl(url)
        invoke.resolve()
      }
    }
  }

  @Command
  fun show(invoke: Invoke) {
    val args = invoke.parseArgs(TabArgs::class.java)
    activity.runOnUiThread {
      showTab(args.id)
      invoke.resolve()
    }
  }

  @Command
  fun close(invoke: Invoke) {
    val args = invoke.parseArgs(TabArgs::class.java)
    activity.runOnUiThread {
      tabs.remove(args.id)?.let { view ->
        sites.removeView(view)
        view.destroy()
      }
      if (active == args.id) active = null
      invoke.resolve()
    }
  }

  @Command
  fun goBack(invoke: Invoke) {
    val args = invoke.parseArgs(TabArgs::class.java)
    activity.runOnUiThread {
      tabs[args.id]?.takeIf { it.canGoBack() }?.goBack()
      invoke.resolve()
    }
  }

  private fun showTab(id: String) {
    active = id
    for ((key, view) in tabs) view.visibility = if (key == id) View.VISIBLE else View.GONE
  }

  @SuppressLint("SetJavaScriptEnabled")
  private fun createSite(id: String): WebView {
    val view = WebView(activity)
    view.settings.javaScriptEnabled = true
    view.settings.domStorageEnabled = true
    view.settings.mediaPlaybackRequiresUserGesture = true
    // Comme Chrome : largeur demandée par le site (balise viewport), vue d'ensemble pour les sites
    // non adaptés, zoom au pincement ; pas de barres de défilement dessinées par la vue.
    view.settings.useWideViewPort = true
    view.settings.loadWithOverviewMode = true
    view.settings.setSupportZoom(true)
    view.settings.builtInZoomControls = true
    view.settings.displayZoomControls = false
    view.isHorizontalScrollBarEnabled = false
    view.isVerticalScrollBarEnabled = false
    CookieManager.getInstance().setAcceptThirdPartyCookies(view, true)

    view.webViewClient = object : WebViewClient() {
      override fun onPageStarted(v: WebView, url: String, favicon: Bitmap?) {
        trigger("loading", JSObject().put("id", id).put("url", url))
      }

      override fun onPageFinished(v: WebView, url: String) {
        trigger("loaded", JSObject().put("id", id).put("url", url))
      }
    }
    view.webChromeClient = object : WebChromeClient() {
      override fun onReceivedTitle(v: WebView, title: String?) {
        trigger("title", JSObject().put("id", id).put("title", title ?: ""))
      }
    }

    // Sens du défilement, filtré par ScrollGate (24 px dans le même sens, ou retour en haut).
    val gate = ScrollGate(SCROLL_STEP)
    view.setOnScrollChangeListener { _, _, y, _, oldY ->
      gate.onScroll(y, (y - oldY) / density)?.let { e ->
        trigger("scroll", JSObject().put("id", id).put("direction", e.direction).put("atTop", e.atTop))
      }
    }

    sites.addView(view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
    return view
  }
}
