package com.explore.tabs

import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.net.Uri
import android.os.Message
import android.util.Base64
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import androidx.webkit.ProfileStore
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import org.json.JSONObject
import java.io.ByteArrayOutputStream

@InvokeArg
class OpenArgs {
  lateinit var id: String
  var url: String? = null
  /** Onglet privé : profil séparé, rien sur le disque. */
  var incognito: Boolean = false
}

@InvokeArg
class TabArgs {
  lateinit var id: String
  var url: String? = null
}

@InvokeArg
class ShowArgs {
  /** Absent : aucune page de site n'est montrée (page interne, peinte par l'interface). */
  var id: String? = null
}

@InvokeArg
class ActionArgs {
  lateinit var id: String
  /** back, forward, reload ou stop. */
  lateinit var type: String
}

@InvokeArg
class ChromeArgs {
  /** Couleur de fond du thème (#rrggbb), sous la barre d'état. */
  lateinit var color: String
  /** Thème clair : icônes sombres dans la barre d'état. */
  var light: Boolean = false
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
/** Largeur des miniatures de la vue des onglets (px). */
private const val THUMB_WIDTH = 360
private const val PRIVATE_PROFILE = "explore-private"
private const val NIGHT = "#0d1426"

/** Un onglet : sa WebView, dans un cadre « tirer pour recharger ». */
private class Site(val id: String, val view: WebView, val frame: SwipeRefreshLayout, val incognito: Boolean)

/**
 * Explore mobile : chaque onglet est une WebView du système, dans un calque placé sous la vue
 * de l'interface (Tauri). L'interface ne couvre que l'îlot ou la pastille, sauf quand elle peint
 * une page interne ou un panneau : elle passe alors en plein écran.
 */
@TauriPlugin
class TabsPlugin(private val activity: Activity) : Plugin(activity) {
  private lateinit var ui: WebView
  private lateinit var root: ViewGroup
  private val sites by lazy { FrameLayout(activity) }
  private val tabs = LinkedHashMap<String, Site>()
  private var active: String? = null
  private var layout = UiLayout().apply { mode = "full" }
  private var insetTop = 0
  private var insetBottom = 0
  /** Barre de navigation à 3 boutons sur le côté (paysage) : l'îlot et la pastille l'évitent. */
  private var insetLeft = 0
  private var insetRight = 0
  /** Hauteur du clavier : en plein écran, l'interface s'arrête au-dessus (le panneau d'adresse reste visible). */
  private var insetIme = 0
  /** Fenêtres ouvertes par les sites (target=_blank, window.open) : w1, w2… */
  private var windows = 0
  /** Vidéo en plein écran (onShowCustomView). */
  private var fullscreen: View? = null
  private var fullscreenDone: WebChromeClient.CustomViewCallback? = null
  private val density get() = activity.resources.displayMetrics.density
  private val privateProfiles by lazy { WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE) }

  override fun load(webView: WebView) {
    ui = webView
    activity.runOnUiThread { install() }
  }

  private fun install() {
    // Onglets privés d'une session précédente (app tuée sans les fermer) : on n'en garde rien.
    if (privateProfiles) runCatching { ProfileStore.getInstance().deleteProfile(PRIVATE_PROFILE) }
    // Bord à bord : les sites passent sous la barre de gestes, l'interface flotte par-dessus.
    WindowCompat.setDecorFitsSystemWindows(activity.window, false)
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
    applyChrome(Color.parseColor(NIGHT), false)

    ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
      val changed = bars.top != insetTop || bars.bottom != insetBottom || bars.left != insetLeft || bars.right != insetRight
      insetTop = bars.top
      insetBottom = bars.bottom
      insetLeft = bars.left
      insetRight = bars.right
      insetIme = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
      (sites.layoutParams as FrameLayout.LayoutParams).topMargin = insetTop
      sites.requestLayout()
      applyLayout()
      if (changed) trigger("insets", insetsJson())
      insets
    }
    root.addOnLayoutChangeListener { _, l, t, r, b, ol, ot, or_, ob ->
      if (r - l != or_ - ol || b - t != ob - ot) root.post { applyLayout() }
    }

    (activity as? ComponentActivity)?.onBackPressedDispatcher?.addCallback(activity, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() = goBack()
    })
  }

  /** Retour Android (ou bouton retour de l'îlot) : historique du site, sinon l'interface décide. */
  private fun goBack() {
    if (fullscreen != null) return exitFullscreen()
    val site = active?.let { tabs[it] }
    when (BackRoute.decide(layout.mode, site?.view?.canGoBack() == true)) {
      BackRoute.SITE_BACK -> site?.view?.goBack()
      BackRoute.TO_UI -> trigger("back", JSObject())
    }
  }

  @Command
  fun back(invoke: Invoke) {
    activity.runOnUiThread {
      goBack()
      invoke.resolve()
    }
  }

  override fun onPause() {
    for (site in tabs.values) site.view.onPause()
  }

  override fun onResume() {
    for (site in tabs.values) site.view.onResume()
  }

  private fun insetsJson(): JSObject {
    val css = { v: Int -> (v / density).toDouble() }
    return JSObject().put("top", css(insetTop)).put("bottom", css(insetBottom)).put("left", css(insetLeft)).put("right", css(insetRight))
  }

  /** Taille et position de la vue de l'interface, d'après la dernière demande et les barres système. */
  private fun applyLayout() {
    if (!::ui.isInitialized || !::root.isInitialized) return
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

  /** Fond sous la barre d'état et couleur de ses icônes. */
  private fun applyChrome(color: Int, light: Boolean) {
    root.setBackgroundColor(color)
    @Suppress("DEPRECATION")
    activity.window.statusBarColor = color
    WindowInsetsControllerCompat(activity.window, activity.window.decorView).isAppearanceLightStatusBars = light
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
  fun chrome(invoke: Invoke) {
    val args = invoke.parseArgs(ChromeArgs::class.java)
    activity.runOnUiThread {
      runCatching { applyChrome(Color.parseColor(args.color), args.light) }
      invoke.resolve()
    }
  }

  @Command
  fun insets(invoke: Invoke) {
    activity.runOnUiThread { invoke.resolve(insetsJson()) }
  }

  @Command
  fun minimize(invoke: Invoke) {
    activity.runOnUiThread {
      activity.moveTaskToBack(true)
      invoke.resolve()
    }
  }

  @Command
  fun open(invoke: Invoke) {
    val args = invoke.parseArgs(OpenArgs::class.java)
    activity.runOnUiThread {
      val site = tabs.getOrPut(args.id) { createSite(args.id, args.incognito) }
      args.url?.let { site.view.loadUrl(it) }
      invoke.resolve()
    }
  }

  @Command
  fun navigate(invoke: Invoke) {
    val args = invoke.parseArgs(TabArgs::class.java)
    activity.runOnUiThread {
      val url = args.url
      val site = tabs[args.id]
      if (site == null || url == null) invoke.reject("onglet inconnu : ${args.id}")
      else {
        site.view.loadUrl(url)
        invoke.resolve()
      }
    }
  }

  @Command
  fun show(invoke: Invoke) {
    val args = invoke.parseArgs(ShowArgs::class.java)
    activity.runOnUiThread {
      // Retenu même si la page n'existe pas encore : elle apparaîtra à sa création (open arrive après).
      active = args.id
      for ((key, site) in tabs) site.frame.visibility = if (key == active) View.VISIBLE else View.GONE
      invoke.resolve()
    }
  }

  @Command
  fun close(invoke: Invoke) {
    val args = invoke.parseArgs(TabArgs::class.java)
    activity.runOnUiThread {
      tabs.remove(args.id)?.let { destroy(it) }
      if (active == args.id) active = null
      invoke.resolve()
    }
  }

  @Command
  fun action(invoke: Invoke) {
    val args = invoke.parseArgs(ActionArgs::class.java)
    activity.runOnUiThread {
      val view = tabs[args.id]?.view
      when (args.type) {
        "back" -> view?.takeIf { it.canGoBack() }?.goBack()
        "forward" -> view?.takeIf { it.canGoForward() }?.goForward()
        "reload" -> view?.reload()
        "stop" -> view?.stopLoading()
      }
      invoke.resolve()
    }
  }

  @Command
  fun url(invoke: Invoke) {
    val args = invoke.parseArgs(TabArgs::class.java)
    activity.runOnUiThread {
      invoke.resolve(JSObject().put("url", tabs[args.id]?.view?.url ?: JSONObject.NULL))
    }
  }

  /** Miniature JPEG de la page affichée, pour la vue des onglets (data URL, ou null si rien à capturer). */
  @Command
  fun capture(invoke: Invoke) {
    val args = invoke.parseArgs(TabArgs::class.java)
    activity.runOnUiThread {
      val view = tabs[args.id]?.view?.takeIf { it.width > 0 && it.height > 0 && it.isShown }
      val data = view?.let { v ->
        runCatching {
          val scale = THUMB_WIDTH.toFloat() / v.width
          val bitmap = Bitmap.createBitmap(THUMB_WIDTH, (v.height * scale).toInt().coerceAtLeast(1), Bitmap.Config.ARGB_8888)
          val canvas = Canvas(bitmap)
          canvas.scale(scale, scale)
          canvas.translate(-v.scrollX.toFloat(), -v.scrollY.toFloat())
          v.draw(canvas)
          val out = ByteArrayOutputStream()
          bitmap.compress(Bitmap.CompressFormat.JPEG, 72, out)
          bitmap.recycle()
          "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
        }.getOrNull()
      }
      invoke.resolve(JSObject().put("data", data ?: JSONObject.NULL))
    }
  }

  private fun destroy(site: Site) {
    sites.removeView(site.frame)
    site.view.stopLoading()
    site.view.destroy()
    // Dernier onglet privé fermé : on efface son profil (cookies, stockage, cache).
    if (site.incognito && privateProfiles && tabs.values.none { it.incognito }) {
      root.post { runCatching { ProfileStore.getInstance().deleteProfile(PRIVATE_PROFILE) } }
    }
  }

  private fun exitFullscreen() {
    fullscreen?.let { root.removeView(it) }
    fullscreen = null
    fullscreenDone?.onCustomViewHidden()
    fullscreenDone = null
    WindowInsetsControllerCompat(activity.window, activity.window.decorView).show(WindowInsetsCompat.Type.systemBars())
  }

  /**
   * Liens que la WebView ne sait pas ouvrir (intent:, mailto:, tel:, applications) : on les confie au système,
   * seulement sur un lien touché dans la page principale, sans droits sur nos fichiers. La page de repli
   * (lien intent: sans application) se charge dans l'onglet qui l'a demandée, et seulement si c'est une adresse web.
   */
  private fun openExternally(view: WebView, request: WebResourceRequest): Boolean {
    val url = request.url.toString()
    val uri = request.url
    if (uri.scheme in setOf("http", "https", "about", "data", "blob", "javascript", "file")) return false
    if (!LinkPolicy.mayLaunch(request.hasGesture(), request.isForMainFrame)) return true
    val intent = if (uri.scheme == "intent") runCatching { Intent.parseUri(url, Intent.URI_INTENT_SCHEME) }.getOrNull() else Intent(Intent.ACTION_VIEW, uri)
    if (intent == null || intent.`package` == activity.packageName) return true
    intent.addCategory(Intent.CATEGORY_BROWSABLE)
    intent.component = null
    intent.selector = null
    intent.clipData = null
    intent.flags = LinkPolicy.stripGrants(intent.flags)
    try {
      activity.startActivity(intent)
    } catch (_: ActivityNotFoundException) {
      intent.getStringExtra("browser_fallback_url")?.takeIf { LinkPolicy.fallbackAllowed(it) }?.let { view.loadUrl(it) }
    }
    return true
  }

  @SuppressLint("SetJavaScriptEnabled")
  private fun createSite(id: String, incognito: Boolean): Site {
    val view = WebView(activity)
    // Profil séparé pour la navigation privée ; s'il est indisponible, au moins pas de cache sur le disque.
    val profiled = incognito && privateProfiles && runCatching {
      ProfileStore.getInstance().getOrCreateProfile(PRIVATE_PROFILE)
      WebViewCompat.setProfile(view, PRIVATE_PROFILE)
    }.isSuccess
    view.settings.apply {
      javaScriptEnabled = true
      domStorageEnabled = true
      mediaPlaybackRequiresUserGesture = true
      javaScriptCanOpenWindowsAutomatically = true
      setSupportMultipleWindows(true)
      // Comme Chrome : largeur demandée par le site (balise viewport), vue d'ensemble pour les sites
      // non adaptés, zoom au pincement ; pas de barres de défilement dessinées par la vue.
      useWideViewPort = true
      loadWithOverviewMode = true
      setSupportZoom(true)
      builtInZoomControls = true
      displayZoomControls = false
      if (incognito && !profiled) cacheMode = WebSettings.LOAD_NO_CACHE
    }
    view.isHorizontalScrollBarEnabled = false
    view.isVerticalScrollBarEnabled = false
    CookieManager.getInstance().setAcceptThirdPartyCookies(view, true)

    val frame = SwipeRefreshLayout(activity)
    frame.setColorSchemeColors(Color.parseColor("#5b95ff"))
    frame.setProgressBackgroundColorSchemeColor(Color.parseColor("#111a2e"))
    frame.setProgressViewOffset(false, 0, (56 * density).toInt())
    frame.setOnRefreshListener { view.reload() }
    frame.addView(view, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))

    view.webViewClient = object : WebViewClient() {
      override fun shouldOverrideUrlLoading(v: WebView, request: WebResourceRequest): Boolean =
        openExternally(v, request)

      override fun onPageStarted(v: WebView, url: String, favicon: Bitmap?) {
        trigger("loading", JSObject().put("id", id).put("url", url))
      }

      override fun onPageFinished(v: WebView, url: String) {
        frame.isRefreshing = false
        trigger("loaded", JSObject().put("id", id).put("url", url))
      }

      override fun doUpdateVisitedHistory(v: WebView, url: String, isReload: Boolean) {
        trigger("url", JSObject().put("id", id).put("url", url))
      }
    }
    view.webChromeClient = object : WebChromeClient() {
      override fun onReceivedTitle(v: WebView, title: String?) {
        trigger("title", JSObject().put("id", id).put("title", title ?: ""))
      }

      // target=_blank et window.open : une vraie fenêtre (onglet) rattachée au site, window.opener compris
      // (indispensable aux connexions Google, Discord…). Sans geste de l'utilisateur, on refuse (popups).
      override fun onCreateWindow(v: WebView, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message): Boolean {
        if (!isUserGesture) return false
        val childId = "w${++windows}"
        val child = createSite(childId, incognito)
        tabs[childId] = child
        (resultMsg.obj as WebView.WebViewTransport).webView = child.view
        resultMsg.sendToTarget()
        trigger("opened", JSObject().put("id", childId).put("url", "").put("opener", id))
        return true
      }

      override fun onCloseWindow(window: WebView) {
        trigger("closed", JSObject().put("id", id))
      }

      override fun onShowCustomView(custom: View, callback: CustomViewCallback) {
        if (fullscreen != null) return callback.onCustomViewHidden()
        fullscreen = custom
        fullscreenDone = callback
        custom.setBackgroundColor(Color.BLACK)
        root.addView(custom, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        WindowInsetsControllerCompat(activity.window, activity.window.decorView).apply {
          hide(WindowInsetsCompat.Type.systemBars())
          systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
      }

      override fun onHideCustomView() {
        exitFullscreen()
      }
    }

    // Sens du défilement, filtré par ScrollGate (24 px dans le même sens, ou retour en haut).
    val gate = ScrollGate(SCROLL_STEP)
    view.setOnScrollChangeListener { _, _, y, _, oldY ->
      if (id != active) return@setOnScrollChangeListener
      gate.onScroll(y, (y - oldY) / density)?.let { e ->
        trigger("scroll", JSObject().put("id", id).put("direction", e.direction).put("atTop", e.atTop))
      }
    }

    frame.visibility = if (id == active) View.VISIBLE else View.GONE
    sites.addView(frame, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
    return Site(id, view, frame, incognito)
  }
}
