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
    // Sans page de retour : le personnel arrive directement sur son espace
    return ['employe', 'administrateur'].includes(this.role()) ? 'espace-employe.html' : 'menus.html';
  },

  // Met à jour le lien « Connexion » du menu de navigation
  majNavigation() {
    const lien = document.querySelector('.nav__connexion');
    if (!lien) return;
    if (this.estConnecte()) {
      // Lien vers l'espace employé pour le personnel
      if (['employe', 'administrateur'].includes(this.role()) && !document.querySelector('.nav__employe')) {
        const li = document.createElement('li');
        const espace = document.createElement('a');
        espace.className = 'nav__employe';
        espace.href = 'espace-employe.html';
        espace.textContent = 'Espace employé';
        if (window.location.pathname.endsWith('espace-employe.html')) {
          espace.setAttribute('aria-current', 'page');
        }
        li.append(espace);
        lien.parentElement.before(li);
      }
      // Lien « Mes commandes » pour les clients
      if (this.role() === 'utilisateur' && !document.querySelector('.nav__commandes')) {
        const li = document.createElement('li');
        const mesCommandes = document.createElement('a');
        mesCommandes.className = 'nav__commandes';
        mesCommandes.href = 'mes-commandes.html';
        mesCommandes.textContent = 'Mes commandes';
        if (window.location.pathname.endsWith('mes-commandes.html')) {
          mesCommandes.setAttribute('aria-current', 'page');
        }
        li.append(mesCommandes);
        lien.parentElement.before(li);
      }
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
