package com.explore.tabs

import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.app.Activity
import android.app.DownloadManager
import android.app.PictureInPictureParams
import android.app.role.RoleManager
import android.content.ActivityNotFoundException
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BlendMode
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ComposeShader
import android.graphics.LinearGradient
import android.graphics.RectF
import android.graphics.RenderEffect
import android.graphics.Shader
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.provider.Settings
import android.util.Base64
import android.util.Rational
import android.view.HapticFeedbackConstants
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.widget.ImageView
import android.view.animation.PathInterpolator
import androidx.annotation.RequiresApi
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.URLUtil
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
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
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.Locale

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
class FindArgs {
  lateinit var id: String
  var query: String = ""
  /** Résultat suivant (vrai) ou précédent. */
  var forward: Boolean = true
}

@InvokeArg
class BackArgs {
  /** Bouton retour de l'îlot : sans page précédente, on n'avertit pas l'interface (elle décide elle-même). */
  var fromUi: Boolean = false
}

@InvokeArg
class BlocklistArgs {
  var enabled: Boolean = true
  /** Domaines bloqués (avec leurs sous-domaines), la liste du bouclier côté Rust. */
  var domains: Array<String> = arrayOf()
}

@InvokeArg
class SitesArgs {
  var sites: Array<String> = arrayOf()
}

class PathArgs {
  /** download:<id> : un fichier du gestionnaire de téléchargements d'Android. */
  lateinit var path: String
}

@InvokeArg
class UrlArgs {
  lateinit var url: String
  var title: String? = null
}

@InvokeArg
class ChromeArgs {
  /** Couleur de fond du thème (#rrggbb), sous la barre d'état. */
  lateinit var color: String
  /** Thème clair : icônes sombres dans la barre d'état. */
  var light: Boolean = false
}

/**
 * Place de l'interface : plein écran, ou un cadre ancré en bas (îlot, pastille). Valeurs en px CSS.
 * Sert aussi au flou des sites (commande glass), avec le mode « none » : pas de flou.
 */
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
/** Flou des sites sous l'îlot ou la pastille (px CSS) : rayon, fondu des bords, durée du passage de l'un à l'autre. */
private const val BLUR_RADIUS = 18f
private const val BLUR_FEATHER = 22f
private const val BLUR_MS = 240L
/** Au plus tard, l'écran de lancement d'Android laisse la place (si l'interface ne s'est pas annoncée). */
private const val SPLASH_MAX_MS = 10000L
/** Espace entre le bas du site et l'îlot (px CSS). */
private const val ISLAND_GAP = 8f
/** Après un changement de hauteur du site, ses défilements (recalage du bas de page) ne comptent pas. */
private const val RESIZE_QUIET_MS = 400L
/** Le compteur de pubs bloquées est envoyé à l'interface au plus une fois par seconde. */
private const val BLOCKED_TICK_MS = 1000L
private const val DOWNLOAD_PREFIX = "download:"
/** Fichier enregistré par Explore (créé par la page) : content:<uri>. */
private const val CONTENT_PREFIX = "content:"
/** Fichiers créés par la page : au-delà, ils passeraient mal entre la page et Explore. */
private const val MAX_PAGE_FILE = 50 * 1024 * 1024
private const val RELEASES = "https://github.com/Julien0ff/explore-app/releases/download/"
private const val APK_MIME = "application/vnd.android.package-archive"
private const val ROLE_REQUEST = 4242
/** Marque posée sur un intent déjà traité (pas de deuxième ouverture du même lien). */
private const val HANDLED = "com.explore.tabs.handled"

/**
 * Vidéo flottante : la vidéo qui joue (sinon la plus grande) occupe toute la page, sur fond noir, le temps
 * que la fenêtre flottante d'Android l'affiche. Rend son rapport largeur / hauteur, ou null sans vidéo.
 */
private const val PIP_ENTER_JS = """(function(){var vs=[].slice.call(document.querySelectorAll('video')).filter(function(v){return v.videoWidth>0});
if(!vs.length)return null;var v=vs.filter(function(x){return !x.paused})[0]||vs.sort(function(a,b){return b.clientWidth*b.clientHeight-a.clientWidth*a.clientHeight})[0];
var st=document.createElement('style');st.textContent='html,body{background:#000!important;overflow:hidden!important}body *{visibility:hidden!important}'+
'video[data-explore-pip]{visibility:visible!important;position:fixed!important;left:0!important;top:0!important;right:0!important;bottom:0!important;'+
'width:100vw!important;height:100vh!important;max-width:none!important;max-height:none!important;margin:0!important;transform:none!important;'+
'z-index:2147483647!important;background:#000!important;object-fit:contain!important}';
v.setAttribute('data-explore-pip','');document.documentElement.appendChild(st);window.__explorePip=st;if(v.paused)v.play();
return v.videoWidth/v.videoHeight;})()"""

private const val PIP_EXIT_JS = """(function(){var st=window.__explorePip;if(st)st.remove();window.__explorePip=null;
[].forEach.call(document.querySelectorAll('video[data-explore-pip]'),function(v){v.removeAttribute('data-explore-pip')});})()"""

private const val PAUSE_MEDIA_JS = """[].forEach.call(document.querySelectorAll('video,audio'),function(m){m.pause()})"""

/** Un onglet : sa WebView, dans un cadre « tirer pour recharger ». */
private class Site(
  val id: String,
  val view: WebView,
  val frame: SwipeRefreshLayout,
  val incognito: Boolean,
  /** Hôte de la page affichée et pubs bloquées dessus (lus depuis les fils de la WebView). */
  val pageHost: java.util.concurrent.atomic.AtomicReference<String?>,
  val pageBlocked: java.util.concurrent.atomic.AtomicLong,
) {
  /** La page a une barre fixée en bas (navigation de YouTube, Instagram…) : l'îlot ne doit pas la couvrir. */
  var bottomBar = false
  /** Téléchargements blob: en cours : jeton → adresse. */
  val blobTokens = HashMap<String, String>()
  /** Nom de fichier proposé par le dernier lien de téléchargement touché (attribut download). */
  var downloadName: String? = null
}

/**
 * Barre fixée en bas de la page ? Les éléments sous des points du bas de l'écran (au ras du bord et un peu
 * au-dessus, pour les barres qui flottent), et leurs parents : un élément fixe (ou collant) dans le bas de
 * l'écran, assez large et pas trop haut. Peu coûteux (pas de parcours de la page).
 */
private const val BOTTOM_BAR_JS = """(function(){var h=innerHeight,w=innerWidth,hit=false;
[6,24,44].forEach(function(d){[0.15,0.5,0.85].forEach(function(f){if(hit)return;var els=document.elementsFromPoint(w*f,h-d);
for(var i=0;i<els.length&&!hit;i++){for(var e=els[i];e&&e!==document.body&&e!==document.documentElement;e=e.parentElement){
var p=getComputedStyle(e).position;if(p==='fixed'||p==='sticky'){var r=e.getBoundingClientRect();
if(r.bottom>=h-56&&r.top>h*0.6&&r.height<h*0.3&&r.width>w*0.6)hit=true;break;}}}})});return hit;})()"""

/**
 * Pages qui défilent dans un bloc intérieur (applications web : la page elle-même ne bouge pas) :
 * le défilement de ce bloc est signalé à Explore (pastille, tirer pour recharger seulement en haut).
 * Les petits blocs (menus, carrousels) sont ignorés.
 */
private const val INNER_SCROLL_JS = """(function(){if(window.__exploreScroll||window.top!==window)return;window.__exploreScroll=1;
var last=new WeakMap();document.addEventListener('scroll',function(e){var t=e.target;
if(!t||t===document||t===document.documentElement||t===document.body||!t.getBoundingClientRect)return;
if(t.clientHeight<innerHeight*0.5)return;var y=t.scrollTop,p=last.has(t)?last.get(t):y;last.set(t,y);
ExploreScroll.scroll(y,y-p);},{capture:true,passive:true});
var names=window.__exploreDownloadNames={};function note(a){if(a&&a.hasAttribute&&a.hasAttribute('download')){names[a.href]=a.download;
ExploreDownload.named(a.download||'');}}document.addEventListener('click',function(e){note(e.target&&e.target.closest&&e.target.closest('a'));},true);
var click=HTMLAnchorElement.prototype.click;HTMLAnchorElement.prototype.click=function(){note(this);return click.apply(this,arguments);};})()"""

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
  /** Onglet dont la vidéo est dans la fenêtre flottante (menu « Vidéo flottante »). */
  private var pipTab: String? = null
  private val pipSupported get() =
    Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && activity.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)
  private val density get() = activity.resources.displayMetrics.density
  private val privateProfiles by lazy { WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE) }
  /** Flou demandé (îlot, pastille, plein écran) et zone floutée actuelle, en px dans le calque des sites. */
  private var glassTarget: UiLayout? = null
  private var glassZone: RectF? = null
  private var glassAnim: ValueAnimator? = null
  /** Place gardée sous les sites (px) : celle de l'îlot ; 0 avec la pastille (le site prend tout l'écran). */
  private var siteBottom = 0
  private var quietUntil = 0L
  /** Copie de l'écran de lancement d'Android, au-dessus de tout jusqu'à ce que l'interface soit prête. */
  private var cover: View? = null
  private val blocker = Blocker()
  private var blockedSent = 0L
  /** Liens reçus avant que l'interface les demande (lancement par un lien ou un partage). */
  private val links = mutableListOf<String>()
  private var linksTaken = false
  /** Téléchargements en cours : id du gestionnaire d'Android → onglet, adresse et nom du fichier. */
  private val downloads = HashMap<Long, Triple<String, String, String>>()
  private val downloadManager by lazy { activity.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager }
  private val fr get() = Locale.getDefault().language == "fr"
  private val downloadDone = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
      val id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1)
      if (id == updateId) finishUpdate(id) else finishDownload(id)
    }
  }

  /** Téléchargement de la mise à jour d'Explore en cours (-1 : aucun). */
  private var updateId = -1L
  private val updateFile get() = File(activity.getExternalFilesDir(null), "updates/explore-update.apk")

  /**
   * Mise à jour : télécharge l'APK de la release (adresse des releases du projet seulement), puis
   * ouvre l'installeur d'Android ; l'utilisateur confirme l'installation (Android l'exige).
   */
  @Command
  fun installUpdate(invoke: Invoke) {
    val args = invoke.parseArgs(UrlArgs::class.java)
    if (!args.url.startsWith(RELEASES)) return invoke.reject("adresse refusée")
    activity.runOnUiThread {
      if (updateId != -1L) return@runOnUiThread invoke.resolve()
      val file = updateFile
      file.parentFile?.mkdirs()
      file.delete()
      val request = DownloadManager.Request(Uri.parse(args.url))
        .setTitle("Explore")
        .setDescription(if (fr) "Mise à jour d'Explore" else "Explore update")
        .setMimeType(APK_MIME)
        .setDestinationUri(Uri.fromFile(file))
        .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
      updateId = (activity.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager).enqueue(request)
      trigger("update", JSObject().put("state", "downloading"))
      invoke.resolve()
    }
  }

  private fun finishUpdate(id: Long) {
    updateId = -1L
    val manager = activity.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
    val ok = manager.query(DownloadManager.Query().setFilterById(id))?.use { c ->
      c.moveToFirst() && c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)) == DownloadManager.STATUS_SUCCESSFUL
    } == true
    if (!ok || !updateFile.exists()) {
      trigger("update", JSObject().put("state", "failed"))
      return
    }
    // Première fois : Android demande d'autoriser Explore à installer des applications.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !activity.packageManager.canRequestPackageInstalls()) {
      trigger("update", JSObject().put("state", "permission"))
      pendingInstall = true
      runCatching {
        activity.startActivity(Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${activity.packageName}")))
      }
      return
    }
    openInstaller()
  }

  private fun openInstaller() {
    val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.explore.update", updateFile)
    val intent = Intent(Intent.ACTION_VIEW)
      .setDataAndType(uri, APK_MIME)
      .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
    runCatching { activity.startActivity(intent) }
      .onSuccess { trigger("update", JSObject().put("state", "installing")) }
      .onFailure { trigger("update", JSObject().put("state", "failed")) }
  }

  /** Retour des réglages « installer des applications » : l'installeur s'ouvre si c'est autorisé. */
  private fun resumeInstall() {
    if (updateId == -1L && updateFile.exists() && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
      activity.packageManager.canRequestPackageInstalls() && pendingInstall) {
      pendingInstall = false
      openInstaller()
    }
  }

  private var pendingInstall = false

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

    // L'écran de lancement d'Android part dès la première image : on le prolonge à l'identique (fond
    // bleu nuit, icône de 160 dp au centre) jusqu'à ce que l'interface soit prête, puis il s'efface en
    // fondu. Pas de fond vide, de page blanche ni d'interface à moitié dessinée entre les deux.
    cover = FrameLayout(activity).also { frame ->
      frame.setBackgroundColor(Color.parseColor(NIGHT))
      frame.isClickable = true
      val icon = ImageView(activity)
      icon.setImageDrawable(activity.packageManager.getApplicationIcon(activity.applicationInfo))
      val size = (160 * density).toInt()
      frame.addView(icon, FrameLayout.LayoutParams(size, size, Gravity.CENTER))
      root.addView(frame, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
    }
    root.postDelayed({ markReady() }, SPLASH_MAX_MS)
    applyChrome(Color.parseColor(NIGHT), false)

    ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
      val changed = bars.top != insetTop || bars.bottom != insetBottom || bars.left != insetLeft || bars.right != insetRight
      insetTop = bars.top
      insetBottom = bars.bottom
      insetLeft = bars.left
      insetRight = bars.right
      insetIme = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
      (sites.layoutParams as FrameLayout.LayoutParams).topMargin = sitesTop
      sites.requestLayout()
      applyLayout()
      if (changed) {
        tabs.values.forEach { placeRefresh(it.frame) }
        trigger("insets", insetsJson())
        glassTarget?.let { setGlass(it, animate = false) }
      }
      insets
    }
    root.addOnLayoutChangeListener { _, l, t, r, b, ol, ot, or_, ob ->
      if (r - l != or_ - ol || b - t != ob - ot) root.post {
        applyLayout()
        glassTarget?.let { setGlass(it, animate = false) }
      }
    }

    (activity as? ComponentActivity)?.onBackPressedDispatcher?.addCallback(activity, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        goBack(fromUi = false)
      }
    })

    // Fenêtre flottante refermée ou ramenée en plein écran : la page reprend sa place.
    (activity as? ComponentActivity)?.addOnPictureInPictureModeChangedListener { info ->
      if (!info.isInPictureInPictureMode) root.post { leftPip() }
    }
    installShortcuts()

    receive(activity.intent)
    ContextCompat.registerReceiver(activity, downloadDone, IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE), ContextCompat.RECEIVER_EXPORTED)
    tickBlocked()
  }

  override fun onDestroy() {
    runCatching { activity.unregisterReceiver(downloadDone) }
  }

  // ── Liens reçus d'autres apps (navigateur par défaut, partage, retour de connexion) ──────────

  override fun onNewIntent(intent: Intent) {
    activity.runOnUiThread { receive(intent) }
  }

  private fun receive(intent: Intent?) {
    if (intent == null || intent.getBooleanExtra(HANDLED, false)) return
    val link = IncomingLink.from(intent.action, intent.dataString, intent.getStringExtra(Intent.EXTRA_TEXT)) ?: return
    intent.putExtra(HANDLED, true)
    if (linksTaken) trigger("link", JSObject().put("url", link)) else links.add(link)
  }

  /** L'interface écoute : elle prend les liens reçus au lancement ; les suivants arrivent par l'évènement link. */
  @Command
  fun takeLinks(invoke: Invoke) {
    activity.runOnUiThread {
      linksTaken = true
      val out = JSONArray(links)
      links.clear()
      invoke.resolve(JSObject().put("links", out))
    }
  }

  /**
   * Page de connexion (Google refuse les vues web intégrées) : dans un vrai navigateur, jamais Explore
   * lui-même s'il est le navigateur par défaut. Chrome de préférence.
   */
  @Command
  fun openOutside(invoke: Invoke) {
    val args = invoke.parseArgs(UrlArgs::class.java)
    val uri = Uri.parse(args.url)
    if (uri.scheme != "https") return invoke.reject("https seulement")
    activity.runOnUiThread {
      val intent = Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)
      val others = activity.packageManager.queryIntentActivities(intent, PackageManager.MATCH_ALL)
        .map { it.activityInfo.packageName }
        .filter { it != activity.packageName }
      intent.`package` = others.firstOrNull { it == "com.android.chrome" } ?: others.firstOrNull()
      try {
        activity.startActivity(intent)
        invoke.resolve()
      } catch (_: ActivityNotFoundException) {
        invoke.reject(if (fr) "Aucun navigateur pour ouvrir la page de connexion" else "No browser to open the sign-in page")
      }
    }
  }

  @Command
  fun share(invoke: Invoke) {
    val args = invoke.parseArgs(UrlArgs::class.java)
    activity.runOnUiThread {
      val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, args.url)
      args.title?.takeIf { it.isNotBlank() }?.let { send.putExtra(Intent.EXTRA_SUBJECT, it) }
      activity.startActivity(Intent.createChooser(send, null))
      invoke.resolve()
    }
  }

  // ── Navigateur par défaut ────────────────────────────────────────────────────────────────

  private fun isDefaultBrowser(): Boolean {
    if (Build.VERSION.SDK_INT >= 29) {
      val roles = activity.getSystemService(RoleManager::class.java)
      if (roles?.isRoleAvailable(RoleManager.ROLE_BROWSER) == true) return roles.isRoleHeld(RoleManager.ROLE_BROWSER)
    }
    val probe = Intent(Intent.ACTION_VIEW, Uri.parse("https://example.com"))
    return activity.packageManager.resolveActivity(probe, PackageManager.MATCH_DEFAULT_ONLY)?.activityInfo?.packageName == activity.packageName
  }

  @Command
  fun defaultBrowserStatus(invoke: Invoke) {
    invoke.resolve(JSObject().put("supported", true).put("isDefault", isDefaultBrowser()))
  }

  /** Demande du système (Android 10 et plus), sinon les réglages des applications par défaut. */
  @Command
  fun defaultBrowserSet(invoke: Invoke) {
    activity.runOnUiThread {
      val roles = if (Build.VERSION.SDK_INT >= 29) activity.getSystemService(RoleManager::class.java) else null
      val request = roles?.takeIf { Build.VERSION.SDK_INT >= 29 && it.isRoleAvailable(RoleManager.ROLE_BROWSER) && !it.isRoleHeld(RoleManager.ROLE_BROWSER) }
        ?.let { if (Build.VERSION.SDK_INT >= 29) it.createRequestRoleIntent(RoleManager.ROLE_BROWSER) else null }
      try {
        if (request != null) activity.startActivityForResult(request, ROLE_REQUEST)
        else activity.startActivity(Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS))
      } catch (_: ActivityNotFoundException) {
        activity.startActivity(Intent(Settings.ACTION_SETTINGS))
      }
      invoke.resolve()
    }
  }

  // ── Bloqueur de pubs ─────────────────────────────────────────────────────────────────────

  @Command
  fun blocklist(invoke: Invoke) {
    val args = invoke.parseArgs(BlocklistArgs::class.java)
    blocker.update(args.enabled, args.domains.asList())
    invoke.resolve(JSObject().put("blocked", blocker.blocked))
  }

  /** Sites où le bouclier est coupé (réglage de l'interface). */
  @Command
  fun shieldExceptions(invoke: Invoke) {
    val args = invoke.parseArgs(SitesArgs::class.java)
    blocker.exceptions(args.sites.asList())
    invoke.resolve()
  }

  /** Pubs bloquées sur la page affichée par cet onglet. */
  @Command
  fun pageBlocked(invoke: Invoke) {
    val args = invoke.parseArgs(TabArgs::class.java)
    activity.runOnUiThread { invoke.resolve(JSObject().put("blocked", tabs[args.id]?.pageBlocked?.get() ?: 0L)) }
  }

  private fun tickBlocked() {
    root.postDelayed({
      val now = blocker.blocked
      if (now != blockedSent) {
        blockedSent = now
        trigger("blocked", JSObject().put("count", now))
      }
      tickBlocked()
    }, BLOCKED_TICK_MS)
  }

  // ── Téléchargements (gestionnaire d'Android, dossier Téléchargements) ────────────────────

  private fun toast(text: String) = Toast.makeText(activity, text, Toast.LENGTH_SHORT).show()

  private fun downloadEvent(tab: String, url: String, name: String, state: String, id: Long?, size: Long) =
    trigger(
      "download",
      JSObject().put("tab", tab).put("url", url).put("filename", name).put("state", state)
        .put("path", id?.let { "$DOWNLOAD_PREFIX$it" } ?: JSONObject.NULL)
        .put("size", if (size > 0) size else JSONObject.NULL),
    )

  private fun download(site: Site, url: String, userAgent: String?, disposition: String?, mime: String?, length: Long) {
    val name = URLUtil.guessFileName(url, disposition, mime)
    if (url.startsWith("data:", ignoreCase = true)) {
      val file = DataUrl.decode(url)
      if (file == null) failDownload(site.id, url, name) else savePageFile(site.id, url, DataUrl.safeName(site.downloadName, file.mime), file)
      return
    }
    if (url.startsWith("blob:")) {
      // Le fichier n'existe que dans la page : elle le relit et le confie à Explore, avec un jeton
      // à usage unique (un site ne peut pas écrire de fichier sans téléchargement en cours).
      val token = java.util.UUID.randomUUID().toString()
      site.blobTokens[token] = url
      val js = "(function(u,t,n){fetch(u).then(function(r){return r.blob()}).then(function(b){" +
        "if(b.size>$MAX_PAGE_FILE){ExploreDownload.fail(t);return}var f=new FileReader();" +
        "f.onload=function(){ExploreDownload.save(t,f.result,n||'')};f.onerror=function(){ExploreDownload.fail(t)};f.readAsDataURL(b)})" +
        ".catch(function(){ExploreDownload.fail(t)})})(" + JSONObject.quote(url) + "," + JSONObject.quote(token) + "," +
        "(window.__exploreDownloadNames||{})[" + JSONObject.quote(url) + "])"
      site.view.evaluateJavascript(js, null)
      return
    }
    if (!url.startsWith("https://") && !url.startsWith("http://")) {
      toast(if (fr) "Ce type de téléchargement n’est pas pris en charge" else "This kind of download isn't supported")
      return
    }
    val cookies = if (site.incognito && privateProfiles) {
      runCatching { ProfileStore.getInstance().getProfile(PRIVATE_PROFILE)?.cookieManager }.getOrNull()
    } else {
      CookieManager.getInstance()
    }
    val id = runCatching {
      val request = DownloadManager.Request(Uri.parse(url))
        .setMimeType(mime)
        .setTitle(name)
        .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
      userAgent?.let { request.addRequestHeader("User-Agent", it) }
      cookies?.getCookie(url)?.let { request.addRequestHeader("Cookie", it) }
      // Avant Android 10, le dossier public demande une autorisation : dossier de l'app à la place.
      if (Build.VERSION.SDK_INT >= 29) request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name)
      else request.setDestinationInExternalFilesDir(activity, Environment.DIRECTORY_DOWNLOADS, name)
      downloadManager.enqueue(request)
    }.getOrElse {
      toast(if (fr) "Téléchargement impossible : $name" else "Download failed: $name")
      downloadEvent(site.id, url, name, "failed", null, length)
      return
    }
    downloads[id] = Triple(site.id, url, name)
    toast(if (fr) "Téléchargement : $name" else "Downloading: $name")
    downloadEvent(site.id, url, name, "progressing", id, length)
  }

  private fun failDownload(tab: String, url: String, name: String) {
    toast(if (fr) "Téléchargement impossible : $name" else "Download failed: $name")
    downloadEvent(tab, url, name, "failed", null, -1)
  }

  /** Fichier créé par la page, enregistré dans Téléchargements (ou le dossier de l'app avant Android 10). */
  private fun savePageFile(tab: String, url: String, name: String, file: PageFile) {
    val uri = runCatching {
      if (Build.VERSION.SDK_INT >= 29) {
        val values = android.content.ContentValues().apply {
          put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, name)
          put(android.provider.MediaStore.MediaColumns.MIME_TYPE, file.mime)
          put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
        }
        val resolver = activity.contentResolver
        val target = resolver.insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)!!
        resolver.openOutputStream(target)!!.use { it.write(file.bytes) }
        target
      } else {
        val dir = File(activity.getExternalFilesDir(null), "downloads").apply { mkdirs() }
        var out = File(dir, name)
        var n = 1
        while (out.exists()) out = File(dir, "${name.substringBeforeLast('.')} (${n++})" + (if ('.' in name) ".${name.substringAfterLast('.')}" else ""))
        out.writeBytes(file.bytes)
        FileProvider.getUriForFile(activity, "${activity.packageName}.explore.update", out)
      }
    }.getOrElse { return failDownload(tab, url, name) }
    toast(if (fr) "Téléchargé : $name" else "Downloaded: $name")
    trigger(
      "download",
      JSObject().put("tab", tab).put("url", if (url.length > 300) url.take(300) else url).put("filename", name).put("state", "completed")
        .put("path", "$CONTENT_PREFIX$uri").put("size", file.bytes.size.toLong()),
    )
  }

  private fun finishDownload(id: Long) {
    val (tab, url, name) = downloads.remove(id) ?: return
    var ok = false
    var size = -1L
    runCatching {
      downloadManager.query(DownloadManager.Query().setFilterById(id)).use { c ->
        if (c.moveToFirst()) {
          ok = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)) == DownloadManager.STATUS_SUCCESSFUL
          size = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES))
        }
      }
    }
    downloadEvent(tab, url, name, if (ok) "completed" else "failed", id, size)
  }

  /** Ouvre un fichier téléchargé avec l'app qui sait le lire. */
  @Command
  fun openDownload(invoke: Invoke) {
    val args = invoke.parseArgs(PathArgs::class.java)
    activity.runOnUiThread {
      val intent = if (args.path.startsWith(CONTENT_PREFIX)) {
        val uri = Uri.parse(args.path.removePrefix(CONTENT_PREFIX))
        Intent(Intent.ACTION_VIEW).setDataAndType(uri, activity.contentResolver.getType(uri))
      } else {
        val id = args.path.removePrefix(DOWNLOAD_PREFIX).toLongOrNull()
        val uri = id?.let { runCatching { downloadManager.getUriForDownloadedFile(it) }.getOrNull() }
        if (id == null || uri == null) return@runOnUiThread invoke.reject("introuvable")
        Intent(Intent.ACTION_VIEW).setDataAndType(uri, downloadManager.getMimeTypeForDownloadedFile(id))
      }
      intent
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      try {
        activity.startActivity(intent)
        invoke.resolve()
      } catch (_: ActivityNotFoundException) {
        invoke.reject(if (fr) "Aucune application pour ouvrir ce fichier" else "No app can open this file")
      }
    }
  }

  /**
   * Retour Android (ou bouton retour de l'îlot) : historique du site, sinon l'interface décide.
   * Rend vrai si le retour a été fait ici (page précédente, sortie du plein écran vidéo).
   */
  private fun goBack(fromUi: Boolean): Boolean {
    if (fullscreen != null) {
      exitFullscreen()
      return true
    }
    val site = active?.let { tabs[it] }
    return when (BackRoute.decide(layout.mode, site?.view?.canGoBack() == true)) {
      BackRoute.SITE_BACK -> {
        site?.view?.goBack()
        true
      }
      BackRoute.TO_UI -> {
        if (!fromUi) trigger("back", JSObject())
        false
      }
    }
  }

  private fun markReady() {
    val view = cover ?: return
    cover = null
    view.animate().alpha(0f).setDuration(220).withEndAction { root.removeView(view) }.start()
  }

  /** L'interface est affichée : l'écran de lancement d'Android s'efface. */
  @Command
  fun ready(invoke: Invoke) {
    activity.runOnUiThread {
      markReady()
      invoke.resolve()
    }
  }

  @Command
  fun back(invoke: Invoke) {
    val args = invoke.parseArgs(BackArgs::class.java)
    activity.runOnUiThread { invoke.resolve(JSObject().put("handled", goBack(args.fromUi))) }
  }

  override fun onPause() {
    // En fenêtre flottante, la vidéo continue.
    if (inPip()) return
    for (site in tabs.values) site.view.onPause()
  }

  private fun inPip() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && activity.isInPictureInPictureMode

  // ── Raccourcis de l'icône (appui long sur Explore dans le lanceur) ───────────────────────────

  private fun installShortcuts() {
    runCatching {
      val make = { id: String, label: String, link: String, icon: Int, rank: Int ->
        ShortcutInfoCompat.Builder(activity, id)
          .setShortLabel(label)
          .setIcon(IconCompat.createWithResource(activity, icon))
          .setIntent(Intent(Intent.ACTION_VIEW, Uri.parse(link)).setClass(activity, activity.javaClass))
          .setRank(rank)
          .build()
      }
      ShortcutManagerCompat.setDynamicShortcuts(
        activity,
        listOf(
          make("search", if (fr) "Rechercher" else "Search", "explore://search", R.drawable.explore_shortcut_search, 0),
          make("new-tab", if (fr) "Nouvel onglet" else "New tab", "explore://new-tab", R.drawable.explore_shortcut_tab, 1),
          make("private-tab", if (fr) "Onglet privé" else "Private tab", "explore://private-tab", R.drawable.explore_shortcut_private, 2),
        ),
      )
    }
  }

  // ── Vidéo flottante (image dans l'image) ─────────────────────────────────────────────────────

  private fun pipParams(ratio: Double, auto: Boolean = false): PictureInPictureParams {
    val r = ratio.coerceIn(0.42, 2.38)
    val builder = PictureInPictureParams.Builder().setAspectRatio(Rational((r * 1000).toInt(), 1000))
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) builder.setAutoEnterEnabled(auto).setSeamlessResizeEnabled(true)
    return builder.build()
  }

  /** Vidéo en plein écran : en quittant Explore (bouton d'accueil), elle passe d'elle-même en fenêtre flottante (Android 12+). */
  private fun autoPip(on: Boolean) {
    if (!pipSupported || Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
    runCatching { activity.setPictureInPictureParams(pipParams(16.0 / 9.0, auto = on)) }
  }

  /** Menu « Vidéo flottante » : la vidéo de la page passe dans une fenêtre flottante, Explore en arrière-plan. */
  @Command
  fun pip(invoke: Invoke) {
    val args = invoke.parseArgs(TabArgs::class.java)
    activity.runOnUiThread {
      val site = tabs[args.id]
      if (site == null || !pipSupported) return@runOnUiThread invoke.resolve(JSObject().put("ok", false))
      // Vidéo déjà en plein écran : elle seule est affichée, la fenêtre flottante la reprend telle quelle.
      if (fullscreen != null) {
        val ok = runCatching { activity.enterPictureInPictureMode(pipParams(16.0 / 9.0)) }.getOrDefault(false)
        return@runOnUiThread invoke.resolve(JSObject().put("ok", ok))
      }
      site.view.evaluateJavascript(PIP_ENTER_JS) { result ->
        val ratio = result?.toDoubleOrNull()
        if (ratio == null || ratio <= 0.0) return@evaluateJavascript invoke.resolve(JSObject().put("ok", false))
        pipTab = site.id
        // Rien que la page, sur tout l'écran : ni interface, ni flou, ni marges.
        ui.visibility = View.INVISIBLE
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) sites.setRenderEffect(null)
        (sites.layoutParams as? FrameLayout.LayoutParams)?.let {
          it.topMargin = 0
          it.bottomMargin = 0
          sites.layoutParams = it
        }
        val ok = runCatching { activity.enterPictureInPictureMode(pipParams(ratio)) }.getOrDefault(false)
        if (!ok) leftPip()
        invoke.resolve(JSObject().put("ok", ok))
      }
    }
  }

  /** Retour de la fenêtre flottante : la page reprend sa place ; fenêtre fermée (Explore pas au premier plan), la vidéo s'arrête. */
  private fun leftPip() {
    val id = pipTab
    pipTab = null
    if (id != null) {
      tabs[id]?.view?.evaluateJavascript(PIP_EXIT_JS, null)
      ui.visibility = View.VISIBLE
      (sites.layoutParams as? FrameLayout.LayoutParams)?.let {
        it.topMargin = sitesTop
        sites.layoutParams = it
      }
      siteBottom = -1
      applyLayout()
      glassTarget?.let { setGlass(it, animate = false) }
    }
    root.postDelayed({
      val resumed = (activity as? ComponentActivity)?.lifecycle?.currentState?.isAtLeast(androidx.lifecycle.Lifecycle.State.RESUMED) != false
      if (!resumed) {
        (id ?: active)?.let { tabs[it] }?.view?.evaluateJavascript(PAUSE_MEDIA_JS, null)
        if (fullscreen != null) exitFullscreen()
      }
    }, 500L)
  }

  // ── Rechercher dans la page ──────────────────────────────────────────────────────────────────

  @Command
  fun find(invoke: Invoke) {
    val args = invoke.parseArgs(FindArgs::class.java)
    activity.runOnUiThread {
      val view = tabs[args.id]?.view
      when {
        view == null -> Unit
        args.query.isEmpty() -> {
          view.clearMatches()
          trigger("found", JSObject().put("id", args.id).put("active", 0).put("count", 0))
        }
        else -> view.findAllAsync(args.query)
      }
      invoke.resolve()
    }
  }

  @Command
  fun findNext(invoke: Invoke) {
    val args = invoke.parseArgs(FindArgs::class.java)
    activity.runOnUiThread {
      tabs[args.id]?.view?.findNext(args.forward)
      invoke.resolve()
    }
  }

  @Command
  fun findClear(invoke: Invoke) {
    val args = invoke.parseArgs(TabArgs::class.java)
    activity.runOnUiThread {
      tabs[args.id]?.view?.clearMatches()
      invoke.resolve()
    }
  }

  // ── Appui long sur un lien ou une image ──────────────────────────────────────────────────────

  private fun isWeb(url: String?) = url != null && (url.startsWith("https://") || url.startsWith("http://"))

  /** Appui long : l'interface affiche ses choix (nouvel onglet, privé, copier, partager, image…). */
  private fun pressed(id: String, view: WebView, link: String?, title: String?, image: String?) {
    if (link == null && image == null) return
    view.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
    trigger(
      "longpress",
      JSObject()
        .put("id", id)
        .put("url", link ?: JSONObject.NULL)
        .put("title", title?.take(300) ?: JSONObject.NULL)
        .put("image", image ?: JSONObject.NULL),
    )
  }

  private fun onLongPress(id: String, view: WebView): Boolean {
    val hit = view.hitTestResult
    return when (hit.type) {
      WebView.HitTestResult.SRC_ANCHOR_TYPE, WebView.HitTestResult.SRC_IMAGE_ANCHOR_TYPE -> {
        val image = if (hit.type == WebView.HitTestResult.SRC_IMAGE_ANCHOR_TYPE) hit.extra?.takeIf { isWeb(it) } else null
        val direct = if (hit.type == WebView.HitTestResult.SRC_ANCHOR_TYPE) hit.extra else null
        // Lien javascript:, mailto:… : le comportement normal de la page.
        if (direct != null && !isWeb(direct)) return false
        // Adresse et texte du lien touché (la page les donne par message).
        val handler = Handler(Looper.getMainLooper()) { msg ->
          val link = msg.data.getString("url")?.takeIf { isWeb(it) } ?: direct
          pressed(id, view, link, msg.data.getString("title")?.trim()?.ifEmpty { null }, image)
          true
        }
        view.requestFocusNodeHref(handler.obtainMessage())
        true
      }
      WebView.HitTestResult.IMAGE_TYPE -> {
        val image = hit.extra?.takeIf { isWeb(it) } ?: return false
        pressed(id, view, null, null, image)
        true
      }
      else -> false
    }
  }

  /** Télécharge une adresse (image d'un appui long) comme un téléchargement lancé par la page. */
  @Command
  fun download(invoke: Invoke) {
    val args = invoke.parseArgs(TabArgs::class.java)
    activity.runOnUiThread {
      val site = tabs[args.id]
      val url = args.url
      if (site == null || !isWeb(url)) return@runOnUiThread invoke.reject("adresse refusée")
      download(site, url!!, site.view.settings.userAgentString, null, null, 0)
      invoke.resolve()
    }
  }

  override fun onResume() {
    for (site in tabs.values) site.view.onResume()
    resumeInstall()
  }

  private fun insetsJson(): JSObject {
    val css = { v: Int -> (v / density).toDouble() }
    return JSObject().put("top", css(insetTop)).put("bottom", css(insetBottom)).put("left", css(insetLeft)).put("right", css(insetRight))
  }

  /** Barres système lues sur la fenêtre (au cas où l'interface demande avant le premier passage des insets). */
  private fun readInsets() {
    val insets = ViewCompat.getRootWindowInsets(root) ?: return
    val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
    insetTop = bars.top
    insetBottom = bars.bottom
    insetLeft = bars.left
    insetRight = bars.right
  }

  /** Cadre de l'îlot ou de la pastille dans la vue racine (px), null en plein écran. */
  private fun overlayRect(l: UiLayout): RectF? {
    if (l.mode != "overlay") return null
    val px = { v: Double -> (v * density).toInt() }
    // Cadre de l'îlot : toute la largeur moins les marges, sans dépasser `frame` (paysage), centré.
    val usable = root.width - insetLeft - insetRight
    val frameWidth = minOf(usable - 2 * px(l.margin), px(l.frame)).coerceAtLeast(0)
    val side = (usable - frameWidth) / 2
    // Clavier ouvert (recherche dans la page) : le cadre se pose au-dessus.
    val bottom = (root.height - px(l.bottom) - maxOf(insetBottom, insetIme)).toFloat()
    val top = bottom - px(l.height)
    return if (l.anchor == "bottom-right") {
      val right = (root.width - side - insetRight).toFloat()
      RectF(right - px(l.width ?: l.height), top, right, bottom)
    } else {
      val left = (insetLeft + side).toFloat()
      RectF(left, top, left + frameWidth, bottom)
    }
  }

  /** Taille et position de la vue de l'interface, d'après la dernière demande et les barres système. */
  private fun applyLayout() {
    if (!::ui.isInitialized || !::root.isInitialized) return
    val rect = overlayRect(layout)
    ui.layoutParams = if (rect == null) {
      FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT).apply {
        bottomMargin = insetIme
      }
    } else {
      FrameLayout.LayoutParams(rect.width().toInt(), rect.height().toInt(), Gravity.TOP or Gravity.START).apply {
        leftMargin = rect.left.toInt()
        topMargin = rect.top.toInt()
      }
    }
  }

  /**
   * Android 12+ : les sites passent sous la barre d'état, floutés dessous (comme sous l'îlot).
   * Avant, pas de flou possible : ils commencent sous la barre, sur sa couleur.
   */
  private val underStatusBar get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S

  /** Haut du calque des sites dans la vue racine. */
  private val sitesTop get() = if (underStatusBar) 0 else insetTop

  /** Dernière place de l'îlot (pas de la pastille) : sert à placer le bas des sites à barre fixée. */
  private var lastIsland: UiLayout? = null

  /** La page affichée a une barre fixée en bas (voir BOTTOM_BAR_JS). */
  private val activeBottomBar get() = active?.let { tabs[it] }?.bottomBar == true

  /**
   * Bas des sites : l'îlot flotte au-dessus du site, flouté dessous. Seule exception : une page avec
   * une barre fixée en bas (YouTube…) s'arrête au-dessus de l'îlot, pour que la barre reste touchable.
   * Avec la pastille ou sous un panneau, le site prend tout l'écran. Pages internes : inchangé.
   */
  private fun placeSites(l: UiLayout) {
    if (l.mode == "overlay" && l.anchor != "bottom-right") lastIsland = l
    val bottom = when {
      l.mode == "full" -> 0
      l.mode == "overlay" && !activeBottomBar -> 0
      // Barre en bas du site : il s'arrête au-dessus de l'îlot, et au même endroit sous la pastille
      // (la page ne change pas de taille à chaque passage îlot ↔ pastille, la barre reste touchable).
      l.mode == "overlay" -> overlayRect(lastIsland ?: l)?.let { (root.height - it.top + ISLAND_GAP * density).toInt() } ?: 0
      else -> return
    }
    if (bottom == siteBottom) return
    siteBottom = bottom
    quietUntil = System.currentTimeMillis() + RESIZE_QUIET_MS
    (sites.layoutParams as? FrameLayout.LayoutParams)?.let {
      it.bottomMargin = bottom
      sites.layoutParams = it
    }
  }

  /**
   * Zone floutée des sites (px, dans le calque des sites) : sous l'îlot (sous le bord du site),
   * autour de la pastille, ou tout l'écran sous un panneau. null : pas de flou.
   */
  private fun glassZoneFor(l: UiLayout): RectF? {
    val f = BLUR_FEATHER * density
    val w = root.width.toFloat()
    val h = root.height.toFloat()
    val zone = when (l.mode) {
      "full" -> RectF(-f, -f, w + f, h + f)
      "overlay" -> overlayRect(l)?.let { r ->
        if (l.anchor == "bottom-right") r
        else if (!activeBottomBar) {
          // Le site passe sous l'îlot : flouté sous lui, avec un fondu juste au-dessus.
          RectF(-f, r.top, w + f, h + f)
        } else {
          // Site arrêté au-dessus de l'îlot : le fondu s'arrête à son bord (sa barre reste lisible).
          // La zone sert de départ quand l'îlot se rétracte : le site reprend tout l'écran, flouté
          // sous l'îlot, puis le flou se resserre autour de la pastille.
          val edge = r.top - ISLAND_GAP * density
          RectF(-f, edge + f, w + f, h + f)
        }
      }
      else -> null
    }
    return zone?.apply { offset(0f, -sitesTop.toFloat()) }
  }

  /** Floute les sites sous l'interface ; d'une zone à l'autre, le flou glisse (îlot ↔ pastille ↔ panneau). */
  private fun setGlass(target: UiLayout, animate: Boolean = true) {
    if (!::root.isInitialized) return
    glassTarget = target
    placeSites(target)
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
    // Arrêter l'animation en cours sans la laisser se conclure (sa fin ne vaut plus).
    glassAnim?.let { glassAnim = null; it.cancel() }
    val to = glassZoneFor(target)
    val from = glassZone
    if (to == null) {
      glassZone = null
      paintGlass(null)
      return
    }
    if (from == null || !animate) {
      glassZone = to
      settleGlass(target, to)
      return
    }
    glassAnim = ValueAnimator.ofFloat(0f, 1f).apply {
      duration = BLUR_MS
      interpolator = PathInterpolator(0.3f, 0.7f, 0.2f, 1f)
      addUpdateListener {
        val t = it.animatedValue as Float
        val zone = RectF(
          from.left + (to.left - from.left) * t,
          from.top + (to.top - from.top) * t,
          from.right + (to.right - from.right) * t,
          from.bottom + (to.bottom - from.bottom) * t,
        )
        glassZone = zone
        paintGlass(zone)
      }
      addListener(object : android.animation.AnimatorListenerAdapter() {
        override fun onAnimationEnd(animation: android.animation.Animator) {
          if (glassAnim === animation) settleGlass(target, to)
        }
      })
      start()
    }
  }

  /**
   * Fin du passage : avec le grand îlot, la zone est sous le bord du site, donc invisible : on ne
   * calcule plus de flou (il coûte à chaque image). Elle reste retenue comme départ de la rétractation.
   */
  private fun settleGlass(target: UiLayout, zone: RectF) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
    if (target.mode == "overlay" && target.anchor != "bottom-right" && activeBottomBar) paintGlass(null) else paintGlass(zone)
  }

  /** Le calque des sites, flouté dans la zone (bords fondus) et sous la barre d'état, net ailleurs. */
  @RequiresApi(Build.VERSION_CODES.S)
  private fun paintGlass(zone: RectF?) {
    val f = BLUR_FEATHER * density
    // Sous la barre d'état : flou plein, puis fondu sur la hauteur du dégradé.
    val bar = insetTop.toFloat()
    val top = if (bar > 0f) LinearGradient(0f, 0f, 0f, bar + f, intArrayOf(Color.BLACK, Color.BLACK, Color.TRANSPARENT), floatArrayOf(0f, bar / (bar + f), 1f), Shader.TileMode.CLAMP) else null
    if (zone == null && top == null) {
      sites.setRenderEffect(null)
      return
    }
    val ramp = { from: Float, to: Float, horizontal: Boolean ->
      val edge = (f / (to - from + 2 * f)).coerceIn(0f, 0.5f)
      val (x0, y0, x1, y1) = if (horizontal) listOf(from - f, 0f, to + f, 0f) else listOf(0f, from - f, 0f, to + f)
      LinearGradient(x0, y0, x1, y1, intArrayOf(Color.TRANSPARENT, Color.BLACK, Color.BLACK, Color.TRANSPARENT), floatArrayOf(0f, edge, 1f - edge, 1f), Shader.TileMode.CLAMP)
    }
    val area = zone?.let { ComposeShader(ramp(it.top, it.bottom, false), ramp(it.left, it.right, true), BlendMode.DST_IN) }
    val mask: Shader = when {
      area != null && top != null -> ComposeShader(top, area, BlendMode.SRC_OVER)
      else -> area ?: top!!
    }
    val radius = BLUR_RADIUS * density
    val blurred = RenderEffect.createBlendModeEffect(
      RenderEffect.createBlurEffect(radius, radius, Shader.TileMode.CLAMP),
      RenderEffect.createShaderEffect(mask),
      BlendMode.DST_IN,
    )
    sites.setRenderEffect(RenderEffect.createBlendModeEffect(RenderEffect.createOffsetEffect(0f, 0f), blurred, BlendMode.SRC_OVER))
  }

  @Command
  fun glass(invoke: Invoke) {
    val args = invoke.parseArgs(UiLayout::class.java)
    activity.runOnUiThread {
      setGlass(args)
      invoke.resolve()
    }
  }

  /** Fond sous la barre d'état et couleur de ses icônes. */
  private fun applyChrome(color: Int, light: Boolean) {
    root.setBackgroundColor(color)
    // Barre d'état transparente : l'interface (pages internes) et les sites (Android 12+) passent dessous.
    @Suppress("DEPRECATION")
    activity.window.statusBarColor = if (underStatusBar) Color.TRANSPARENT else color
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
    activity.runOnUiThread {
      readInsets()
      invoke.resolve(insetsJson())
    }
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
      glassTarget?.let { setGlass(it, animate = false) }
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

  /** Cercle « tirer pour recharger » : il part de sous la barre d'état (les sites passent dessous). */
  private fun placeRefresh(frame: SwipeRefreshLayout) {
    val bar = insetTop - sitesTop
    frame.setProgressViewOffset(false, bar - (40 * density).toInt(), bar + (36 * density).toInt())
  }

  /** Regarde (après ces délais) si la page a une barre fixée en bas, et replace le site s'il le faut. */
  private fun checkBottomBar(id: String, vararg delays: Long) {
    for (delay in delays) root.postDelayed({
      val site = tabs[id] ?: return@postDelayed
      site.view.evaluateJavascript(BOTTOM_BAR_JS) { result ->
        val bar = result == "true"
        if (bar == site.bottomBar) return@evaluateJavascript
        site.bottomBar = bar
        if (id == active) glassTarget?.let { setGlass(it, animate = false) }
      }
    }, delay)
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
    autoPip(false)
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
    val pageHost = java.util.concurrent.atomic.AtomicReference<String?>(null)
    val pageBlocked = java.util.concurrent.atomic.AtomicLong()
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
    frame.setSize(SwipeRefreshLayout.DEFAULT)
    placeRefresh(frame)
    frame.setOnRefreshListener { view.reload() }
    // Position du bloc intérieur qui défile (INNER_SCROLL_JS) : recharger seulement s'il est en haut.
    val innerY = DoubleArray(1)
    frame.setOnChildScrollUpCallback { _, _ -> innerY[0] > 0.5 || view.canScrollVertically(-1) }
    frame.addView(view, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))

    view.webViewClient = object : WebViewClient() {
      override fun shouldOverrideUrlLoading(v: WebView, request: WebResourceRequest): Boolean =
        openExternally(v, request)

      // Bloqueur : les requêtes vers les domaines de pub et de pistage reçoivent une réponse vide.
      // Jamais la page elle-même (lien suivi ou adresse tapée).
      override fun shouldInterceptRequest(v: WebView, request: WebResourceRequest): WebResourceResponse? =
        if (!request.isForMainFrame && blocker.shouldBlock(request.url.host, pageHost.get())) {
          pageBlocked.incrementAndGet()
          WebResourceResponse("text/plain", "utf-8", ByteArrayInputStream(ByteArray(0)))
        } else {
          null
        }

      override fun onPageStarted(v: WebView, url: String, favicon: Bitmap?) {
        innerY[0] = 0.0
        val host = Uri.parse(url).host
        if (host != pageHost.get()) pageBlocked.set(0)
        pageHost.set(host)
        trigger("loading", JSObject().put("id", id).put("url", url))
      }

      override fun onPageFinished(v: WebView, url: String) {
        frame.isRefreshing = false
        v.evaluateJavascript(INNER_SCROLL_JS, null)
        trigger("loaded", JSObject().put("id", id).put("url", url))
        checkBottomBar(id, 0L, 1200L)
      }

      override fun doUpdateVisitedHistory(v: WebView, url: String, isReload: Boolean) {
        pageHost.set(Uri.parse(url).host)
        trigger("url", JSObject().put("id", id).put("url", url))
        checkBottomBar(id, 600L)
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
        autoPip(true)
      }

      override fun onHideCustomView() {
        exitFullscreen()
      }
    }

    // Sens du défilement, filtré par ScrollGate (24 px dans le même sens, ou retour en haut).
    val gate = ScrollGate(SCROLL_STEP)
    val report = { y: Int, dy: Float ->
      if (id == active && System.currentTimeMillis() >= quietUntil) {
        gate.onScroll(y, dy)?.let { e ->
          trigger("scroll", JSObject().put("id", id).put("direction", e.direction).put("atTop", e.atTop))
          // Une barre peut apparaître après le chargement (fenêtre d'accueil fermée, page d'application).
          checkBottomBar(id, 300L)
        }
      }
    }
    view.setOnScrollChangeListener { _, _, y, _, oldY -> report(y, (y - oldY) / density) }
    view.setFindListener { current, count, done ->
      if (done) trigger("found", JSObject().put("id", id).put("active", if (count > 0) current + 1 else 0).put("count", count))
    }
    view.setOnLongClickListener { onLongPress(id, view) }
    // Après un appui (fenêtre d'accueil fermée, menu…), une barre du bas a pu apparaître ou disparaître.
    view.setOnTouchListener { _, event ->
      if (event.actionMasked == MotionEvent.ACTION_UP) checkBottomBar(id, 400L, 1200L)
      false
    }
    // Seule méthode exposée aux pages : signaler un défilement (au pire, une page fait bouger l'îlot).
    view.addJavascriptInterface(object {
      @JavascriptInterface
      fun scroll(y: Double, dy: Double) {
        root.post {
          innerY[0] = y
          report(y.toInt(), dy.toFloat())
        }
      }
    }, "ExploreScroll")
    // Fichier blob: relu par la page à la demande d'Explore (jeton du téléchargement en cours).
    view.addJavascriptInterface(object {
      @JavascriptInterface
      fun save(token: String, dataUrl: String, name: String) {
        root.post {
          val site = tabs[id] ?: return@post
          val url = site.blobTokens.remove(token) ?: return@post
          val file = DataUrl.decode(dataUrl)
          val fileName = DataUrl.safeName(name.ifBlank { site.downloadName }, file?.mime)
          if (file == null) failDownload(id, url, fileName) else savePageFile(id, url, fileName, file)
        }
      }

      @JavascriptInterface
      fun named(name: String) {
        root.post { tabs[id]?.downloadName = name.take(200).ifBlank { null } }
      }

      @JavascriptInterface
      fun fail(token: String) {
        root.post { tabs[id]?.blobTokens?.remove(token)?.let { failDownload(id, it, DataUrl.safeName(null, null)) } }
      }
    }, "ExploreDownload")

    frame.visibility = if (id == active) View.VISIBLE else View.GONE
    sites.addView(frame, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
    val site = Site(id, view, frame, incognito, pageHost, pageBlocked)
    view.setDownloadListener { url, userAgent, disposition, mime, length -> download(site, url, userAgent, disposition, mime, length) }
    return site
  }
}
