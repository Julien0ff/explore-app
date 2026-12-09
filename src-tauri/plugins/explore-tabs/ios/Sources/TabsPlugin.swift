import Tauri
import UIKit
import WebKit

// Explore mobile, iPhone : le même contrat que TabsPlugin.kt. Chaque onglet est une WKWebView placée
// sous la vue de l'interface (Tauri). L'interface ne couvre que l'îlot ou la pastille, sauf quand elle
// peint une page interne ou un panneau : elle passe alors en plein écran. Unités : points (= px CSS).

struct OpenArgs: Decodable {
  let id: String
  let url: String?
  let incognito: Bool?
}

struct SitesArgs: Decodable {
  let sites: [String]?
}

struct TabArgs: Decodable {
  let id: String
  let url: String?
}

struct ShowArgs: Decodable {
  let id: String?
}

struct ActionArgs: Decodable {
  let id: String
  let type: String
}

struct FindArgs: Decodable {
  let id: String
  let query: String?
  let forward: Bool?
}

struct BackArgs: Decodable {
  let fromUi: Bool?
}

struct ChromeArgs: Decodable {
  let color: String
  let light: Bool?
}

/// Place de l'interface : plein écran, ou un cadre ancré en bas (îlot, pastille). Mode « none » : pas de flou.
struct UiLayout: Decodable {
  let mode: String
  let anchor: String?
  let width: Double?
  let frame: Double?
  let height: Double?
  let margin: Double?
  let bottom: Double?
}

struct BlocklistArgs: Decodable {
  let enabled: Bool?
  let domains: [String]?
}

struct PathArgs: Decodable {
  let path: String
}

struct UrlArgs: Decodable {
  let url: String
  let title: String?
}

private let SCROLL_STEP = 24.0
private let THUMB_WIDTH: CGFloat = 360
private let BLUR_FEATHER: CGFloat = 22
private let BLUR_SECONDS = 0.24
private let ISLAND_GAP: CGFloat = 8
private let RESIZE_QUIET: TimeInterval = 0.4
private let DOWNLOAD_PREFIX = "download:"
private let RULES_ID = "explore-shield"

/// Barre fixée en bas de la page (YouTube, Instagram, barres qui flottent un peu au-dessus du bord) :
/// l'îlot ne doit pas la couvrir. Même test qu'Android.
/// Vidéo flottante : la vidéo qui joue (sinon la première) passe en image dans l'image ; un second appel l'en sort.
private let PIP_JS = """
(function(){var vs=[].slice.call(document.querySelectorAll('video'));var v=vs.filter(function(x){return !x.paused})[0]||vs[0];
if(!v)return false;if(v.webkitPresentationMode==='picture-in-picture'){v.webkitSetPresentationMode('inline');return true}
if(v.webkitSupportsPresentationMode&&v.webkitSupportsPresentationMode('picture-in-picture')){v.webkitSetPresentationMode('picture-in-picture');return true}
if(v.requestPictureInPicture){v.requestPictureInPicture();return true}return false})()
"""

private let BOTTOM_BAR_JS = """
(function(){var h=innerHeight,w=innerWidth,hit=false;
[6,24,44].forEach(function(d){[0.15,0.5,0.85].forEach(function(f){if(hit)return;var els=document.elementsFromPoint(w*f,h-d);
for(var i=0;i<els.length&&!hit;i++){for(var e=els[i];e&&e!==document.body&&e!==document.documentElement;e=e.parentElement){
var p=getComputedStyle(e).position;if(p==='fixed'||p==='sticky'){var r=e.getBoundingClientRect();
if(r.bottom>=h-56&&r.top>h*0.6&&r.height<h*0.3&&r.width>w*0.6)hit=true;break;}}}})});return hit;})()
"""

/// Pages qui défilent dans un bloc intérieur : son défilement est signalé à Explore (pastille). Même script qu'Android.
private let INNER_SCROLL_JS = """
(function(){if(window.__exploreScroll)return;window.__exploreScroll=1;
var last=new WeakMap();document.addEventListener('scroll',function(e){var t=e.target;
if(!t||t===document||t===document.documentElement||t===document.body||!t.getBoundingClientRect)return;
if(t.clientHeight<innerHeight*0.5)return;var y=t.scrollTop,p=last.has(t)?last.get(t):y;last.set(t,y);
window.webkit.messageHandlers.exploreScroll.postMessage([y,y-p]);},{capture:true,passive:true});})()
"""

/// Relais sans référence forte vers le plugin (WKUserContentController retient ses destinataires).
private final class ScrollRelay: NSObject, WKScriptMessageHandler {
  weak var plugin: TabsPlugin?
  init(_ plugin: TabsPlugin) { self.plugin = plugin }
  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    guard let values = message.body as? [Double], values.count == 2, let view = message.webView else { return }
    plugin?.innerScroll(view, y: values[0], dy: values[1])
  }
}

/// Vue racine : prévient quand sa taille ou ses marges de sécurité changent.
private final class HostView: UIView {
  var onLayout: (() -> Void)?
  var onInsets: (() -> Void)?

  override func layoutSubviews() {
    super.layoutSubviews()
    onLayout?()
  }

  override func safeAreaInsetsDidChange() {
    super.safeAreaInsetsDidChange()
    onInsets?()
  }
}

private final class Site {
  let id: String
  let view: WKWebView
  let incognito: Bool
  var bottomBar = false
  let gate = ScrollGate(step: SCROLL_STEP)
  var lastY: Double = 0
  /// Position du bloc intérieur qui défile (INNER_SCROLL_JS).
  var innerY: Double = 0
  var observers: [NSKeyValueObservation] = []

  init(id: String, view: WKWebView, incognito: Bool) {
    self.id = id
    self.view = view
    self.incognito = incognito
  }
}

class TabsPlugin: Plugin, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate, UIDocumentInteractionControllerDelegate, UIGestureRecognizerDelegate {
  private weak var ui: WKWebView?
  private let host = HostView()
  private let sites = UIView()
  private let glass = UIVisualEffectView(effect: UIBlurEffect(style: .systemUltraThinMaterialDark))
  private let glassMask = CAGradientLayer()
  private var tabs: [String: Site] = [:]
  private var active: String?
  private var layout = UiLayout(mode: "full", anchor: nil, width: nil, frame: nil, height: nil, margin: nil, bottom: nil)
  private var glassTarget: UiLayout?
  private var siteBottom: CGFloat = 0
  private var quietUntil = Date.distantPast
  private var windows = 0
  private var privateStore: WKWebsiteDataStore?
  private var rules: WKContentRuleList?
  private var rulesKey = ""
  private var shieldOn = true
  private var shieldDomains: [String] = []
  private var shieldExceptionSites: [String] = []
  private var downloads: [ObjectIdentifier: (tab: String, url: String, name: String, file: URL)] = [:]
  private var preview: UIDocumentInteractionController?
  private var installed = false

  // MARK: Installation

  @objc public override func load(webview: WKWebView) {
    ui = webview
    DispatchQueue.main.async { self.install(attempt: 0) }
  }

  /// La vue de l'interface est glissée dans notre vue racine, au-dessus du calque des sites.
  private func install(attempt: Int) {
    guard !installed, let ui = ui else { return }
    guard let parent = ui.superview else {
      if attempt < 50 { DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) { self.install(attempt: attempt + 1) } }
      return
    }
    installed = true
    host.frame = parent.bounds
    host.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    host.backgroundColor = UIColor(red: 13 / 255, green: 20 / 255, blue: 38 / 255, alpha: 1)
    parent.insertSubview(host, aboveSubview: ui)
    ui.removeFromSuperview()

    sites.backgroundColor = .clear
    host.addSubview(sites)
    glass.isUserInteractionEnabled = false
    glass.isHidden = true
    glassMask.colors = [UIColor.clear.cgColor, UIColor.black.cgColor, UIColor.black.cgColor]
    glass.layer.mask = glassMask
    host.addSubview(glass)
    host.addSubview(ui)

    ui.isOpaque = false
    ui.backgroundColor = .clear
    ui.scrollView.backgroundColor = .clear
    ui.scrollView.contentInsetAdjustmentBehavior = .never

    host.onLayout = { [weak self] in
      guard let self = self else { return }
      self.applyLayout()
      self.placeSitesFrame()
      if let target = self.glassTarget { self.setGlass(target, animate: false) }
    }
    host.onInsets = { [weak self] in
      guard let self = self else { return }
      self.trigger("insets", data: self.insetsJson())
      self.host.setNeedsLayout()
    }
    host.setNeedsLayout()
  }

  private func insetsJson() -> JSObject {
    let i = host.safeAreaInsets
    return ["top": Double(i.top), "bottom": Double(i.bottom), "left": Double(i.left), "right": Double(i.right)]
  }

  // MARK: Mise en page

  /// Cadre de l'îlot ou de la pastille dans la vue racine, nil en plein écran.
  private func overlayRect(_ l: UiLayout) -> CGRect? {
    guard l.mode == "overlay" else { return nil }
    let i = host.safeAreaInsets
    let usable = host.bounds.width - i.left - i.right
    let frameWidth = max(0, min(usable - 2 * CGFloat(l.margin ?? 0), CGFloat(l.frame ?? 520)))
    let side = (usable - frameWidth) / 2
    let height = CGFloat(l.height ?? 0)
    let bottom = host.bounds.height - CGFloat(l.bottom ?? 0) - i.bottom
    let top = bottom - height
    if l.anchor == "bottom-right" {
      let right = host.bounds.width - side - i.right
      let width = CGFloat(l.width ?? l.height ?? 0)
      return CGRect(x: right - width, y: top, width: width, height: height)
    }
    return CGRect(x: i.left + side, y: top, width: frameWidth, height: height)
  }

  private func applyLayout() {
    ui?.frame = overlayRect(layout) ?? host.bounds
  }

  private var lastIsland: UiLayout?

  private var activeBottomBar: Bool { active.flatMap { tabs[$0] }?.bottomBar == true }

  /// Le site s'arrête au-dessus de l'îlot seulement s'il a une barre fixée en bas ; sinon il passe dessous.
  private func placeSites(_ l: UiLayout) {
    if l.mode == "overlay" && l.anchor != "bottom-right" { lastIsland = l }
    var bottom: CGFloat = 0
    switch l.mode {
    case "full": bottom = 0
    case "overlay":
      // Barre en bas du site : au-dessus de l'îlot, et au même endroit sous la pastille.
      if activeBottomBar, let r = overlayRect(lastIsland ?? l) {
        bottom = host.bounds.height - r.minY + ISLAND_GAP
      }
    default: return
    }
    if bottom == siteBottom { return }
    siteBottom = bottom
    quietUntil = Date().addingTimeInterval(RESIZE_QUIET)
    placeSitesFrame()
  }

  private func placeSitesFrame() {
    let top = host.safeAreaInsets.top
    sites.frame = CGRect(x: 0, y: top, width: host.bounds.width, height: max(0, host.bounds.height - top - siteBottom))
    for site in tabs.values { site.view.frame = sites.bounds }
  }

  /// Zone floutée (dans la vue racine) : sous l'îlot, autour de la pastille, ou tout l'écran sous un panneau.
  private func glassZone(_ l: UiLayout) -> CGRect? {
    let f = BLUR_FEATHER
    let w = host.bounds.width
    let h = host.bounds.height
    switch l.mode {
    case "full":
      return CGRect(x: 0, y: 0, width: w, height: h)
    case "overlay":
      guard let r = overlayRect(l) else { return nil }
      if l.anchor == "bottom-right" { return r.insetBy(dx: -f, dy: -f) }
      // Site arrêté au-dessus de l'îlot : rien à flouter (le site ne passe pas dessous).
      if activeBottomBar { return nil }
      return CGRect(x: 0, y: r.minY - f, width: w, height: h - r.minY + f)
    default:
      return nil
    }
  }

  /// Flou des sites sous l'interface ; d'une zone à l'autre, il glisse (îlot ↔ pastille ↔ panneau).
  private func setGlass(_ target: UiLayout, animate: Bool = true) {
    glassTarget = target
    placeSites(target)
    guard let zone = glassZone(target), active != nil else {
      glass.isHidden = true
      return
    }
    let feather = min(0.5, BLUR_FEATHER / max(zone.height, 1))
    let apply = {
      self.glass.frame = zone
      self.glassMask.frame = self.glass.bounds
      self.glassMask.locations = [0, NSNumber(value: Double(feather)), 1]
    }
    if glass.isHidden || !animate {
      CATransaction.begin()
      CATransaction.setDisableActions(true)
      apply()
      CATransaction.commit()
      glass.isHidden = false
    } else {
      CATransaction.begin()
      CATransaction.setAnimationDuration(BLUR_SECONDS)
      UIView.animate(withDuration: BLUR_SECONDS, delay: 0, options: [.curveEaseOut], animations: apply)
      CATransaction.commit()
    }
  }

  // MARK: Commandes de mise en page

  @objc public func setUi(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(UiLayout.self)
    DispatchQueue.main.async {
      self.layout = args
      self.applyLayout()
      invoke.resolve()
    }
  }

  @objc public func glass(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(UiLayout.self)
    DispatchQueue.main.async {
      self.setGlass(args)
      invoke.resolve()
    }
  }

  @objc public func chrome(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(ChromeArgs.self)
    DispatchQueue.main.async {
      if let color = UIColor(hex: args.color) { self.host.backgroundColor = color }
      // Icônes de la barre d'état : sombres sur un thème clair.
      self.host.window?.overrideUserInterfaceStyle = (args.light ?? false) ? .light : .dark
      invoke.resolve()
    }
  }

  @objc public func insets(_ invoke: Invoke) {
    DispatchQueue.main.async {
      let i = self.host.safeAreaInsets
      invoke.resolve(["top": Double(i.top), "bottom": Double(i.bottom), "left": Double(i.left), "right": Double(i.right)])
    }
  }

  /// L'écran de lancement d'iOS est géré par le système : rien à faire.
  @objc public func ready(_ invoke: Invoke) {
    invoke.resolve()
  }

  /// Pas d'équivalent sur iPhone (et pas de bouton retour système).
  @objc public func minimize(_ invoke: Invoke) {
    invoke.resolve()
  }

  @objc public func back(_ invoke: Invoke) throws {
    _ = try invoke.parseArgs(BackArgs.self)
    DispatchQueue.main.async {
      let view = self.active.flatMap { self.tabs[$0] }?.view
      if let view = view, BackRoute.siteBack(mode: self.layout.mode, canGoBack: view.canGoBack) {
        view.goBack()
        invoke.resolve(["handled": true])
      } else {
        invoke.resolve(["handled": false])
      }
    }
  }

  // MARK: Onglets

  @objc public func open(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(OpenArgs.self)
    DispatchQueue.main.async {
      let site = self.tabs[args.id] ?? self.createSite(id: args.id, incognito: args.incognito ?? false, configuration: nil)
      self.tabs[args.id] = site
      if let raw = args.url, let url = URL(string: raw) { site.view.load(URLRequest(url: url)) }
      invoke.resolve()
    }
  }

  @objc public func navigate(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(TabArgs.self)
    DispatchQueue.main.async {
      guard let site = self.tabs[args.id], let raw = args.url, let url = URL(string: raw) else {
        return invoke.reject("onglet inconnu : \(args.id)")
      }
      site.view.load(URLRequest(url: url))
      invoke.resolve()
    }
  }

  @objc public func show(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(ShowArgs.self)
    DispatchQueue.main.async {
      self.active = args.id
      for (key, site) in self.tabs { site.view.isHidden = key != self.active }
      if let target = self.glassTarget { self.setGlass(target, animate: false) }
      invoke.resolve()
    }
  }

  @objc public func close(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(TabArgs.self)
    DispatchQueue.main.async {
      if let site = self.tabs.removeValue(forKey: args.id) { self.destroy(site) }
      if self.active == args.id { self.active = nil }
      invoke.resolve()
    }
  }

  @objc public func action(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(ActionArgs.self)
    DispatchQueue.main.async {
      let view = self.tabs[args.id]?.view
      switch args.type {
      case "back": if view?.canGoBack == true { view?.goBack() }
      case "forward": if view?.canGoForward == true { view?.goForward() }
      case "reload": view?.reload()
      case "stop": view?.stopLoading()
      default: break
      }
      invoke.resolve()
    }
  }

  @objc public func url(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(TabArgs.self)
    DispatchQueue.main.async {
      if let url = self.tabs[args.id]?.view.url?.absoluteString {
        invoke.resolve(["url": url])
      } else {
        invoke.resolve(["url": NSNull()])
      }
    }
  }

  /// Miniature JPEG de la page affichée (data URL), pour la vue des onglets.
  @objc public func capture(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(TabArgs.self)
    DispatchQueue.main.async {
      guard let view = self.tabs[args.id]?.view, !view.isHidden, view.bounds.width > 0 else {
        return invoke.resolve(["data": NSNull()])
      }
      let config = WKSnapshotConfiguration()
      config.snapshotWidth = NSNumber(value: Double(THUMB_WIDTH))
      view.takeSnapshot(with: config) { image, _ in
        if let jpeg = image?.jpegData(compressionQuality: 0.72) {
          invoke.resolve(["data": "data:image/jpeg;base64," + jpeg.base64EncodedString()])
        } else {
          invoke.resolve(["data": NSNull()])
        }
      }
    }
  }

  private func dataStore(incognito: Bool) -> WKWebsiteDataStore {
    guard incognito else { return .default() }
    if let store = privateStore { return store }
    let store = WKWebsiteDataStore.nonPersistent()
    privateStore = store
    return store
  }

  private func createSite(id: String, incognito: Bool, configuration: WKWebViewConfiguration?) -> Site {
    let config = configuration ?? {
      let c = WKWebViewConfiguration()
      c.websiteDataStore = dataStore(incognito: incognito)
      c.allowsInlineMediaPlayback = true
      c.allowsPictureInPictureMediaPlayback = true
      c.mediaTypesRequiringUserActionForPlayback = .all
      // Comme Safari : certains sites (Google) servent moins bien une vue web sans ce suffixe.
      c.applicationNameForUserAgent = "Version/17.0 Mobile/15E148 Safari/604.1"
      // Fenêtres seulement sur un geste de l'utilisateur (pas de popups).
      c.preferences.javaScriptCanOpenWindowsAutomatically = false
      return c
    }()
    if configuration == nil {
      if let rules = rules { config.userContentController.add(rules) }
      // Les fenêtres ouvertes par un site reprennent sa configuration (script et relais compris).
      config.userContentController.addUserScript(WKUserScript(source: INNER_SCROLL_JS, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
      config.userContentController.add(ScrollRelay(self), name: "exploreScroll")
    }
    let view = WKWebView(frame: sites.bounds, configuration: config)
    view.navigationDelegate = self
    view.uiDelegate = self
    view.allowsBackForwardNavigationGestures = true
    view.scrollView.contentInsetAdjustmentBehavior = .never
    view.isHidden = id != active
    let site = Site(id: id, view: view, incognito: incognito)

    // Après un appui (fenêtre d'accueil fermée, menu…), une barre du bas a pu apparaître ou disparaître.
    let tap = UITapGestureRecognizer(target: self, action: #selector(pageTapped(_:)))
    tap.cancelsTouchesInView = false
    tap.delegate = self
    view.addGestureRecognizer(tap)

    let refresh = UIRefreshControl()
    refresh.addAction(UIAction { [weak view] _ in view?.reload() }, for: .valueChanged)
    view.scrollView.refreshControl = refresh

    site.observers = [
      view.observe(\.url, options: [.new]) { [weak self] v, _ in
        guard let url = v.url?.absoluteString else { return }
        self?.trigger("url", data: ["id": id, "url": url])
        self?.checkBottomBar(id, delays: [0.6])
      },
      view.observe(\.title, options: [.new]) { [weak self] v, _ in
        self?.trigger("title", data: ["id": id, "title": v.title ?? ""])
      },
      view.scrollView.observe(\.contentOffset, options: [.new]) { [weak self, weak site] scroll, _ in
        guard let self = self, let site = site, id == self.active, Date() >= self.quietUntil else { return }
        let y = Double(scroll.contentOffset.y)
        let dy = y - site.lastY
        site.lastY = y
        if scroll.isTracking || scroll.isDecelerating, let e = site.gate.onScroll(y: y, dy: dy) {
          self.trigger("scroll", data: ["id": id, "direction": e.direction, "atTop": e.atTop])
          self.checkBottomBar(id, delays: [0.3])
        }
      },
    ]
    sites.addSubview(view)
    return site
  }

  /// Défilement d'un bloc intérieur de la page : même filtre que le défilement de la page.
  func innerScroll(_ view: WKWebView, y: Double, dy: Double) {
    guard let site = site(for: view) else { return }
    site.innerY = y
    guard site.id == active, Date() >= quietUntil, let e = site.gate.onScroll(y: y, dy: dy) else { return }
    trigger("scroll", data: ["id": site.id, "direction": e.direction, "atTop": e.atTop])
    checkBottomBar(site.id, delays: [0.3])
  }

  @objc private func pageTapped(_ gesture: UITapGestureRecognizer) {
    guard let view = gesture.view as? WKWebView, let site = site(for: view) else { return }
    checkBottomBar(site.id, delays: [0.4, 1.2])
  }

  func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }

  private func destroy(_ site: Site) {
    site.observers.forEach { $0.invalidate() }
    site.view.stopLoading()
    site.view.removeFromSuperview()
    // Dernier onglet privé fermé : son stockage (cookies, cache) disparaît avec lui.
    if site.incognito && !tabs.values.contains(where: { $0.incognito }) { privateStore = nil }
  }

  private func site(for view: WKWebView) -> Site? { tabs.values.first { $0.view === view } }

  private func checkBottomBar(_ id: String, delays: [Double]) {
    for delay in delays {
      DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
        guard let site = self.tabs[id] else { return }
        site.view.evaluateJavaScript(BOTTOM_BAR_JS) { result, _ in
          let bar = (result as? Bool) == true
          if bar == site.bottomBar { return }
          site.bottomBar = bar
          if id == self.active, let target = self.glassTarget { self.setGlass(target, animate: false) }
        }
      }
    }
  }

  // MARK: Navigation

  func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    guard let url = action.request.url, let scheme = url.scheme?.lowercased() else { return decisionHandler(.allow) }
    if WebLink.inPage.contains(scheme) { return decisionHandler(.allow) }
    // mailto:, tel:, applications : confiés au système, seulement sur un lien touché dans la page principale.
    if action.navigationType == .linkActivated && action.targetFrame?.isMainFrame != false {
      UIApplication.shared.open(url)
    }
    decisionHandler(.cancel)
  }

  func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
    decisionHandler(response.canShowMIMEType ? .allow : .download)
  }

  func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
    download.delegate = self
    if let site = site(for: webView) { pendingTab[ObjectIdentifier(download)] = site.id }
  }

  func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
    download.delegate = self
    if let site = site(for: webView) { pendingTab[ObjectIdentifier(download)] = site.id }
  }

  func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
    guard let site = site(for: webView) else { return }
    trigger("loading", data: ["id": site.id, "url": webView.url?.absoluteString ?? ""])
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    guard let site = site(for: webView) else { return }
    webView.scrollView.refreshControl?.endRefreshing()
    trigger("loaded", data: ["id": site.id, "url": webView.url?.absoluteString ?? ""])
    checkBottomBar(site.id, delays: [0, 1.2])
  }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    webView.scrollView.refreshControl?.endRefreshing()
    guard let site = site(for: webView) else { return }
    trigger("loaded", data: ["id": site.id, "url": webView.url?.absoluteString ?? ""])
  }

  func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
    self.webView(webView, didFail: navigation, withError: error)
  }

  // target=_blank et window.open : un vrai onglet rattaché au site (window.opener compris).
  func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
    guard let parent = site(for: webView) else { return nil }
    windows += 1
    let childId = "w\(windows)"
    let child = createSite(id: childId, incognito: parent.incognito, configuration: configuration)
    tabs[childId] = child
    trigger("opened", data: ["id": childId, "url": "", "opener": parent.id])
    return child.view
  }

  /// Appui long sur un lien : les choix d'Explore (nouvel onglet, arrière-plan, privé), copier, partager.
  func webView(_ webView: WKWebView, contextMenuConfigurationForElement elementInfo: WKContextMenuElementInfo, completionHandler: @escaping (UIContextMenuConfiguration?) -> Void) {
    guard let url = elementInfo.linkURL, ["http", "https"].contains(url.scheme?.lowercased() ?? ""), let site = site(for: webView) else {
      return completionHandler(nil)
    }
    let fr = self.fr
    let open = { [weak self] (mode: String) in
      self?.trigger("linkopen", data: ["id": site.id, "url": url.absoluteString, "mode": mode])
    }
    let menu = UIMenu(title: url.absoluteString, children: [
      UIAction(title: fr ? "Ouvrir dans un nouvel onglet" : "Open in new tab", image: UIImage(systemName: "plus.square.on.square")) { _ in open("tab") },
      UIAction(title: fr ? "Ouvrir en arrière-plan" : "Open in background", image: UIImage(systemName: "square.on.square")) { _ in open("background") },
      UIAction(title: fr ? "Ouvrir dans un onglet privé" : "Open in private tab", image: UIImage(systemName: "eye.slash")) { _ in open("private") },
      UIAction(title: fr ? "Copier le lien" : "Copy link", image: UIImage(systemName: "doc.on.doc")) { _ in UIPasteboard.general.url = url },
      UIAction(title: fr ? "Partager…" : "Share…", image: UIImage(systemName: "square.and.arrow.up")) { [weak self] _ in self?.presentShare(url) },
    ])
    completionHandler(UIContextMenuConfiguration(identifier: nil, previewProvider: nil) { _ in menu })
  }

  func webViewDidClose(_ webView: WKWebView) {
    guard let site = site(for: webView) else { return }
    trigger("closed", data: ["id": site.id])
  }

  private var presenter: UIViewController? {
    var top = host.window?.rootViewController
    while let next = top?.presentedViewController { top = next }
    return top
  }

  func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
    let alert = UIAlertController(title: frame.request.url?.host, message: message, preferredStyle: .alert)
    alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
    guard let presenter = presenter else { return completionHandler() }
    presenter.present(alert, animated: true)
  }

  func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
    let alert = UIAlertController(title: frame.request.url?.host, message: message, preferredStyle: .alert)
    alert.addAction(UIAlertAction(title: fr ? "Annuler" : "Cancel", style: .cancel) { _ in completionHandler(false) })
    alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
    guard let presenter = presenter else { return completionHandler(false) }
    presenter.present(alert, animated: true)
  }

  // MARK: Bloqueur de pubs

  @objc public func blocklist(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(BlocklistArgs.self)
    let enabled = args.enabled ?? true
    let domains = args.domains ?? []
    // Sur iPhone, WebKit ne dit pas combien de requêtes il bloque : pas de compteur.
    invoke.resolve(["blocked": 0])
    DispatchQueue.main.async {
      self.shieldOn = enabled
      self.shieldDomains = domains
      self.compileRules()
    }
  }

  /// Sites où le bouclier est coupé : une règle qui annule les blocages sur leurs pages.
  @objc public func shieldExceptions(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(SitesArgs.self)
    invoke.resolve()
    DispatchQueue.main.async {
      self.shieldExceptionSites = args.sites ?? []
      self.compileRules()
    }
  }

  /// WebKit ne compte pas les requêtes bloquées.
  @objc public func pageBlocked(_ invoke: Invoke) {
    invoke.resolve(["blocked": NSNull()])
  }

  private func compileRules() {
    let domains = shieldDomains
    let exceptions = shieldExceptionSites.sorted()
    let key = "\(shieldOn)-\(domains.count)-\(domains.first ?? "")-\(domains.last ?? "")-\(exceptions.joined(separator: ","))"
    do {
      if key == self.rulesKey { return }
      self.rulesKey = key
      guard shieldOn, !domains.isEmpty else { return self.applyRules(nil) }
      let json = ShieldRules.json(domains: domains, exceptions: exceptions)
      WKContentRuleListStore.default().compileContentRuleList(forIdentifier: RULES_ID, encodedContentRuleList: json) { list, error in
        DispatchQueue.main.async {
          if let error = error { Logger.error("bouclier : \(error.localizedDescription)") }
          if key == self.rulesKey { self.applyRules(list) }
        }
      }
    }
  }

  private func applyRules(_ list: WKContentRuleList?) {
    for site in tabs.values {
      if let old = rules { site.view.configuration.userContentController.remove(old) }
      if let list = list { site.view.configuration.userContentController.add(list) }
    }
    rules = list
  }

  // MARK: Liens, partage, navigateur par défaut

  /// Les liens explore:// arrivent par Rust (évènement deep-link) : rien en attente ici.
  @objc public func takeLinks(_ invoke: Invoke) {
    invoke.resolve(["links": [String]()])
  }

  /// Page de connexion (Google refuse les vues web intégrées) : dans Safari.
  @objc public func openOutside(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(UrlArgs.self)
    guard let url = URL(string: args.url), url.scheme == "https" else { return invoke.reject("https seulement") }
    DispatchQueue.main.async {
      UIApplication.shared.open(url) { ok in ok ? invoke.resolve() : invoke.reject("Safari indisponible") }
    }
  }

  @objc public func share(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(UrlArgs.self)
    DispatchQueue.main.async {
      if let url = URL(string: args.url) { self.presentShare(url) }
      invoke.resolve()
    }
  }

  private func presentShare(_ url: URL) {
    guard let presenter = presenter else { return }
    let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
    sheet.popoverPresentationController?.sourceView = host
    sheet.popoverPresentationController?.sourceRect = CGRect(x: host.bounds.midX, y: host.bounds.maxY - 80, width: 1, height: 1)
    presenter.present(sheet, animated: true)
  }

  // MARK: Rechercher dans la page (barre de recherche d'iOS 16 et plus)

  @objc public func find(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(FindArgs.self)
    DispatchQueue.main.async {
      guard let view = self.tabs[args.id]?.view else { return invoke.resolve(["native": false]) }
      if #available(iOS 16.0, *) {
        view.isFindInteractionEnabled = true
        view.findInteraction?.presentFindNavigator(showingReplace: false)
        invoke.resolve(["native": true])
      } else {
        invoke.resolve(["native": false])
      }
    }
  }

  @objc public func findNext(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(FindArgs.self)
    DispatchQueue.main.async {
      if #available(iOS 16.0, *), let find = self.tabs[args.id]?.view.findInteraction {
        if args.forward ?? true { find.findNext() } else { find.findPrevious() }
      }
      invoke.resolve()
    }
  }

  @objc public func findClear(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(TabArgs.self)
    DispatchQueue.main.async {
      if #available(iOS 16.0, *) { self.tabs[args.id]?.view.findInteraction?.dismissFindNavigator() }
      invoke.resolve()
    }
  }

  // MARK: Vidéo flottante (image dans l'image de WebKit)

  @objc public func pip(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(TabArgs.self)
    DispatchQueue.main.async {
      guard let view = self.tabs[args.id]?.view else { return invoke.resolve(["ok": false]) }
      view.evaluateJavaScript(PIP_JS) { result, _ in
        invoke.resolve(["ok": (result as? Bool) ?? false])
      }
    }
  }

  /// Image d'un appui long, ou fichier à télécharger depuis l'interface.
  @objc public func download(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(TabArgs.self)
    DispatchQueue.main.async {
      guard let view = self.tabs[args.id]?.view, let raw = args.url, let url = URL(string: raw), ["http", "https"].contains(url.scheme?.lowercased() ?? "") else {
        return invoke.reject("adresse refusée")
      }
      view.startDownload(using: URLRequest(url: url)) { download in
        download.delegate = self
        self.pendingTab[ObjectIdentifier(download)] = args.id
      }
      invoke.resolve()
    }
  }

  /// Le réglage « navigateur par défaut » d'iOS demande une autorisation d'Apple.
  @objc public func defaultBrowserStatus(_ invoke: Invoke) {
    invoke.resolve(["supported": false, "isDefault": false])
  }

  @objc public func defaultBrowserSet(_ invoke: Invoke) {
    invoke.resolve()
  }

  // MARK: Téléchargements (dossier de l'app, visible dans Fichiers)

  private var pendingTab: [ObjectIdentifier: String] = [:]
  private var fr: Bool { Locale.preferredLanguages.first?.hasPrefix("fr") == true }

  private var downloadsFolder: URL {
    FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
  }

  private func downloadEvent(tab: String, url: String, name: String, state: String, size: Int64) {
    let sizeValue: JSValue = size > 0 ? Double(size) as JSValue : NSNull() as JSValue
    trigger("download", data: [
      "tab": tab, "url": url, "filename": name, "state": state,
      "path": DOWNLOAD_PREFIX + name,
      "size": sizeValue,
    ])
  }

  func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
    let base = (suggestedFilename as NSString).lastPathComponent
    let name = base.isEmpty ? "fichier" : base
    // Nom libre dans Documents : « fichier.pdf », puis « fichier-1.pdf »…
    var file = downloadsFolder.appendingPathComponent(name)
    var n = 1
    let stem = (name as NSString).deletingPathExtension
    let ext = (name as NSString).pathExtension
    while FileManager.default.fileExists(atPath: file.path) {
      file = downloadsFolder.appendingPathComponent(ext.isEmpty ? "\(stem)-\(n)" : "\(stem)-\(n).\(ext)")
      n += 1
    }
    let tab = pendingTab.removeValue(forKey: ObjectIdentifier(download)) ?? ""
    let url = response.url?.absoluteString ?? ""
    downloads[ObjectIdentifier(download)] = (tab, url, file.lastPathComponent, file)
    downloadEvent(tab: tab, url: url, name: file.lastPathComponent, state: "progressing", size: response.expectedContentLength)
    completionHandler(file)
  }

  func downloadDidFinish(_ download: WKDownload) {
    guard let d = downloads.removeValue(forKey: ObjectIdentifier(download)) else { return }
    let attributes = try? FileManager.default.attributesOfItem(atPath: d.file.path)
    let size = (attributes?[.size] as? NSNumber)?.int64Value ?? -1
    downloadEvent(tab: d.tab, url: d.url, name: d.name, state: "completed", size: size)
  }

  func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
    guard let d = downloads.removeValue(forKey: ObjectIdentifier(download)) else { return }
    downloadEvent(tab: d.tab, url: d.url, name: d.name, state: "failed", size: -1)
  }

  /// Aperçu du fichier téléchargé (Coup d'œil), avec partage et « Ouvrir dans ».
  @objc public func openDownload(_ invoke: Invoke) throws {
    let args = try invoke.parseArgs(PathArgs.self)
    DispatchQueue.main.async {
      let name = (String(args.path.dropFirst(DOWNLOAD_PREFIX.count)) as NSString).lastPathComponent
      let file = self.downloadsFolder.appendingPathComponent(name)
      guard args.path.hasPrefix(DOWNLOAD_PREFIX), FileManager.default.fileExists(atPath: file.path) else {
        return invoke.reject("introuvable")
      }
      let controller = UIDocumentInteractionController(url: file)
      controller.delegate = self
      self.preview = controller
      if !controller.presentPreview(animated: true) {
        controller.presentOptionsMenu(from: CGRect(x: self.host.bounds.midX, y: self.host.bounds.midY, width: 1, height: 1), in: self.host, animated: true)
      }
      invoke.resolve()
    }
  }

  func documentInteractionControllerViewControllerForPreview(_ controller: UIDocumentInteractionController) -> UIViewController {
    presenter ?? UIViewController()
  }
}

private extension UIColor {
  convenience init?(hex: String) {
    var s = hex.trimmingCharacters(in: .whitespaces)
    if s.hasPrefix("#") { s.removeFirst() }
    guard s.count == 6, let v = UInt32(s, radix: 16) else { return nil }
    self.init(red: CGFloat((v >> 16) & 0xff) / 255, green: CGFloat((v >> 8) & 0xff) / 255, blue: CGFloat(v & 0xff) / 255, alpha: 1)
  }
}

@_cdecl("init_plugin_explore_tabs")
func initPlugin() -> Plugin {
  return TabsPlugin()
}
