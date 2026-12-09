// =====================================================================
// Vite & Gourmand – Espace client : « Mes commandes »
// Suivi des commandes, annulation (avant acceptation) et avis (après la fin).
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

// Les étapes affichées dans la barre de progression
const ETAPES = ['en_attente', 'accepte', 'en_preparation', 'en_cours_livraison', 'livre', 'terminee'];

if (!Auth.estConnecte()) {
  window.location.href = 'connexion.html?retour=mes-commandes.html';
}

const liste = document.getElementById('liste');
const resultat = document.getElementById('resultat');

const euros = (n) => Number(n).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
const dateLongue = (d) => new Date(d).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const dateHeure = (d) => new Date(d).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });

function creer(balise, classe, texte) {
  const el = document.createElement(balise);
  if (classe) el.className = classe;
  if (texte !== undefined) el.textContent = texte;
  return el;
}

function etoiles(note) {
  return '★'.repeat(note) + '☆'.repeat(5 - note);
}

// Barre de progression : les étapes passées sont cochées
function creerProgression(statut) {
  const ol = creer('ol', 'progression');
  ol.setAttribute('aria-label', 'Avancement de la commande');
  // « En attente du retour de matériel » se place entre « Livrée » et « Terminée »
  const position = statut === 'attente_retour_materiel'
    ? ETAPES.indexOf('livre')
    : ETAPES.indexOf(statut);
  const termine = statut === 'terminee';
  ETAPES.forEach((etape, i) => {
    const li = creer('li', 'progression__etape', STATUTS[etape]);
    // Commande terminée : toutes les étapes sont cochées
    if (i < position || termine) li.classList.add('fait');
    if (i === position && !termine) {
      li.classList.add('en-cours');
      li.setAttribute('aria-current', 'step');
    }
    ol.append(li);
  });
  return ol;
}

// Formulaire d'avis avec des étoiles (boutons radio : utilisables au clavier)
function creerFormAvis(commande, zone) {
  const form = creer('form', 'form-avis');
  form.noValidate = true;
  form.append(creer('h3', '', 'Donner mon avis'));

  const fieldset = creer('fieldset', 'notation');
  const legende = creer('legend', '', 'Votre note *');
  fieldset.append(legende);
  for (let n = 5; n >= 1; n -= 1) {
    // De 5 à 1 : avec le CSS (flex inversé), survoler une étoile colore aussi les précédentes
    const id = `note-${commande.commande_id}-${n}`;
    const radio = creer('input');
    radio.type = 'radio';
    radio.name = 'note';
    radio.value = n;
    radio.id = id;
    const label = creer('label', '', '★');
    label.htmlFor = id;
    label.title = `${n} étoile${n > 1 ? 's' : ''} sur 5`;
    label.append(creer('span', 'visuellement-cache', ` ${n} sur 5`));
    fieldset.append(radio, label);
  }

  const champ = creer('div', 'champ');
  const idTexte = `avis-${commande.commande_id}`;
  const label = creer('label', '', 'Votre commentaire *');
  label.htmlFor = idTexte;
  const textarea = creer('textarea');
  textarea.id = idTexte;
  textarea.name = 'description';
  textarea.rows = 3;
  textarea.maxLength = 1000;
  textarea.placeholder = 'Qu\'avez-vous pensé de votre menu ? (10 caractères minimum)';
  champ.append(label, textarea);

  const message = creer('p', 'alerte');
  message.setAttribute('role', 'alert');
  message.hidden = true;

  const bouton = creer('button', 'bouton', 'Envoyer mon avis');
  bouton.type = 'submit';

  form.append(fieldset, champ, message, bouton);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const note = Number(new FormData(form).get('note'));
    const description = textarea.value.trim();
    message.hidden = true;
    if (!note) {
      message.textContent = 'Choisissez une note de 1 à 5 étoiles.';
      message.hidden = false;
      return;
    }
    if (description.length < 10) {
      message.textContent = 'Votre commentaire doit faire au moins 10 caractères.';
      message.hidden = false;
      return;
    }
    bouton.disabled = true;
    try {
      const reponse = await Auth.fetchProtege(`/api/mes-commandes/${commande.commande_id}/avis`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note, description }),
      });
      const donnees = await reponse.json();
      if (!reponse.ok) {
        message.textContent = donnees.erreur || 'Envoi impossible.';
        message.hidden = false;
        return;
      }
      zone.replaceChildren(creerAvisEnvoye(donnees.note, donnees.description, donnees.statut));
    } catch (err) {
      if (err.message !== 'Session expirée') {
        message.textContent = 'Le serveur ne répond pas.';
        message.hidden = false;
      }
    } finally {
      bouton.disabled = false;
    }
  });

  return form;
}

function creerAvisEnvoye(note, description, statut) {
  const bloc = creer('div', 'avis-envoye');
  const titre = creer('p', 'avis-envoye__titre');
  titre.append(creer('span', 'etoiles', etoiles(note)));
  titre.append(creer('span', 'visuellement-cache', `${note} sur 5`));
  bloc.append(titre, creer('p', 'avis-envoye__texte', `« ${description} »`));
  const etat = {
    en_attente: 'Merci ! Votre avis sera publié après validation par notre équipe.',
    valide: 'Merci ! Votre avis est publié sur le site.',
    refuse: 'Votre avis n\'a pas été publié.',
  };
  bloc.append(creer('p', 'aide', etat[statut] || ''));
  return bloc;
}

function creerCarte(c) {
  const li = creer('li', 'commande-client');

  const entete = creer('div', 'commande-client__entete');
  const titre = creer('h2', '', c.menu);
  const statut = creer('span', `statut statut--${c.statut}`, STATUTS[c.statut]);
  entete.append(titre, statut);

  const infos = creer('p', 'commande-client__infos');
  infos.textContent = `Commande ${c.numero_commande} · ${c.nombre_personnes} personnes · ${dateLongue(c.date_prestation)} à ${String(c.heure_livraison).slice(0, 5)}`;

  const adresse = creer('p', 'commande-client__infos', `Livraison : ${c.adresse_livraison}, ${c.ville_livraison}`);
  const prix = creer('p', 'commande-client__total');
  prix.append('Total : ', creer('strong', '', euros(c.total)));
  if (Number(c.remise) > 0) prix.append(` (dont remise de ${euros(c.remise)})`);

  li.append(entete, infos, adresse, prix);

  if (c.statut === 'annulee') {
    li.append(creer('p', 'alerte', `Commande annulée${c.motif_annulation ? ` : ${c.motif_annulation}` : ''}.`));
  } else {
    li.append(creerProgression(c.statut));
  }

  // Historique détaillé, replié par défaut
  const details = creer('details', 'commande-client__historique');
  details.append(creer('summary', '', 'Voir l\'historique'));
  const ol = creer('ol');
  for (const h of c.historique) {
    const ligne = creer('li');
    ligne.append(creer('strong', '', STATUTS[h.statut] || h.statut), ` — ${dateHeure(h.date_changement)}`);
    ol.append(ligne);
  }
  details.append(ol);
  li.append(details);

  // Annulation : seulement en attente, avec une confirmation en deux clics
  if (c.statut === 'en_attente') {
    const zone = creer('div', 'commande-client__actions');
    const bouton = creer('button', 'bouton bouton--secondaire', 'Annuler ma commande');
    bouton.type = 'button';
    const message = creer('p', 'alerte');
    message.setAttribute('role', 'alert');
    message.hidden = true;
    let confirmation = false;
    bouton.addEventListener('click', async () => {
      if (!confirmation) {
        confirmation = true;
        bouton.textContent = 'Confirmer l\'annulation';
        bouton.classList.replace('bouton--secondaire', 'bouton--danger');
        return;
      }
      bouton.disabled = true;
      try {
        const reponse = await Auth.fetchProtege(`/api/mes-commandes/${c.commande_id}/annuler`, { method: 'PATCH' });
        const donnees = await reponse.json();
        if (!reponse.ok) {
          message.textContent = donnees.erreur || 'Annulation impossible.';
          message.hidden = false;
          bouton.disabled = false;
          return;
        }
        chargerCommandes();
      } catch (err) {
        if (err.message !== 'Session expirée') {
          message.textContent = 'Le serveur ne répond pas.';
          message.hidden = false;
          bouton.disabled = false;
        }
      }
    });
    zone.append(bouton, message);
    li.append(zone);
  }

  // Avis : seulement quand la commande est terminée
  if (c.statut === 'terminee') {
    const zone = creer('div', 'commande-client__avis');
    zone.append(c.avis_note
      ? creerAvisEnvoye(c.avis_note, c.avis_description, c.avis_statut)
      : creerFormAvis(c, zone));
    li.append(zone);
  }

  return li;
}

async function chargerCommandes() {
  try {
    const reponse = await Auth.fetchProtege('/api/mes-commandes');
    const commandes = await reponse.json();
    if (!reponse.ok) {
      resultat.textContent = commandes.erreur || 'Erreur';
      return;
    }
    liste.replaceChildren(...commandes.map(creerCarte));
    if (commandes.length === 0) {
      resultat.textContent = '';
      const vide = creer('li', 'vide');
      vide.append('Vous n\'avez pas encore passé de commande. ');
      const lien = creer('a', '', 'Découvrir nos menus');
      lien.href = 'menus.html';
      vide.append(lien);
      liste.append(vide);
    } else {
      resultat.textContent = `${commandes.length} commande${commandes.length > 1 ? 's' : ''}`;
    }
  } catch (err) {
    if (err.message !== 'Session expirée') resultat.textContent = 'Impossible de charger vos commandes.';
  }
}

if (Auth.estConnecte()) chargerCommandes();
