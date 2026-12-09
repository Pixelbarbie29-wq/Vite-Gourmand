// =====================================================================
// Vite & Gourmand – page « Créer un compte »
// Les mêmes règles sont vérifiées ici (confort de l'utilisateur)
// ET sur le serveur (sécurité : on ne fait jamais confiance au navigateur).
// =====================================================================

const form = document.getElementById('form-inscription');
const message = document.getElementById('message');
const champMdp = document.getElementById('mot_de_passe');

const REGLES = {
  longueur: (mdp) => mdp.length >= 10,
  majuscule: (mdp) => /[A-Z]/.test(mdp),
  minuscule: (mdp) => /[a-z]/.test(mdp),
  chiffre: (mdp) => /\d/.test(mdp),
  special: (mdp) => /[^\w\s]/.test(mdp),
};

function afficherErreur(texte) {
  message.textContent = texte;
  message.hidden = false;
  message.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// Bouton « Afficher / Masquer » le mot de passe
for (const bouton of document.querySelectorAll('.bouton-afficher')) {
  bouton.addEventListener('click', () => {
    const champ = document.getElementById(bouton.getAttribute('aria-controls'));
    const visible = champ.type === 'text';
    champ.type = visible ? 'password' : 'text';
    bouton.textContent = visible ? 'Afficher' : 'Masquer';
    bouton.setAttribute('aria-pressed', String(!visible));
  });
}

// Les règles du mot de passe se cochent au fur et à mesure de la saisie
champMdp.addEventListener('input', () => {
  for (const li of document.querySelectorAll('.regles-mdp li')) {
    li.classList.toggle('ok', REGLES[li.dataset.regle](champMdp.value));
  }
});

// On garde la page de retour quand on repasse à la connexion
const retour = new URLSearchParams(window.location.search).get('retour');
if (retour) {
  document.getElementById('lien-connexion').href = `connexion.html?retour=${encodeURIComponent(retour)}`;
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  message.hidden = true;

  const donnees = Object.fromEntries(
    [...new FormData(form)].map(([cle, valeur]) => [cle, valeur.trim()])
  );
  donnees.mot_de_passe = champMdp.value; // le mot de passe n'est pas « nettoyé »

  if (!donnees.prenom || !donnees.nom || !donnees.email || !donnees.mot_de_passe) {
    afficherErreur('Merci de remplir tous les champs obligatoires (*).');
    return;
  }
  if (!form.email.checkValidity()) {
    afficherErreur('L\'adresse e-mail n\'est pas valide.');
    return;
  }
  if (!Object.values(REGLES).every((regle) => regle(donnees.mot_de_passe))) {
    afficherErreur('Le mot de passe ne respecte pas toutes les règles indiquées.');
    return;
  }
  if (donnees.mot_de_passe !== form.confirmation.value) {
    afficherErreur('Les deux mots de passe ne sont pas identiques.');
    return;
  }

  delete donnees.confirmation; // inutile pour le serveur

  const bouton = form.querySelector('button[type="submit"]');
  bouton.disabled = true;
  bouton.textContent = 'Création du compte…';

  try {
    const inscription = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(donnees),
    });
    const resultat = await inscription.json();
    if (!inscription.ok) {
      afficherErreur(resultat.erreur || 'Inscription impossible.');
      return;
    }

    // Compte créé : on connecte directement l'utilisateur
    const connexion = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: donnees.email, mot_de_passe: donnees.mot_de_passe }),
    });
    const session = await connexion.json();
    if (connexion.ok) {
      Auth.enregistrer(session.token, session.role);
      window.location.href = Auth.pageDeRetour();
    } else {
      window.location.href = 'connexion.html';
    }
  } catch (err) {
    console.error(err);
    afficherErreur('Le serveur ne répond pas. Réessayez dans un instant.');
  } finally {
    bouton.disabled = false;
    bouton.textContent = 'Créer mon compte';
  }
});
