// =====================================================================
// Vite & Gourmand – Espace employé : gestion des commandes
// Accès réservé aux rôles « employe » et « administrateur ».
// (Le serveur vérifie aussi le rôle : cacher la page ne suffit jamais.)
// =====================================================================

const STATUTS = {
  en_attente: 'En attente',
  accepte: 'Acceptée',
  en_preparation: 'En préparation',
  en_cours_livraison: 'En cours de livraison',
  livre: 'Livrée',
  attente_retour_materiel: 'En attente du retour de matériel',
  terminee: 'Terminée',
  annulee: 'Annulée',
};

// Texte du bouton pour passer à chaque étape
const ACTIONS = {
  accepte: 'Accepter la commande',
  en_preparation: 'Passer en préparation',
  en_cours_livraison: 'Partir en livraison',
  livre: 'Marquer comme livrée',
  attente_retour_materiel: 'Attendre le retour du matériel',
  terminee: 'Terminer la commande',
};

// Garde : seul le personnel peut rester sur cette page
if (!Auth.estConnecte()) {
  window.location.href = 'connexion.html?retour=espace-employe.html';
} else if (!['employe', 'administrateur'].includes(Auth.role())) {
  window.location.href = 'menus.html';
}

const formFiltres = document.getElementById('filtres');
const liste = document.getElementById('liste-commandes');
const resultat = document.getElementById('resultat');
const fenetre = document.getElementById('fenetre');
const messageFenetre = document.getElementById('fenetre-message');
let commandeOuverte = null;

const euros = (n) => Number(n).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
const dateFr = (d) => new Date(d).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const dateHeureFr = (d) => new Date(d).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
const heure = (h) => String(h).slice(0, 5);

function creerElement(balise, classe, texte) {
  const el = document.createElement(balise);
  if (classe) el.className = classe;
  if (texte !== undefined) el.textContent = texte;
  return el;
}

function pastilleStatut(statut) {
  return creerElement('span', `statut statut--${statut}`, STATUTS[statut] || statut);
}

// ---------- Liste des commandes ----------
function creerLigne(c) {
  const li = creerElement('li', 'ligne-commande');

  const haut = creerElement('div', 'ligne-commande__haut');
  haut.append(creerElement('strong', '', c.numero_commande), pastilleStatut(c.statut));

  const infos = creerElement('p', 'ligne-commande__infos');
  infos.textContent = `${c.prenom} ${c.nom} · ${c.menu} · ${c.nombre_personnes} pers. · ${dateFr(c.date_prestation)} à ${heure(c.heure_livraison)} · ${c.ville_livraison}`;

  const bas = creerElement('div', 'ligne-commande__bas');
  const bouton = creerElement('button', 'bouton bouton--petit', 'Gérer');
  bouton.type = 'button';
  bouton.setAttribute('aria-label', `Gérer la commande ${c.numero_commande}`);
  bouton.addEventListener('click', () => ouvrirCommande(c.commande_id));
  bas.append(creerElement('span', 'ligne-commande__total', euros(c.total)), bouton);

  li.append(haut, infos, bas);
  return li;
}

async function chargerCommandes() {
  const parametres = new URLSearchParams();
  for (const [nom, valeur] of new FormData(formFiltres)) {
    if (valeur.trim()) parametres.append(nom, valeur.trim());
  }
  resultat.textContent = 'Chargement…';
  try {
    const reponse = await Auth.fetchProtege(`/api/staff/commandes?${parametres}`);
    const donnees = await reponse.json();
    if (!reponse.ok) {
      resultat.textContent = donnees.erreur || 'Erreur';
      liste.replaceChildren();
      return;
    }
    liste.replaceChildren(...donnees.map(creerLigne));
    resultat.textContent = donnees.length
      ? `${donnees.length} commande${donnees.length > 1 ? 's' : ''}`
      : 'Aucune commande ne correspond à ces critères.';
  } catch (err) {
    if (err.message !== 'Session expirée') resultat.textContent = 'Impossible de charger les commandes.';
  }
}

// ---------- Fenêtre de détail ----------
function erreurFenetre(texte) {
  messageFenetre.textContent = texte;
  messageFenetre.hidden = !texte;
}

function remplirFenetre(c) {
  commandeOuverte = c;
  erreurFenetre('');
  document.getElementById('fenetre-titre').textContent = `Commande ${c.numero_commande}`;
  document.getElementById('detail-statut').replaceWith(
    Object.assign(pastilleStatut(c.statut), { id: 'detail-statut' })
  );

  document.getElementById('detail-client').textContent = `${c.prenom} ${c.nom}`;
  const contact = document.getElementById('detail-contact');
  contact.replaceChildren();
  const mail = creerElement('a', '', c.email);
  mail.href = `mailto:${c.email}`;
  contact.append(mail);
  if (c.telephone) {
    const tel = creerElement('a', '', c.telephone);
    tel.href = `tel:${c.telephone.replace(/\s/g, '')}`;
    contact.append(document.createElement('br'), tel);
  }

  document.getElementById('detail-prestation').textContent =
    `${c.menu} · ${c.nombre_personnes} personnes · ${dateFr(c.date_prestation)} à ${heure(c.heure_livraison)}`;
  document.getElementById('detail-adresse').textContent = `${c.adresse_livraison}, ${c.ville_livraison}`;
  const total = Number(c.prix_menu) + Number(c.prix_livraison);
  document.getElementById('detail-prix').textContent =
    `Menu ${euros(c.prix_menu)}${Number(c.remise) > 0 ? ` (remise ${euros(c.remise)})` : ''} + livraison ${euros(c.prix_livraison)} = ${euros(total)}`;

  // Matériel : modifiable seulement avant la livraison
  const modifiable = ['en_attente', 'accepte', 'en_preparation', 'en_cours_livraison'].includes(c.statut);
  const caseMateriel = document.getElementById('materiel');
  caseMateriel.checked = c.pret_materiel;
  caseMateriel.disabled = !modifiable;

  // Boutons des étapes suivantes possibles
  const actions = document.getElementById('actions');
  actions.replaceChildren();
  for (const etape of c.etapes_possibles.filter((e) => e !== 'annulee')) {
    // Après la livraison, on propose seulement l'étape qui correspond au matériel
    if (etape === 'attente_retour_materiel' && !c.pret_materiel) continue;
    if (c.statut === 'livre' && etape === 'terminee' && c.pret_materiel) continue;
    const bouton = creerElement('button', 'bouton', ACTIONS[etape]);
    bouton.type = 'button';
    bouton.addEventListener('click', () => changerStatut({ statut: etape }));
    actions.append(bouton);
  }
  document.getElementById('bloc-actions').hidden = actions.children.length === 0;
  document.getElementById('bloc-annulation').hidden = !c.etapes_possibles.includes('annulee');
  document.getElementById('form-annulation').reset();

  // Motif si la commande est annulée
  if (c.statut === 'annulee' && c.motif_annulation) {
    erreurFenetre('');
    document.getElementById('detail-prix').textContent +=
      ` — Annulée (client contacté par ${c.mode_contact_annulation === 'gsm' ? 'téléphone' : 'e-mail'}) : ${c.motif_annulation}`;
  }

  // Historique
  const historique = document.getElementById('historique');
  historique.replaceChildren(
    ...c.historique.map((h) => {
      const li = creerElement('li');
      li.append(creerElement('strong', '', STATUTS[h.statut] || h.statut));
      const qui = h.employe_prenom ? ` par ${h.employe_prenom} ${h.employe_nom}` : '';
      li.append(` — ${dateHeureFr(h.date_changement)}${qui}`);
      return li;
    })
  );
}

async function ouvrirCommande(id) {
  try {
    const reponse = await Auth.fetchProtege(`/api/staff/commandes/${id}`);
    const donnees = await reponse.json();
    if (!reponse.ok) {
      resultat.textContent = donnees.erreur || 'Erreur';
      return;
    }
    remplirFenetre(donnees);
    if (!fenetre.open) fenetre.showModal();
  } catch (err) {
    if (err.message !== 'Session expirée') resultat.textContent = 'Impossible d\'ouvrir la commande.';
  }
}

async function changerStatut(corps) {
  try {
    const reponse = await Auth.fetchProtege(`/api/staff/commandes/${commandeOuverte.commande_id}/statut`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(corps),
    });
    const donnees = await reponse.json();
    if (!reponse.ok) {
      erreurFenetre(donnees.erreur || 'Modification impossible.');
      return;
    }
    await ouvrirCommande(commandeOuverte.commande_id);
    chargerCommandes();
  } catch (err) {
    if (err.message !== 'Session expirée') erreurFenetre('Le serveur ne répond pas.');
  }
}

document.getElementById('materiel').addEventListener('change', async (e) => {
  try {
    const reponse = await Auth.fetchProtege(`/api/staff/commandes/${commandeOuverte.commande_id}/materiel`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pret_materiel: e.target.checked }),
    });
    const donnees = await reponse.json();
    if (!reponse.ok) {
      erreurFenetre(donnees.erreur || 'Modification impossible.');
      e.target.checked = !e.target.checked;
      return;
    }
    await ouvrirCommande(commandeOuverte.commande_id);
  } catch (err) {
    if (err.message !== 'Session expirée') erreurFenetre('Le serveur ne répond pas.');
  }
});

document.getElementById('form-annulation').addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.target;
  const contact = form.mode_contact.value;
  const motif = form.motif.value.trim();
  if (!contact || !motif) {
    erreurFenetre('Indiquez comment vous avez contacté le client et le motif de l\'annulation.');
    return;
  }
  changerStatut({ statut: 'annulee', mode_contact_annulation: contact, motif_annulation: motif });
});

document.getElementById('fermer').addEventListener('click', () => fenetre.close());

// ---------- Filtres ----------
const selectStatut = document.getElementById('statut');
for (const [valeur, libelle] of Object.entries(STATUTS)) {
  const option = creerElement('option', '', libelle);
  option.value = valeur;
  selectStatut.append(option);
}

let minuteur;
formFiltres.addEventListener('input', () => {
  clearTimeout(minuteur);
  minuteur = setTimeout(chargerCommandes, 300);
});
formFiltres.addEventListener('reset', () => setTimeout(chargerCommandes, 0));
formFiltres.addEventListener('submit', (e) => e.preventDefault());

if (Auth.estConnecte() && ['employe', 'administrateur'].includes(Auth.role())) {
  chargerCommandes();
}
