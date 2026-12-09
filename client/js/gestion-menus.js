// =====================================================================
// Vite & Gourmand – Espace employé : gestion des menus
// Ajouter, modifier, supprimer un menu et choisir ses plats.
// =====================================================================

if (!Auth.estConnecte()) {
  window.location.href = 'connexion.html?retour=gestion-menus.html';
} else if (!['employe', 'administrateur'].includes(Auth.role())) {
  window.location.href = 'menus.html';
}

const TYPES = [
  { cle: 'entree', titre: 'Entrées' },
  { cle: 'plat', titre: 'Plats' },
  { cle: 'dessert', titre: 'Desserts' },
];

const liste = document.getElementById('liste-menus');
const resultat = document.getElementById('resultat');
const messageListe = document.getElementById('message-liste');
const fenetre = document.getElementById('fenetre');
const form = document.getElementById('form-menu');
const message = document.getElementById('message');

let plats = [];        // tous les plats (pour les cases à cocher)
let menuEnCours = null; // null = ajout, sinon le menu modifié

const euros = (n) => Number(n).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });

function creer(balise, classe, texte) {
  const el = document.createElement(balise);
  if (classe) el.className = classe;
  if (texte !== undefined) el.textContent = texte;
  return el;
}

function afficherErreur(zone, texte) {
  zone.textContent = texte;
  zone.hidden = !texte;
}

// ---------- Listes déroulantes et cases des plats ----------
async function remplirSelect(url, select, cle) {
  const reponse = await fetch(url);
  const elements = await reponse.json();
  select.replaceChildren(...elements.map((e) => {
    const option = creer('option', '', e.libelle);
    option.value = e[cle];
    return option;
  }));
}

function construireCasesPlats() {
  const zone = document.getElementById('plats');
  zone.replaceChildren();
  for (const type of TYPES) {
    const groupe = creer('div', 'choix-plats__groupe');
    groupe.append(creer('h3', '', type.titre));
    for (const plat of plats.filter((p) => p.type_plat === type.cle)) {
      const label = creer('label', 'case');
      const caseACocher = creer('input');
      caseACocher.type = 'checkbox';
      caseACocher.name = 'plats';
      caseACocher.value = plat.plat_id;
      const texte = creer('span', '', plat.nom);
      if (plat.allergenes.length) {
        texte.append(creer('span', 'choix-plats__allergenes', ` (${plat.allergenes.join(', ')})`));
      }
      label.append(caseACocher, texte);
      groupe.append(label);
    }
    zone.append(groupe);
  }
}

// Résumé des allergènes des plats cochés
function majAllergenes() {
  const coches = [...form.querySelectorAll('input[name="plats"]:checked')].map((c) => Number(c.value));
  const tous = [...new Set(plats.filter((p) => coches.includes(p.plat_id)).flatMap((p) => p.allergenes))].sort();
  document.getElementById('resume-allergenes').textContent = tous.length ? tous.join(', ') : 'aucun';
}

// ---------- Liste des menus ----------
function creerLigne(menu) {
  const li = creer('li', 'ligne-commande');

  const haut = creer('div', 'ligne-commande__haut');
  haut.append(creer('strong', '', menu.titre));
  const etiquettes = creer('span', 'etiquettes');
  etiquettes.append(creer('span', 'pastille pastille--bordure', menu.theme), creer('span', 'pastille pastille--bordure', menu.regime));
  if (menu.quantite_restante === 0) etiquettes.append(creer('span', 'statut statut--annulee', 'Hors vente'));
  haut.append(etiquettes);

  const infos = creer('p', 'ligne-commande__infos',
    `${euros(menu.prix_minimum)} pour ${menu.nombre_personnes_minimum} pers. · Stock : ${menu.quantite_restante} · ${menu.plats.length} plat(s) · ${menu.nb_commandes} commande(s)`);

  const bas = creer('div', 'ligne-commande__bas');
  const actions = creer('div', 'actions');
  const modifier = creer('button', 'bouton bouton--petit', 'Modifier');
  modifier.type = 'button';
  modifier.setAttribute('aria-label', `Modifier le menu ${menu.titre}`);
  modifier.addEventListener('click', () => ouvrirFormulaire(menu));

  const supprimer = creer('button', 'bouton bouton--petit bouton--secondaire', 'Supprimer');
  supprimer.type = 'button';
  supprimer.setAttribute('aria-label', `Supprimer le menu ${menu.titre}`);
  let confirmation = false;
  supprimer.addEventListener('click', async () => {
    if (!confirmation) {
      confirmation = true;
      supprimer.textContent = 'Confirmer la suppression';
      return;
    }
    await supprimerMenu(menu);
  });

  actions.append(modifier, supprimer);
  bas.append(actions);
  li.append(haut, infos, bas);
  return li;
}

async function chargerMenus() {
  try {
    const reponse = await Auth.fetchProtege('/api/staff/menus');
    const menus = await reponse.json();
    if (!reponse.ok) {
      resultat.textContent = menus.erreur || 'Erreur';
      return;
    }
    liste.replaceChildren(...menus.map(creerLigne));
    resultat.textContent = `${menus.length} menu${menus.length > 1 ? 's' : ''}`;
  } catch (err) {
    if (err.message !== 'Session expirée') resultat.textContent = 'Impossible de charger les menus.';
  }
}

async function supprimerMenu(menu) {
  afficherErreur(messageListe, '');
  try {
    const reponse = await Auth.fetchProtege(`/api/staff/menus/${menu.menu_id}`, { method: 'DELETE' });
    if (!reponse.ok) {
      const donnees = await reponse.json();
      afficherErreur(messageListe, donnees.erreur || 'Suppression impossible.');
      messageListe.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    chargerMenus();
  } catch (err) {
    if (err.message !== 'Session expirée') afficherErreur(messageListe, 'Le serveur ne répond pas.');
  }
}

// ---------- Formulaire ----------
function ouvrirFormulaire(menu = null) {
  menuEnCours = menu;
  form.reset();
  afficherErreur(message, '');
  document.getElementById('fenetre-titre').textContent = menu ? `Modifier « ${menu.titre} »` : 'Ajouter un menu';

  if (menu) {
    for (const champ of ['titre', 'description', 'conditions', 'prix_minimum', 'nombre_personnes_minimum', 'quantite_restante', 'theme_id', 'regime_id']) {
      form[champ].value = menu[champ];
    }
    for (const caseACocher of form.querySelectorAll('input[name="plats"]')) {
      caseACocher.checked = menu.plats.includes(Number(caseACocher.value));
    }
  } else {
    form.quantite_restante.value = 10;
  }
  majAllergenes();
  fenetre.showModal();
}

form.addEventListener('change', majAllergenes);

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  afficherErreur(message, '');

  const donnees = {
    titre: form.titre.value.trim(),
    description: form.description.value.trim(),
    conditions: form.conditions.value.trim(),
    prix_minimum: Number(form.prix_minimum.value),
    nombre_personnes_minimum: Number(form.nombre_personnes_minimum.value),
    quantite_restante: Number(form.quantite_restante.value),
    theme_id: Number(form.theme_id.value),
    regime_id: Number(form.regime_id.value),
    plats: [...form.querySelectorAll('input[name="plats"]:checked')].map((c) => Number(c.value)),
  };

  // Vérifications rapides (le serveur revérifie tout)
  if (donnees.titre.length < 3) return afficherErreur(message, 'Le titre doit faire au moins 3 caractères.');
  if (donnees.description.length < 10) return afficherErreur(message, 'La description doit faire au moins 10 caractères.');
  if (!(donnees.prix_minimum > 0)) return afficherErreur(message, 'Indiquez un prix supérieur à 0.');
  if (!(donnees.nombre_personnes_minimum >= 1)) return afficherErreur(message, 'Indiquez le nombre de personnes minimum.');
  if (form.quantite_restante.value === '' || donnees.quantite_restante < 0) return afficherErreur(message, 'Indiquez le stock (0 pour retirer le menu de la vente).');
  if (donnees.conditions.length < 10) return afficherErreur(message, 'Les conditions doivent faire au moins 10 caractères.');
  if (donnees.plats.length === 0) return afficherErreur(message, 'Cochez au moins un plat.');

  const bouton = form.querySelector('button[type="submit"]');
  bouton.disabled = true;
  try {
    const url = menuEnCours ? `/api/staff/menus/${menuEnCours.menu_id}` : '/api/staff/menus';
    const reponse = await Auth.fetchProtege(url, {
      method: menuEnCours ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(donnees),
    });
    const resultatServeur = await reponse.json();
    if (!reponse.ok) {
      afficherErreur(message, resultatServeur.erreur || 'Enregistrement impossible.');
      return;
    }
    fenetre.close();
    chargerMenus();
  } catch (err) {
    if (err.message !== 'Session expirée') afficherErreur(message, 'Le serveur ne répond pas.');
  } finally {
    bouton.disabled = false;
  }
});

document.getElementById('ajouter').addEventListener('click', () => ouvrirFormulaire());
document.getElementById('fermer').addEventListener('click', () => fenetre.close());

// ---------- Démarrage ----------
async function initialiser() {
  try {
    await Promise.all([
      remplirSelect('/api/themes', form.theme_id, 'theme_id'),
      remplirSelect('/api/regimes', form.regime_id, 'regime_id'),
      Auth.fetchProtege('/api/staff/plats').then((r) => r.json()).then((p) => { plats = p; }),
    ]);
    construireCasesPlats();
    chargerMenus();
  } catch (err) {
    if (err.message !== 'Session expirée') resultat.textContent = 'Impossible de charger les données.';
  }
}

if (Auth.estConnecte() && ['employe', 'administrateur'].includes(Auth.role())) initialiser();
