// Page de retour des connexions à Explore (Google et liens reçus par e-mail).
// Elle ne garde rien : elle transmet les paramètres reçus à l'app par un lien explore://auth.
// L'app vérifie le `state` avant d'accepter quoi que ce soit.
(() => {
  const params = new URLSearchParams(location.search);
  for (const [k, v] of new URLSearchParams(location.hash.slice(1))) params.set(k, v);
  // Le jeton ne reste pas dans l'adresse ni dans l'historique.
  history.replaceState(null, '', location.pathname);

  const title = document.getElementById('auth-title');
  const text = document.getElementById('auth-text');
  const open = document.getElementById('auth-open');

  if (!params.has('state')) {
    title.textContent = 'Connexion à Explore';
    text.textContent = 'Cette page sert à revenir dans Explore après une connexion. Lancez la connexion depuis l’application.';
    return;
  }
  if (params.get('error') === 'access_denied') {
    title.textContent = 'Connexion annulée';
    text.textContent = 'Vous pouvez fermer cet onglet et réessayer depuis Explore.';
    return;
  }

  const link = 'explore://auth?' + params.toString();
  open.href = link;
  open.hidden = false;
  location.href = link;
})();
