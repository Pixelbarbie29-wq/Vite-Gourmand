// =====================================================================
// Vite & Gourmand – page « Connexion »
// =====================================================================

const form = document.getElementById('form-connexion');
const message = document.getElementById('message');

function afficherErreur(texte) {
  message.textContent = texte;
  message.hidden = false;
}

// Bouton « Afficher / Masquer » le mot de passe (pratique sur mobile)
for (const bouton of document.querySelectorAll('.bouton-afficher')) {
  bouton.addEventListener('click', () => {
    const champ = document.getElementById(bouton.getAttribute('aria-controls'));
    const visible = champ.type === 'text';
    champ.type = visible ? 'password' : 'text';
    bouton.textContent = visible ? 'Afficher' : 'Masquer';
    bouton.setAttribute('aria-pressed', String(!visible));
  });
}

// On garde la page de retour quand on passe à l'inscription
const retour = new URLSearchParams(window.location.search).get('retour');
if (retour) {
  document.getElementById('lien-inscription').href = `inscription.html?retour=${encodeURIComponent(retour)}`;
}

// Déjà connecté(e) ? Inutile de rester sur cette page
if (Auth.estConnecte()) {
  window.location.href = Auth.pageDeRetour();
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  message.hidden = true;

  const email = form.email.value.trim();
  const motDePasse = form.mot_de_passe.value;

  if (!email || !motDePasse) {
    afficherErreur('Merci de remplir votre e-mail et votre mot de passe.');
    return;
  }

  const bouton = form.querySelector('button[type="submit"]');
  bouton.disabled = true;
  bouton.textContent = 'Connexion…';

  try {
    const reponse = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, mot_de_passe: motDePasse }),
    });
    const donnees = await reponse.json();

    if (!reponse.ok) {
      // Message volontairement vague : on ne dit pas si c'est l'e-mail ou le mot de passe
      // qui est faux, pour ne pas aider quelqu'un à deviner les comptes existants.
      afficherErreur(donnees.erreur || 'Connexion impossible.');
      return;
    }

    Auth.enregistrer(donnees.token, donnees.role);
    window.location.href = Auth.pageDeRetour();
  } catch (err) {
    console.error(err);
    afficherErreur('Le serveur ne répond pas. Réessayez dans un instant.');
  } finally {
    bouton.disabled = false;
    bouton.textContent = 'Se connecter';
  }
});
