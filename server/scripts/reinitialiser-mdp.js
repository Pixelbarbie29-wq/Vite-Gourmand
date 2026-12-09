// =====================================================================
// Réinitialiser le mot de passe d'un compte (outil de l'administrateur).
// En attendant la page « Mot de passe oublié » (qui demande l'envoi d'e-mails).
//
// Utilisation, depuis le dossier server :
//   node scripts/reinitialiser-mdp.js
// Le nouveau mot de passe est tapé en masqué et enregistré haché (bcrypt).
// =====================================================================
require('dotenv').config();
const readline = require('readline');
const bcrypt = require('bcrypt');
const pool = require('../db');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const lignes = rl[Symbol.asyncIterator]();
let masquer = false;
const ecrireNormalement = rl._writeToOutput.bind(rl);
rl._writeToOutput = (texte) => {
  if (!masquer) ecrireNormalement(texte);
};

async function question(texte, masque = false) {
  if (masque) {
    console.log(`${texte}(rien ne s'affiche pendant la frappe, c'est normal, puis Entrée)`);
  } else {
    process.stdout.write(texte);
  }
  masquer = masque;
  const { value, done } = await lignes.next();
  masquer = false;
  if (masque) console.log('   ✓ saisi');
  if (done) throw new Error('Saisie interrompue.');
  return masque ? value : value.trim();
}

const MDP_VALIDE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^\w\s]).{10,}$/;

async function main() {
  console.log('--- Réinitialisation d\'un mot de passe Vite & Gourmand ---');
  const email = (await question('E-mail du compte : ')).toLowerCase();

  const { rows } = await pool.query(
    `SELECT u.utilisateur_id, u.prenom, u.nom, r.libelle AS role
     FROM utilisateur u JOIN role r ON r.role_id = u.role_id
     WHERE LOWER(u.email) = $1`,
    [email]
  );
  const compte = rows[0];
  if (!compte) throw new Error(`Aucun compte avec l'e-mail « ${email} ».`);
  console.log(`Compte trouvé : ${compte.prenom} ${compte.nom} (${compte.role})`);

  let mdp = '';
  for (let essai = 1; essai <= 3 && !mdp; essai += 1) {
    console.log('\nRègles : 10 caractères minimum, une majuscule, une minuscule, un chiffre, un caractère spécial.');
    const saisie = await question('Nouveau mot de passe ', true);
    const confirmation = await question('Confirmer le mot de passe ', true);
    if (!MDP_VALIDE.test(saisie)) {
      console.log('⚠️  Mot de passe trop faible, recommencez.');
    } else if (saisie !== confirmation) {
      console.log('⚠️  Les deux saisies sont différentes, recommencez.');
    } else {
      mdp = saisie;
    }
  }
  rl.close();
  if (!mdp) throw new Error('Mot de passe non valide après 3 essais.');

  const hash = await bcrypt.hash(mdp, 10);
  await pool.query('UPDATE utilisateur SET mot_de_passe = $1 WHERE utilisateur_id = $2', [hash, compte.utilisateur_id]);
  console.log(`✅ Mot de passe modifié pour ${email}`);
}

main()
  .catch((err) => {
    rl.close();
    console.error('❌', err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
