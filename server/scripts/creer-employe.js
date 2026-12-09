// =====================================================================
// Création d'un compte employé (ou administrateur), réservée à l'administrateur.
// D'après le cahier des charges, ces comptes ne se créent PAS depuis le site.
//
// Utilisation, depuis le dossier server :
//   node scripts/creer-employe.js
// Le mot de passe est tapé en masqué et enregistré haché (bcrypt).
// =====================================================================
require('dotenv').config();
const readline = require('readline');
const bcrypt = require('bcrypt');
const pool = require('../db');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const lignes = rl[Symbol.asyncIterator](); // lit les réponses une par une
let masquer = false;
const ecrireNormalement = rl._writeToOutput.bind(rl);
// Pendant la saisie du mot de passe, rien ne s'affiche à l'écran
rl._writeToOutput = (texte) => {
  if (!masquer) ecrireNormalement(texte);
};

async function question(texte, masque = false) {
  if (masque) {
    // La consigne est écrite sur sa propre ligne : elle reste visible pendant la saisie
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
// E-mail simple : lettres sans accent, chiffres, . _ % + - puis @ puis un domaine avec un point
const EMAIL_VALIDE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;

async function main() {
  console.log('--- Création d\'un compte du personnel Vite & Gourmand ---');
  const prenom = await question('Prénom : ');
  const nom = await question('Nom : ');
  const email = (await question('E-mail : ')).toLowerCase();
  const role = (await question('Rôle (employe / administrateur) [employe] : ')) || 'employe';
  if (!prenom || !nom || !email) throw new Error('Prénom, nom et e-mail sont obligatoires.');
  if (!EMAIL_VALIDE.test(email)) throw new Error(`E-mail invalide : « ${email} » (pas d'accent, pas de point-virgule).`);
  if (!['employe', 'administrateur'].includes(role)) throw new Error('Rôle inconnu.');

  // Mot de passe : 3 essais
  let mdp = '';
  for (let essai = 1; essai <= 3 && !mdp; essai += 1) {
    console.log('\nRègles : 10 caractères minimum, une majuscule, une minuscule, un chiffre, un caractère spécial.');
    const saisie = await question('Mot de passe ', true);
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
  const { rows } = await pool.query(
    `INSERT INTO utilisateur (email, mot_de_passe, nom, prenom, role_id)
     VALUES ($1, $2, $3, $4, (SELECT role_id FROM role WHERE libelle = $5))
     RETURNING utilisateur_id, email`,
    [email, hash, nom, prenom, role]
  );
  console.log(`✅ Compte ${role} créé : ${rows[0].email} (n° ${rows[0].utilisateur_id})`);
}

main()
  .catch((err) => {
    rl.close();
    console.error('❌', err.code === '23505' ? 'Cet e-mail est déjà utilisé.' : err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
