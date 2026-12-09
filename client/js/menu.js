// =====================================================================
// Vite & Gourmand – page « Détail d'un menu »
// Lit l'identifiant dans l'adresse (menu.html?id=1), appelle l'API
// et remplit la page. Les données sont affichées avec textContent (protection XSS).
// =====================================================================

const message = document.getElementById('message');
const fiche = document.getElementById('fiche');

const TYPES = [
  { cle: 'entree', titre: 'Entrées' },
  { cle: 'plat', titre: 'Plats' },
  { cle: 'dessert', titre: 'Desserts' },
];

function formaterPrix(valeur) {
  return Number(valeur).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
}

function creerPastille(texte, classe) {
  const span = document.createElement('span');
  span.className = classe;
  span.textContent = texte;
  return span;
}

// Une section « Entrées », « Plats » ou « Desserts » avec ses plats
function creerSection(titre, plats) {
  const section = document.createElement('div');
  section.className = 'composition__groupe';

  const h3 = document.createElement('h3');
  h3.textContent = titre;

  const ul = document.createElement('ul');
  ul.className = 'composition__liste';

  for (const plat of plats) {
    const li = document.createElement('li');

    const nom = document.createElement('span');
    nom.className = 'composition__plat';
    nom.textContent = plat.nom;

    const allergenes = document.createElement('span');
    allergenes.className = 'composition__allergenes';
    allergenes.textContent = plat.allergenes.length
      ? `Allergènes : ${plat.allergenes.join(', ')}`
      : 'Sans allergène majeur';

    li.append(nom, allergenes);
    ul.append(li);
  }

  section.append(h3, ul);
  return section;
}

function afficherMenu(menu) {
  document.title = `${menu.titre} – Vite & Gourmand`;

  const estNoel = menu.theme === 'Noël';
  if (estNoel) fiche.classList.add('fiche--noel');

  // Pastilles thème et régime
  document.getElementById('pastilles').append(
    creerPastille(menu.theme, estNoel ? 'pastille pastille--or' : 'pastille'),
    creerPastille(menu.regime, menu.regime === 'Classique' ? 'pastille' : 'pastille pastille--vert')
  );

  document.getElementById('titre').textContent = menu.titre;
  document.getElementById('description').textContent = menu.description;

  // Composition, groupée par type de plat
  const composition = document.getElementById('composition');
  for (const type of TYPES) {
    const plats = menu.plats.filter((p) => p.type_plat === type.cle);
    if (plats.length) composition.append(creerSection(type.titre, plats));
  }

  // Prix, personnes, stock
  document.getElementById('prix').textContent = formaterPrix(menu.prix_minimum);
  document.getElementById('personnes').textContent =
    `pour ${menu.nombre_personnes_minimum} personnes minimum`;

  const stock = document.getElementById('stock');
  if (menu.quantite_restante <= 0) {
    stock.textContent = 'Ce menu n\'est plus disponible pour le moment.';
    stock.classList.add('carte__stock--bas');
  } else if (menu.quantite_restante <= 3) {
    stock.textContent = `Plus que ${menu.quantite_restante} disponible(s) !`;
    stock.classList.add('carte__stock--bas');
  } else {
    stock.textContent = `${menu.quantite_restante} commandes disponibles`;
  }

  document.getElementById('conditions').textContent = menu.conditions;

  // Résumé des allergènes de tout le menu, sans doublons
  const tous = [...new Set(menu.plats.flatMap((p) => p.allergenes))].sort();
  document.getElementById('allergenes').textContent = tous.length
    ? tous.join(', ')
    : 'Aucun allergène majeur dans ce menu.';

  // Bouton Commander (la page de commande sera la prochaine étape)
  const commander = document.getElementById('commander');
  if (menu.quantite_restante <= 0) {
    commander.remove();
  } else {
    commander.href = `commande.html?menu=${encodeURIComponent(menu.menu_id)}`;
  }

  message.textContent = '';
  message.hidden = true;
  fiche.hidden = false;
}

async function chargerMenu() {
  const id = new URLSearchParams(window.location.search).get('id');
  if (!id) {
    message.textContent = 'Aucun menu sélectionné.';
    return;
  }

  try {
    const reponse = await fetch(`/api/menus/${encodeURIComponent(id)}`);
    const donnees = await reponse.json();
    if (!reponse.ok) {
      message.textContent = donnees.erreur || 'Une erreur est survenue.';
      return;
    }
    afficherMenu(donnees);
  } catch (err) {
    console.error(err);
    message.textContent = 'Impossible de charger le menu. Vérifiez votre connexion et réessayez.';
  }
}

chargerMenu();
