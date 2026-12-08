package com.explore.tabs

/** Qui traite le bouton retour d'Android : la page du site (son historique) ou l'interface. */
enum class BackRoute {
  SITE_BACK,
  TO_UI;

  companion object {
    /**
     * Interface plein écran (panneau, grille, page interne) : elle décide toujours.
     * Sur un site, on remonte son historique ; au début de l'historique, l'interface choisit
     * (fermer l'onglet ouvert par un autre, ou passer l'app en arrière-plan).
     */
    fun decide(mode: String, canGoBack: Boolean): BackRoute =
      if (mode != "full" && canGoBack) SITE_BACK else TO_UI
  }
}
