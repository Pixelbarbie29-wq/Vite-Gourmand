// =====================================================================
// Vite & Gourmand – page « Nos menus »
// Charge les menus depuis l'API et applique les filtres sans recharger la page.
// =====================================================================

const formulaire = document.getElementById('filtres');
const liste = document.getElementById('liste-menus');
const resultat = document.getElementById('resultat');

// Remplit une liste déroulante (thèmes ou régimes) à partir de l'API
async function remplirListe(url, select, champId) {
  try {
    const reponse = await fetch(url);
    if (!reponse.ok) throw new Error(reponse.status);
    const elements = await reponse.json();
    for (const element of elements) {
      const option = document.createElement('option');
      option.value = element[champId];
      option.textContent = element.libelle;
      select.append(option);
    }
  } catch (err) {
    console.error('Impossible de charger la liste', url, err);
  }
}

// Construit l'adresse de l'API avec seulement les filtres remplis
function construireUrl() {
  const parametres = new URLSearchParams();
  for (const [nom, valeur] of new FormData(formulaire)) {
    if (valeur.trim() !== '') parametres.append(nom, valeur.trim());
  }
  const texte = parametres.toString();
  return texte ? `/api/menus?${texte}` : '/api/menus';
}

// Crée la carte d'un menu.
// Sécurité : on utilise textContent (et jamais innerHTML) pour les données,
// donc un texte malveillant en base s'affiche comme du texte, sans s'exécuter (protection XSS).
function creerCarte(menu) {
  const carte = document.createElement('li');
  carte.className = 'carte';
  // Les menus de Noël ont une touche dorée (voir .carte--noel dans le CSS)
  const estNoel = menu.theme === 'Noël';
  if (estNoel) carte.classList.add('carte--noel');

  const bandeau = document.createElement('div');
  bandeau.className = 'carte__bandeau';

  const theme = document.createElement('span');
  theme.className = estNoel ? 'pastille pastille--or' : 'pastille';
  theme.textContent = menu.theme;

  const regime = document.createElement('span');
  regime.className = menu.regime === 'Classique' ? 'pastille' : 'pastille pastille--vert';
  regime.textContent = menu.regime;

  bandeau.append(theme, regime);

  const corps = document.createElement('div');
  corps.className = 'carte__corps';

  const titre = document.createElement('h2');
  titre.className = 'carte__titre';
  titre.textContent = menu.titre;

  const description = document.createElement('p');
  description.className = 'carte__description';
  description.textContent = menu.description;

  const prix = document.createElement('p');
  prix.className = 'carte__prix';
  const montant = document.createElement('strong');
  montant.textContent = Number(menu.prix_minimum).toLocaleString('fr-FR', {
    style: 'currency',
    currency: 'EUR',
  });
  prix.append('À partir de ', montant, ` pour ${menu.nombre_personnes_minimum} personnes`);

  const stock = document.createElement('p');
  stock.className = 'carte__stock';
  if (menu.quantite_restante <= 3) {
    stock.classList.add('carte__stock--bas');
    stock.textContent = `Plus que ${menu.quantite_restante} disponible(s) !`;
  } else {
    stock.textContent = `${menu.quantite_restante} commandes disponibles`;
  }

  const lien = document.createElement('a');
  lien.className = 'bouton';
  lien.href = `menu.html?id=${encodeURIComponent(menu.menu_id)}`;
  lien.textContent = 'Voir le détail';
  lien.setAttribute('aria-label', `Voir le détail du menu ${menu.titre}`);

  corps.append(titre, description, prix, stock, lien);
  carte.append(bandeau, corps);
  return carte;
}

// Interroge l'API et affiche les menus
async function chargerMenus() {
  resultat.textContent = 'Chargement des menus…';
  try {
    const reponse = await fetch(construireUrl());
    const donnees = await reponse.json();

    if (!reponse.ok) {
      // Erreur renvoyée par le serveur (ex. valeur de filtre invalide)
      liste.replaceChildren();
      resultat.textContent = donnees.erreur || 'Une erreur est survenue.';
      return;
    }

    liste.replaceChildren(...donnees.map(creerCarte));

    if (donnees.length === 0) {
      resultat.textContent = '';
      const vide = document.createElement('li');
      vide.className = 'vide';
      vide.textContent = 'Aucun menu ne correspond à vos critères. Essayez d\'élargir votre recherche.';
      liste.append(vide);
    } else {
      resultat.textContent = `${donnees.length} menu${donnees.length > 1 ? 's' : ''} trouvé${donnees.length > 1 ? 's' : ''}`;
    }
  } catch (err) {
    console.error(err);
    liste.replaceChildren();
    resultat.textContent = 'Impossible de charger les menus. Vérifiez votre connexion et réessayez.';
  }
}

// Attend que l'utilisateur arrête de taper (300 ms) avant d'appeler l'API,
// pour ne pas envoyer une requête à chaque chiffre tapé
let minuteur;
function chargerAvecDelai() {
  clearTimeout(minuteur);
  minuteur = setTimeout(chargerMenus, 300);
}

formulaire.addEventListener('input', chargerAvecDelai);
formulaire.addEventListener('change', chargerAvecDelai);
// « Réinitialiser » vide le formulaire, puis on recharge tous les menus
formulaire.addEventListener('reset', () => setTimeout(chargerMenus, 0));
// La touche Entrée ne recharge pas la page
formulaire.addEventListener('submit', (e) => e.preventDefault());

// Au chargement de la page
remplirListe('/api/themes', document.getElementById('theme'), 'theme_id');
remplirListe('/api/regimes', document.getElementById('regime'), 'regime_id');
chargerMenus();
