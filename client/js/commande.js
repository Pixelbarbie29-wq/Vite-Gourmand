// =====================================================================
// Vite & Gourmand – page « Commander »  (commande.html?menu=1)
// Le récapitulatif du prix est calculé ici pour informer le client,
// mais c'est le SERVEUR qui recalcule et enregistre le vrai prix.
// =====================================================================

const LIVRAISON_FIXE = 5;
const LIVRAISON_PAR_KM = 0.59;
const REMISE_TAUX = 0.10;
const REMISE_PERSONNES_EN_PLUS = 5;

const menuId = new URLSearchParams(window.location.search).get('menu');
const form = document.getElementById('form-commande');
const message = document.getElementById('message');
const champVille = document.getElementById('ville_livraison');
const champDistance = document.getElementById('distance_km');
const blocDistance = document.getElementById('champ-distance');

let menu = null;

// Seul un client connecté peut commander : sinon, direction la connexion,
// avec retour automatique sur cette page ensuite
if (!Auth.estConnecte()) {
  const retour = encodeURIComponent(`commande.html?menu=${menuId}`);
  window.location.href = `connexion.html?retour=${retour}`;
}

const euros = (n) => n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
const estBordeaux = (ville) => ville.trim().toLowerCase() === 'bordeaux';

function afficherErreur(texte) {
  message.textContent = texte;
  message.hidden = false;
  message.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// Recalcule le récapitulatif à chaque modification du formulaire
function majRecap() {
  if (!menu) return;
  const personnes = Number(form.nombre_personnes.value) || menu.nombre_personnes_minimum;
  const prixParPersonne = Number(menu.prix_minimum) / menu.nombre_personnes_minimum;
  const base = prixParPersonne * personnes;
  const avecRemise = personnes >= menu.nombre_personnes_minimum + REMISE_PERSONNES_EN_PLUS;
  const remise = avecRemise ? base * REMISE_TAUX : 0;

  const ville = champVille.value;
  const horsBordeaux = ville.trim() !== '' && !estBordeaux(ville);
  blocDistance.hidden = !horsBordeaux;
  champDistance.required = horsBordeaux;
  const km = Number(champDistance.value) || 0;
  const livraison = horsBordeaux ? LIVRAISON_FIXE + LIVRAISON_PAR_KM * km : 0;

  document.getElementById('recap-libelle').textContent = `Menu (${personnes} pers.)`;
  document.getElementById('recap-menu').textContent = euros(base);
  document.getElementById('ligne-remise').hidden = !avecRemise;
  document.getElementById('recap-remise').textContent = `− ${euros(remise)}`;
  document.getElementById('recap-livraison').textContent = ville.trim() === ''
    ? 'selon la ville'
    : (livraison === 0 ? 'Offerte (Bordeaux)' : euros(livraison));
  document.getElementById('recap-total').textContent = euros(base - remise + livraison);
}

async function initialiser() {
  if (!menuId || !Auth.estConnecte()) return;
  const chargement = document.getElementById('chargement');

  try {
    const reponse = await fetch(`/api/menus/${encodeURIComponent(menuId)}`);
    const donnees = await reponse.json();
    if (!reponse.ok) {
      chargement.textContent = donnees.erreur || 'Menu introuvable.';
      return;
    }
    menu = donnees;
  } catch (err) {
    chargement.textContent = 'Impossible de charger le menu.';
    return;
  }

  if (menu.quantite_restante <= 0) {
    chargement.textContent = 'Désolé, ce menu n\'est plus disponible pour le moment.';
    return;
  }

  document.getElementById('lien-retour').href = `menu.html?id=${encodeURIComponent(menu.menu_id)}`;
  document.getElementById('menu-titre').textContent = menu.titre;
  document.getElementById('conditions').textContent = `⚠️ ${menu.conditions}`;
  document.getElementById('aide-personnes').textContent =
    `Minimum ${menu.nombre_personnes_minimum} personnes pour ce menu.`;
  document.getElementById('seuil-remise').textContent =
    menu.nombre_personnes_minimum + REMISE_PERSONNES_EN_PLUS;

  form.nombre_personnes.min = menu.nombre_personnes_minimum;
  form.nombre_personnes.value = menu.nombre_personnes_minimum;

  // Date au plus tôt : demain
  const demain = new Date();
  demain.setDate(demain.getDate() + 1);
  form.date_prestation.min = demain.toISOString().slice(0, 10);

  // Adresse pré-remplie avec celle du profil, si elle existe
  try {
    const profil = await (await Auth.fetchProtege('/api/me')).json();
    if (profil.adresse_postale) form.adresse_livraison.value = profil.adresse_postale;
    if (profil.ville) champVille.value = profil.ville;
  } catch (err) {
    return; // session expirée : fetchProtege a déjà redirigé vers la connexion
  }

  chargement.hidden = true;
  document.getElementById('zone-commande').hidden = false;
  majRecap();
}

form.addEventListener('input', majRecap);

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  message.hidden = true;

  const personnes = Number(form.nombre_personnes.value);
  if (!Number.isInteger(personnes) || personnes < menu.nombre_personnes_minimum) {
    afficherErreur(`Ce menu est prévu pour ${menu.nombre_personnes_minimum} personnes minimum.`);
    return;
  }
  if (!form.date_prestation.value || form.date_prestation.value < form.date_prestation.min) {
    afficherErreur('Choisissez une date de prestation à partir de demain.');
    return;
  }
  if (!form.heure_livraison.value) {
    afficherErreur('Indiquez l\'heure de livraison souhaitée.');
    return;
  }
  if (!form.adresse_livraison.value.trim() || !champVille.value.trim()) {
    afficherErreur('Indiquez l\'adresse et la ville de livraison.');
    return;
  }
  if (champDistance.required && champDistance.value === '') {
    afficherErreur('Indiquez la distance depuis Bordeaux pour calculer la livraison.');
    return;
  }

  const bouton = form.querySelector('button[type="submit"]');
  bouton.disabled = true;
  bouton.textContent = 'Envoi de la commande…';

  try {
    const reponse = await Auth.fetchProtege('/api/commandes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        menu_id: menu.menu_id,
        nombre_personnes: personnes,
        date_prestation: form.date_prestation.value,
        heure_livraison: form.heure_livraison.value,
        adresse_livraison: form.adresse_livraison.value.trim(),
        ville_livraison: champVille.value.trim(),
        distance_km: Number(champDistance.value) || 0,
      }),
    });
    const resultat = await reponse.json();
    if (!reponse.ok) {
      afficherErreur(resultat.erreur || 'La commande n\'a pas pu être enregistrée.');
      return;
    }

    // Confirmation
    document.getElementById('zone-commande').hidden = true;
    document.getElementById('lien-retour').hidden = true;
    document.getElementById('conf-numero').textContent = resultat.numero_commande;
    const date = new Date(`${form.date_prestation.value}T00:00`).toLocaleDateString('fr-FR', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    });
    document.getElementById('conf-detail').textContent =
      `${resultat.menu} pour ${resultat.nombre_personnes} personnes, le ${date} à ${form.heure_livraison.value}. Total : ${euros(resultat.total)}.`;
    const confirmation = document.getElementById('confirmation');
    confirmation.hidden = false;
    confirmation.focus(); // le lecteur d'écran annonce directement la confirmation
  } catch (err) {
    if (err.message !== 'Session expirée') {
      afficherErreur('Le serveur ne répond pas. Réessayez dans un instant.');
    }
  } finally {
    bouton.disabled = false;
    bouton.textContent = 'Valider ma commande';
  }
});

if (!menuId) {
  document.getElementById('chargement').textContent = 'Aucun menu sélectionné.';
} else {
  initialiser();
}
