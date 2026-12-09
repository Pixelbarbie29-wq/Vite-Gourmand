// =====================================================================
// Vite & Gourmand – outils de connexion partagés par toutes les pages
//
// Le jeton JWT est gardé dans sessionStorage : il disparaît quand on ferme
// l'onglet. C'est un compromis simple pour ce projet. Le plus sûr serait un
// cookie « httpOnly » que JavaScript ne peut pas lire (meilleure protection
// en cas de faille XSS) : piste d'amélioration à citer au jury.
// =====================================================================

const Auth = {
  enregistrer(token, role) {
    sessionStorage.setItem('token', token);
    sessionStorage.setItem('role', role);
  },

  token() {
    return sessionStorage.getItem('token');
  },

  role() {
    return sessionStorage.getItem('role');
  },

  estConnecte() {
    return Boolean(this.token());
  },

  deconnecter() {
    sessionStorage.removeItem('token');
    sessionStorage.removeItem('role');
    window.location.href = 'menus.html';
  },

  // fetch avec le jeton dans l'en-tête Authorization (routes protégées)
  // Si le jeton est expiré ou invalide (401), on déconnecte proprement.
  async fetchProtege(url, options = {}) {
    const reponse = await fetch(url, {
      ...options,
      headers: {
        ...(options.headers || {}),
        Authorization: `Bearer ${this.token()}`,
      },
    });
    if (reponse.status === 401) {
      sessionStorage.removeItem('token');
      sessionStorage.removeItem('role');
      const retour = encodeURIComponent(window.location.pathname.slice(1) + window.location.search);
      window.location.href = `connexion.html?retour=${retour}`;
      throw new Error('Session expirée');
    }
    return reponse;
  },

  // N'accepte qu'une page de notre propre site comme destination après connexion
  // (empêche une « redirection ouverte » vers un site pirate : ?retour=https://site-pirate.com)
  pageDeRetour() {
    const retour = new URLSearchParams(window.location.search).get('retour');
    if (retour && /^[a-z0-9-]+\.html(\?[\w=&%-]*)?$/i.test(retour)) return retour;
    return 'menus.html';
  },

  // Met à jour le lien « Connexion » du menu de navigation
  majNavigation() {
    const lien = document.querySelector('.nav__connexion');
    if (!lien) return;
    if (this.estConnecte()) {
      lien.textContent = 'Se déconnecter';
      lien.href = '#';
      lien.addEventListener('click', (e) => {
        e.preventDefault();
        Auth.deconnecter();
      });
    } else {
      lien.textContent = 'Connexion';
      lien.href = 'connexion.html';
    }
  },
};

document.addEventListener('DOMContentLoaded', () => Auth.majNavigation());
