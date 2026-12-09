import Foundation

/// Même filtre que ScrollGate.kt : l'interface n'est prévenue qu'après `step` points dans le même
/// sens, ou tout de suite en revenant en haut de page.
final class ScrollGate {
  private let step: Double
  private var sum = 0.0
  private var atTop = true

  init(step: Double) { self.step = step }

  /// `y` : position verticale de la page ; `dy` : déplacement depuis le dernier appel.
  func onScroll(y: Double, dy: Double) -> (direction: String, atTop: Bool)? {
    let top = y <= 0
    if top && !atTop {
      atTop = true
      sum = 0
      return ("up", true)
    }
    atTop = top
    if dy == 0 { return nil }
    sum = (sum == 0 || (dy > 0) == (sum > 0)) ? sum + dy : dy
    if abs(sum) < step { return nil }
    let direction = sum > 0 ? "down" : "up"
    sum = 0
    return (direction, false)
  }
}

/// Retour : page précédente du site si l'interface ne couvre pas tout l'écran (BackRoute.kt).
enum BackRoute {
  static func siteBack(mode: String, canGoBack: Bool) -> Bool { mode != "full" && canGoBack }
}

/// Bloqueur de pubs d'iOS : la liste du bouclier compilée en règles de contenu WebKit.
/// Chaque domaine bloque ses sous-domaines ; jamais la page elle-même (document principal).
enum ShieldRules {
  static let types = ["image", "style-sheet", "script", "font", "raw", "svg-document", "media", "popup"]

  /// Domaine sûr à mettre dans une expression (lettres, chiffres, tirets et points), échappé.
  static func pattern(_ raw: String) -> String? {
    let domain = raw.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: ". "))
    guard !domain.isEmpty, domain.allSatisfy({ $0.isLetter || $0.isNumber || $0 == "-" || $0 == "." }) else { return nil }
    return "^[^:]+://+([^:/]+\\.)?\(domain.replacingOccurrences(of: ".", with: "\\."))[:/]"
  }

  /// `exceptions` : sites où le bouclier est coupé (la page affichée, pas les requêtes).
  static func json(domains: [String], exceptions: [String] = []) -> String {
    var rules: [[String: Any]] = domains.compactMap { raw in
      guard let filter = pattern(raw) else { return nil }
      return [
        "trigger": ["url-filter": filter, "resource-type": types],
        "action": ["type": "block"],
      ]
    }
    let pages = exceptions.compactMap(pattern)
    if !pages.isEmpty {
      rules.append(["trigger": ["url-filter": ".*", "if-top-url": pages], "action": ["type": "ignore-previous-rules"]])
    }
    let data = (try? JSONSerialization.data(withJSONObject: rules)) ?? Data("[]".utf8)
    return String(data: data, encoding: .utf8) ?? "[]"
  }
}

/// Liens et texte reçus (explore://open?url=…) : seules les adresses web passent.
enum WebLink {
  static func isWeb(_ url: URL) -> Bool { url.scheme == "https" || url.scheme == "http" }
  static let inPage: Set<String> = ["http", "https", "about", "data", "blob", "file", "javascript"]
}
