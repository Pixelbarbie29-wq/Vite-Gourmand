// Serveur Express de Vite & Gourmand
require('dotenv').config();
const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const path = require('path');
const crypto = require('crypto');
const pool = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

// Sert les pages du site (dossier client : HTML, CSS, JS)
app.use(express.static(path.join(__dirname, '..', 'client')));
// Pour l'instant, la page d'accueil redirige vers la page des menus
app.get('/', (req, res) => res.redirect('/menus.html'));

// Garde 1 : l'utilisateur doit être connecté (jeton valide)
function authentifier(req, res, next) {
  const entete = req.headers.authorization || '';
  const token = entete.startsWith('Bearer ') ? entete.slice(7) : null;
  if (!token) {
    return res.status(401).json({ erreur: 'Connexion requise' });
  }
  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch (err) {
    res.status(401).json({ erreur: 'Jeton invalide ou expiré' });
  }
}

// Garde 2 : l'utilisateur doit avoir l'un des rôles autorisés
function autoriser(...rolesAutorises) {
  return (req, res, next) => {
    if (!rolesAutorises.includes(req.user.role)) {
      return res.status(403).json({ erreur: 'Accès refusé' });
    }
    next();
  };
}
// Test : le serveur répond-il, et la base aussi ?
app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ serveur: 'ok', base: 'ok' });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ serveur: 'ok', base: 'erreur' });
  }
});

// Liste des menus, avec filtres optionnels dans l'URL :
//   /api/menus?prix_max=200&prix_min=100&theme=1&regime=2&personnes=8
// - prix_min / prix_max : fourchette de prix (prix pour le nombre minimum de personnes)
// - theme / regime      : identifiants venant des listes déroulantes
// - personnes           : nombre de convives -> menus possibles pour ce nombre
app.get('/api/menus', async (req, res) => {
  const filtres = {
    prix_min: 'm.prix_minimum >= $',
    prix_max: 'm.prix_minimum <= $',
    theme: 'm.theme_id = $',
    regime: 'm.regime_id = $',
    personnes: 'm.nombre_personnes_minimum <= $',
  };

  const conditions = [];
  const valeurs = [];

  for (const [nom, condition] of Object.entries(filtres)) {
    const brut = req.query[nom];
    if (brut === undefined || brut === '') continue; // filtre non utilisé

    const nombre = Number(brut);
    if (!Number.isFinite(nombre) || nombre < 0) {
      return res.status(400).json({ erreur: `Valeur invalide pour le filtre « ${nom} »` });
    }

    valeurs.push(nombre);
    // La valeur n'est jamais collée dans le SQL : on ajoute seulement $1, $2...
    conditions.push(condition + valeurs.length);
  }

  const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';

  try {
    const { rows } = await pool.query(
      `SELECT m.menu_id, m.titre, m.description, m.nombre_personnes_minimum,
              m.prix_minimum, m.quantite_restante,
              t.libelle AS theme, r.libelle AS regime
       FROM menu m
       JOIN theme t ON t.theme_id = m.theme_id
       JOIN regime r ON r.regime_id = m.regime_id
       ${where}
       ORDER BY m.prix_minimum`,
      valeurs
    );
    res.json(rows);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ erreur: 'Erreur serveur' });
  }
});

// Détail d'un menu : informations, conditions, plats (entrées, plats, desserts) et allergènes
app.get('/api/menus/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ erreur: 'Identifiant de menu invalide' });
  }

  try {
    const { rows: menus } = await pool.query(
      `SELECT m.menu_id, m.titre, m.description, m.nombre_personnes_minimum,
              m.prix_minimum, m.conditions, m.quantite_restante,
              t.libelle AS theme, r.libelle AS regime
       FROM menu m
       JOIN theme t ON t.theme_id = m.theme_id
       JOIN regime r ON r.regime_id = m.regime_id
       WHERE m.menu_id = $1`,
      [id]
    );

    if (menus.length === 0) {
      return res.status(404).json({ erreur: 'Menu introuvable' });
    }

    // Plats du menu, avec la liste de leurs allergènes (tableau vide s'il n'y en a pas)
    const { rows: plats } = await pool.query(
      `SELECT p.plat_id, p.nom, p.type_plat,
              COALESCE(
                ARRAY_AGG(a.libelle ORDER BY a.libelle) FILTER (WHERE a.libelle IS NOT NULL),
                '{}'
              ) AS allergenes
       FROM menu_plat mp
       JOIN plat p ON p.plat_id = mp.plat_id
       LEFT JOIN plat_allergene pa ON pa.plat_id = p.plat_id
       LEFT JOIN allergene a ON a.allergene_id = pa.allergene_id
       WHERE mp.menu_id = $1
       GROUP BY p.plat_id
       ORDER BY CASE p.type_plat WHEN 'entree' THEN 1 WHEN 'plat' THEN 2 ELSE 3 END, p.nom`,
      [id]
    );

    res.json({ ...menus[0], plats });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ erreur: 'Erreur serveur' });
  }
});

// Listes pour remplir les menus déroulants des filtres
app.get('/api/themes', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT theme_id, libelle FROM theme ORDER BY libelle');
    res.json(rows);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ erreur: 'Erreur serveur' });
  }
});

app.get('/api/regimes', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT regime_id, libelle FROM regime ORDER BY libelle');
    res.json(rows);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ erreur: 'Erreur serveur' });
  }
});

// Inscription d'un utilisateur
app.post('/api/auth/register', async (req, res) => {
  const { mot_de_passe, nom, prenom, telephone,
          adresse_postale, code_postal, ville } = req.body;
  // L'e-mail est enregistré en minuscules : « Marie@Mail.fr » et « marie@mail.fr » = même compte
  const email = String(req.body.email || '').trim().toLowerCase();

  if (!email || !mot_de_passe || !nom || !prenom) {
    return res.status(400).json({ erreur: 'Champs obligatoires manquants' });
  }

  // Mot de passe : 10 caractères min, majuscule, minuscule, chiffre, caractère spécial
  const mdpValide = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^\w\s]).{10,}$/;
  if (!mdpValide.test(mot_de_passe)) {
    return res.status(400).json({
      erreur: 'Mot de passe : 10 caractères minimum, avec majuscule, minuscule, chiffre et caractère spécial'
    });
  }

  try {
    const hash = await bcrypt.hash(mot_de_passe, 10);
    const { rows } = await pool.query(
      `INSERT INTO utilisateur
         (email, mot_de_passe, nom, prenom, telephone, adresse_postale, code_postal, ville, role_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,
         (SELECT role_id FROM role WHERE libelle = 'utilisateur'))
       RETURNING utilisateur_id, email, nom, prenom`,
      [email, hash, nom, prenom, telephone, adresse_postale, code_postal, ville]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ erreur: 'Cet email est déjà utilisé' });
    }
    console.error(err.message);
    res.status(500).json({ erreur: 'Erreur serveur' });
  }
});

// Connexion
app.post('/api/auth/login', async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const { mot_de_passe } = req.body;
  if (!email || !mot_de_passe) {
    return res.status(400).json({ erreur: 'E-mail et mot de passe obligatoires' });
  }
  try {
    const { rows } = await pool.query(
      `SELECT u.utilisateur_id, u.email, u.mot_de_passe, u.actif, r.libelle AS role
       FROM utilisateur u JOIN role r ON r.role_id = u.role_id
       WHERE LOWER(u.email) = $1`,
      [email]
    );
    const user = rows[0];
    const ok = user && user.actif && await bcrypt.compare(mot_de_passe, user.mot_de_passe);
    if (!ok) {
      return res.status(401).json({ erreur: 'Email ou mot de passe incorrect' });
    }
    const token = jwt.sign(
      { id: user.utilisateur_id, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: '2h' }
    );
    res.json({ token, role: user.role });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ erreur: 'Erreur serveur' });
  }
});
// Profil de l'utilisateur connecté
app.get('/api/me', authentifier, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT u.utilisateur_id, u.email, u.nom, u.prenom, u.telephone,
              u.adresse_postale, u.code_postal, u.ville, r.libelle AS role
       FROM utilisateur u JOIN role r ON r.role_id = u.role_id
       WHERE u.utilisateur_id = $1`,
      [req.user.id]
    );
    res.json(rows[0]);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ erreur: 'Erreur serveur' });
  }
});

// ---------------------------------------------------------------------
// Commandes
// ---------------------------------------------------------------------

// Règles de prix (le serveur recalcule TOUJOURS le prix : on ne croit jamais
// un prix envoyé par le navigateur)
const REMISE_TAUX = 0.10;          // 10 % de remise...
const REMISE_PERSONNES_EN_PLUS = 5; // ...à partir de 5 personnes de plus que le minimum
const LIVRAISON_FIXE = 5;          // 5 € hors Bordeaux...
const LIVRAISON_PAR_KM = 0.59;     // ...+ 0,59 € par km

const arrondir = (n) => Math.round(n * 100) / 100;

function estBordeaux(ville) {
  return ville.trim().toLowerCase() === 'bordeaux';
}

function calculerPrix(menu, nombrePersonnes, ville, distanceKm) {
  const prixParPersonne = Number(menu.prix_minimum) / menu.nombre_personnes_minimum;
  const prixBase = prixParPersonne * nombrePersonnes;
  const remise = nombrePersonnes >= menu.nombre_personnes_minimum + REMISE_PERSONNES_EN_PLUS
    ? prixBase * REMISE_TAUX
    : 0;
  const prixLivraison = estBordeaux(ville) ? 0 : LIVRAISON_FIXE + LIVRAISON_PAR_KM * distanceKm;
  return {
    remise: arrondir(remise),
    prix_menu: arrondir(prixBase - remise),
    prix_livraison: arrondir(prixLivraison),
    total: arrondir(prixBase - remise + prixLivraison),
  };
}

// Numéro lisible et unique, ex. VG-20261209-4F7A2C
function genererNumeroCommande() {
  const date = new Date().toISOString().slice(0, 10).replaceAll('-', '');
  const aleatoire = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `VG-${date}-${aleatoire}`;
}

// Passer une commande (utilisateur connecté)
app.post('/api/commandes', authentifier, async (req, res) => {
  const menuId = Number(req.body.menu_id);
  const nombrePersonnes = Number(req.body.nombre_personnes);
  const datePrestation = String(req.body.date_prestation || '');
  const heureLivraison = String(req.body.heure_livraison || '');
  const adresse = String(req.body.adresse_livraison || '').trim();
  const ville = String(req.body.ville_livraison || '').trim();
  const distanceKm = estBordeaux(ville) ? 0 : Number(req.body.distance_km);

  // 1. Vérification des données reçues
  if (!Number.isInteger(menuId) || menuId <= 0) {
    return res.status(400).json({ erreur: 'Menu invalide' });
  }
  if (!Number.isInteger(nombrePersonnes) || nombrePersonnes <= 0) {
    return res.status(400).json({ erreur: 'Nombre de personnes invalide' });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePrestation) || Number.isNaN(Date.parse(datePrestation))) {
    return res.status(400).json({ erreur: 'Date de prestation invalide' });
  }
  const demain = new Date();
  demain.setDate(demain.getDate() + 1);
  if (datePrestation < demain.toISOString().slice(0, 10)) {
    return res.status(400).json({ erreur: 'La prestation doit avoir lieu au plus tôt demain' });
  }
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(heureLivraison)) {
    return res.status(400).json({ erreur: 'Heure de livraison invalide' });
  }
  if (!adresse || !ville || adresse.length > 255 || ville.length > 100) {
    return res.status(400).json({ erreur: 'Adresse de livraison incomplète' });
  }
  if (!Number.isFinite(distanceKm) || distanceKm < 0 || distanceKm > 500) {
    return res.status(400).json({ erreur: 'Distance depuis Bordeaux invalide' });
  }

  // 2. Transaction : tout réussit, ou rien n'est enregistré
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // FOR UPDATE « verrouille » la ligne du menu : si deux clients commandent
    // le dernier menu en même temps, le second attend et voit le stock à jour.
    const { rows } = await client.query(
      `SELECT menu_id, titre, prix_minimum, nombre_personnes_minimum, quantite_restante
       FROM menu WHERE menu_id = $1 FOR UPDATE`,
      [menuId]
    );
    const menu = rows[0];
    if (!menu) {
      await client.query('ROLLBACK');
      return res.status(404).json({ erreur: 'Menu introuvable' });
    }
    if (menu.quantite_restante <= 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({ erreur: 'Ce menu n\'est plus disponible' });
    }
    if (nombrePersonnes < menu.nombre_personnes_minimum) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        erreur: `Ce menu est prévu pour ${menu.nombre_personnes_minimum} personnes minimum`,
      });
    }

    const prix = calculerPrix(menu, nombrePersonnes, ville, distanceKm);
    const numero = genererNumeroCommande();

    const { rows: commandes } = await client.query(
      `INSERT INTO commande
         (numero_commande, utilisateur_id, menu_id, date_prestation, heure_livraison,
          adresse_livraison, ville_livraison, distance_km, nombre_personnes,
          prix_menu, remise, prix_livraison)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       RETURNING commande_id, numero_commande, statut, date_commande`,
      [numero, req.user.id, menuId, datePrestation, heureLivraison, adresse, ville,
       distanceKm, nombrePersonnes, prix.prix_menu, prix.remise, prix.prix_livraison]
    );
    const commande = commandes[0];

    await client.query(
      'UPDATE menu SET quantite_restante = quantite_restante - 1 WHERE menu_id = $1',
      [menuId]
    );
    await client.query(
      'INSERT INTO suivi_commande (commande_id, statut) VALUES ($1, $2)',
      [commande.commande_id, commande.statut]
    );

    await client.query('COMMIT');
    res.status(201).json({ ...commande, menu: menu.titre, nombre_personnes: nombrePersonnes, ...prix });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err.message);
    res.status(500).json({ erreur: 'Erreur serveur' });
  } finally {
    client.release(); // on rend la connexion au « pool »
  }
});

// ---------------------------------------------------------------------
// Espace client : mes commandes et mes avis
// Le client ne voit et ne modifie QUE ses propres commandes (utilisateur_id = req.user.id)
// ---------------------------------------------------------------------

// Liste de mes commandes, avec l'avis éventuel
app.get('/api/mes-commandes', authentifier, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT c.commande_id, c.numero_commande, c.statut, c.date_commande, c.date_prestation,
              c.heure_livraison, c.adresse_livraison, c.ville_livraison, c.nombre_personnes,
              c.prix_menu, c.remise, c.prix_livraison, c.prix_menu + c.prix_livraison AS total,
              c.motif_annulation, m.menu_id, m.titre AS menu,
              a.note AS avis_note, a.description AS avis_description, a.statut AS avis_statut
       FROM commande c
       JOIN menu m ON m.menu_id = c.menu_id
       LEFT JOIN avis a ON a.commande_id = c.commande_id
       WHERE c.utilisateur_id = $1
       ORDER BY c.date_commande DESC`,
      [req.user.id]
    );

    // Historique des statuts de toutes ces commandes, en une seule requête
    const ids = rows.map((c) => c.commande_id);
    const { rows: suivis } = ids.length
      ? await pool.query(
        `SELECT commande_id, statut, date_changement FROM suivi_commande
         WHERE commande_id = ANY($1) ORDER BY date_changement, suivi_id`,
        [ids]
      )
      : { rows: [] };

    res.json(rows.map((c) => ({
      ...c,
      historique: suivis.filter((s) => s.commande_id === c.commande_id),
    })));
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ erreur: 'Erreur serveur' });
  }
});

// Annuler ma commande : seulement tant qu'elle n'a pas été acceptée par l'équipe
app.patch('/api/mes-commandes/:id/annuler', authentifier, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ erreur: 'Identifiant invalide' });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `SELECT commande_id, statut, menu_id FROM commande
       WHERE commande_id = $1 AND utilisateur_id = $2 FOR UPDATE`,
      [id, req.user.id]
    );
    const commande = rows[0];
    // 404 aussi si la commande appartient à quelqu'un d'autre : on ne révèle pas qu'elle existe
    if (!commande) {
      await client.query('ROLLBACK');
      return res.status(404).json({ erreur: 'Commande introuvable' });
    }
    if (commande.statut === 'annulee') {
      await client.query('ROLLBACK');
      return res.status(409).json({ erreur: 'Cette commande est déjà annulée' });
    }
    if (commande.statut !== 'en_attente') {
      await client.query('ROLLBACK');
      return res.status(409).json({
        erreur: 'Cette commande a déjà été acceptée : contactez-nous pour l\'annuler',
      });
    }
    await client.query(
      `UPDATE commande SET statut = 'annulee', motif_annulation = 'Annulée par le client'
       WHERE commande_id = $1`,
      [id]
    );
    await client.query(
      'UPDATE menu SET quantite_restante = quantite_restante + 1 WHERE menu_id = $1',
      [commande.menu_id]
    );
    await client.query(
      `INSERT INTO suivi_commande (commande_id, statut) VALUES ($1, 'annulee')`,
      [id]
    );
    await client.query('COMMIT');
    res.json({ commande_id: id, statut: 'annulee' });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err.message);
    res.status(500).json({ erreur: 'Erreur serveur' });
  } finally {
    client.release();
  }
});

// Donner mon avis : une seule fois par commande, et seulement quand elle est terminée.
// L'avis est « en attente » : il ne sera visible sur le site qu'après validation par l'équipe.
app.post('/api/mes-commandes/:id/avis', authentifier, async (req, res) => {
  const id = Number(req.params.id);
  const note = Number(req.body.note);
  const description = String(req.body.description || '').trim();

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ erreur: 'Identifiant invalide' });
  }
  if (!Number.isInteger(note) || note < 1 || note > 5) {
    return res.status(400).json({ erreur: 'La note doit être comprise entre 1 et 5' });
  }
  if (description.length < 10 || description.length > 1000) {
    return res.status(400).json({ erreur: 'Le commentaire doit faire entre 10 et 1000 caractères' });
  }

  try {
    const { rows } = await pool.query(
      'SELECT statut FROM commande WHERE commande_id = $1 AND utilisateur_id = $2',
      [id, req.user.id]
    );
    if (!rows[0]) return res.status(404).json({ erreur: 'Commande introuvable' });
    if (rows[0].statut !== 'terminee') {
      return res.status(409).json({ erreur: 'Vous pourrez donner votre avis une fois la commande terminée' });
    }

    const { rows: avis } = await pool.query(
      `INSERT INTO avis (commande_id, utilisateur_id, note, description)
       VALUES ($1, $2, $3, $4)
       RETURNING note, description, statut`,
      [id, req.user.id, note, description]
    );
    res.status(201).json(avis[0]);
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ erreur: 'Vous avez déjà donné votre avis sur cette commande' });
    }
    console.error(err.message);
    res.status(500).json({ erreur: 'Erreur serveur' });
  }
});

// ---------------------------------------------------------------------
// Espace employé : gestion des commandes
// Toutes ces routes exigent d'être connecté ET d'avoir le rôle employé ou administrateur
// ---------------------------------------------------------------------
const estPersonnel = [authentifier, autoriser('employe', 'administrateur')];

// Étapes autorisées pour chaque statut (on ne peut pas sauter d'étape ni revenir en arrière)
const TRANSITIONS = {
  en_attente: ['accepte', 'annulee'],
  accepte: ['en_preparation', 'annulee'],
  en_preparation: ['en_cours_livraison', 'annulee'],
  en_cours_livraison: ['livre'],
  livre: ['attente_retour_materiel', 'terminee'],
  attente_retour_materiel: ['terminee'],
  terminee: [],
  annulee: [],
};

// Liste des commandes, avec filtres : ?statut=en_attente&recherche=dupont
app.get('/api/staff/commandes', ...estPersonnel, async (req, res) => {
  const conditions = [];
  const valeurs = [];

  if (req.query.statut) {
    if (!Object.hasOwn(TRANSITIONS, req.query.statut)) {
      return res.status(400).json({ erreur: 'Statut inconnu' });
    }
    valeurs.push(req.query.statut);
    conditions.push(`c.statut = $${valeurs.length}`);
  }
  if (req.query.recherche) {
    // Recherche dans le nom, le prénom, l'e-mail du client ou le numéro de commande
    valeurs.push(`%${String(req.query.recherche).trim()}%`);
    const n = valeurs.length;
    conditions.push(`(u.nom ILIKE $${n} OR u.prenom ILIKE $${n} OR u.email ILIKE $${n} OR c.numero_commande ILIKE $${n})`);
  }
  const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';

  try {
    const { rows } = await pool.query(
      `SELECT c.commande_id, c.numero_commande, c.statut, c.date_commande, c.date_prestation,
              c.heure_livraison, c.ville_livraison, c.nombre_personnes,
              c.prix_menu + c.prix_livraison AS total,
              m.titre AS menu, u.prenom, u.nom, u.email
       FROM commande c
       JOIN menu m ON m.menu_id = c.menu_id
       JOIN utilisateur u ON u.utilisateur_id = c.utilisateur_id
       ${where}
       ORDER BY c.date_prestation, c.heure_livraison`,
      valeurs
    );
    res.json(rows);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ erreur: 'Erreur serveur' });
  }
});

// Détail d'une commande, avec les coordonnées du client et l'historique des statuts
app.get('/api/staff/commandes/:id', ...estPersonnel, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ erreur: 'Identifiant invalide' });
  }
  try {
    const { rows } = await pool.query(
      `SELECT c.*, m.titre AS menu, u.prenom, u.nom, u.email, u.telephone
       FROM commande c
       JOIN menu m ON m.menu_id = c.menu_id
       JOIN utilisateur u ON u.utilisateur_id = c.utilisateur_id
       WHERE c.commande_id = $1`,
      [id]
    );
    if (!rows[0]) return res.status(404).json({ erreur: 'Commande introuvable' });

    const { rows: historique } = await pool.query(
      `SELECT s.statut, s.date_changement, e.prenom AS employe_prenom, e.nom AS employe_nom
       FROM suivi_commande s
       LEFT JOIN utilisateur e ON e.utilisateur_id = s.employe_id
       WHERE s.commande_id = $1
       ORDER BY s.date_changement, s.suivi_id`,
      [id]
    );

    const commande = rows[0];
    res.json({ ...commande, etapes_possibles: TRANSITIONS[commande.statut], historique });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ erreur: 'Erreur serveur' });
  }
});

// Faire avancer (ou annuler) une commande
app.patch('/api/staff/commandes/:id/statut', ...estPersonnel, async (req, res) => {
  const id = Number(req.params.id);
  const nouveau = String(req.body.statut || '');
  const motif = String(req.body.motif_annulation || '').trim();
  const contact = String(req.body.mode_contact_annulation || '');

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ erreur: 'Identifiant invalide' });
  }
  if (!Object.hasOwn(TRANSITIONS, nouveau)) {
    return res.status(400).json({ erreur: 'Statut inconnu' });
  }
  // Annuler une commande : le client doit avoir été contacté, et le motif est obligatoire
  if (nouveau === 'annulee' && (!motif || !['gsm', 'mail'].includes(contact))) {
    return res.status(400).json({
      erreur: 'Pour annuler, indiquez le motif et le moyen utilisé pour contacter le client (GSM ou mail)',
    });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      'SELECT commande_id, statut, menu_id, pret_materiel FROM commande WHERE commande_id = $1 FOR UPDATE',
      [id]
    );
    const commande = rows[0];
    if (!commande) {
      await client.query('ROLLBACK');
      return res.status(404).json({ erreur: 'Commande introuvable' });
    }
    if (!TRANSITIONS[commande.statut].includes(nouveau)) {
      await client.query('ROLLBACK');
      return res.status(409).json({ erreur: `Impossible de passer de « ${commande.statut} » à « ${nouveau} »` });
    }
    // Après la livraison : « retour de matériel » seulement si du matériel a été prêté
    if (nouveau === 'attente_retour_materiel' && !commande.pret_materiel) {
      await client.query('ROLLBACK');
      return res.status(409).json({ erreur: 'Aucun matériel n\'a été prêté pour cette commande' });
    }
    if (commande.statut === 'livre' && nouveau === 'terminee' && commande.pret_materiel) {
      await client.query('ROLLBACK');
      return res.status(409).json({ erreur: 'Du matériel a été prêté : passez d\'abord par « en attente du retour de matériel »' });
    }

    const annulation = nouveau === 'annulee';
    const materielRendu = commande.statut === 'attente_retour_materiel' && nouveau === 'terminee';
    await client.query(
      `UPDATE commande
       SET statut = $1,
           motif_annulation = COALESCE($2, motif_annulation),
           mode_contact_annulation = COALESCE($3, mode_contact_annulation),
           restitution_materiel = restitution_materiel OR $4
       WHERE commande_id = $5`,
      [nouveau, annulation ? motif : null, annulation ? contact : null, materielRendu, id]
    );
    // Commande annulée : le menu redevient disponible
    if (nouveau === 'annulee') {
      await client.query(
        'UPDATE menu SET quantite_restante = quantite_restante + 1 WHERE menu_id = $1',
        [commande.menu_id]
      );
    }
    await client.query(
      'INSERT INTO suivi_commande (commande_id, statut, employe_id) VALUES ($1, $2, $3)',
      [id, nouveau, req.user.id]
    );
    await client.query('COMMIT');
    res.json({ commande_id: id, statut: nouveau, etapes_possibles: TRANSITIONS[nouveau] });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err.message);
    res.status(500).json({ erreur: 'Erreur serveur' });
  } finally {
    client.release();
  }
});

// ---------------------------------------------------------------------
// Espace employé : gestion des menus
// ---------------------------------------------------------------------

// Tous les plats, avec leurs allergènes (pour composer un menu)
app.get('/api/staff/plats', ...estPersonnel, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT p.plat_id, p.nom, p.type_plat,
              COALESCE(ARRAY_AGG(a.libelle ORDER BY a.libelle) FILTER (WHERE a.libelle IS NOT NULL), '{}') AS allergenes
       FROM plat p
       LEFT JOIN plat_allergene pa ON pa.plat_id = p.plat_id
       LEFT JOIN allergene a ON a.allergene_id = pa.allergene_id
       GROUP BY p.plat_id
       ORDER BY CASE p.type_plat WHEN 'entree' THEN 1 WHEN 'plat' THEN 2 ELSE 3 END, p.nom`
    );
    res.json(rows);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ erreur: 'Erreur serveur' });
  }
});

// Tous les menus avec la liste de leurs plats (même ceux qui ne sont plus en stock)
app.get('/api/staff/menus', ...estPersonnel, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT m.menu_id, m.titre, m.description, m.nombre_personnes_minimum, m.prix_minimum,
              m.conditions, m.quantite_restante, m.theme_id, m.regime_id,
              t.libelle AS theme, r.libelle AS regime,
              COALESCE(ARRAY_AGG(mp.plat_id) FILTER (WHERE mp.plat_id IS NOT NULL), '{}') AS plats,
              (SELECT COUNT(*) FROM commande c WHERE c.menu_id = m.menu_id)::int AS nb_commandes
       FROM menu m
       JOIN theme t ON t.theme_id = m.theme_id
       JOIN regime r ON r.regime_id = m.regime_id
       LEFT JOIN menu_plat mp ON mp.menu_id = m.menu_id
       GROUP BY m.menu_id, t.libelle, r.libelle
       ORDER BY m.titre`
    );
    res.json(rows);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ erreur: 'Erreur serveur' });
  }
});

// Vérifie et nettoie les données d'un menu envoyées par le formulaire.
// Renvoie { erreur } ou { menu }.
function validerMenu(corps) {
  const menu = {
    titre: String(corps.titre || '').trim(),
    description: String(corps.description || '').trim(),
    conditions: String(corps.conditions || '').trim(),
    nombre_personnes_minimum: Number(corps.nombre_personnes_minimum),
    prix_minimum: Number(corps.prix_minimum),
    quantite_restante: Number(corps.quantite_restante),
    theme_id: Number(corps.theme_id),
    regime_id: Number(corps.regime_id),
    plats: Array.isArray(corps.plats) ? [...new Set(corps.plats.map(Number))] : [],
  };
  if (menu.titre.length < 3 || menu.titre.length > 150) return { erreur: 'Le titre doit faire entre 3 et 150 caractères' };
  if (menu.description.length < 10) return { erreur: 'La description doit faire au moins 10 caractères' };
  if (menu.conditions.length < 10) return { erreur: 'Les conditions doivent faire au moins 10 caractères' };
  if (!Number.isInteger(menu.nombre_personnes_minimum) || menu.nombre_personnes_minimum < 1 || menu.nombre_personnes_minimum > 500) {
    return { erreur: 'Nombre de personnes minimum invalide' };
  }
  if (!Number.isFinite(menu.prix_minimum) || menu.prix_minimum <= 0 || menu.prix_minimum > 100000) {
    return { erreur: 'Prix invalide' };
  }
  menu.prix_minimum = Math.round(menu.prix_minimum * 100) / 100;
  if (!Number.isInteger(menu.quantite_restante) || menu.quantite_restante < 0 || menu.quantite_restante > 10000) {
    return { erreur: 'Stock invalide' };
  }
  if (!Number.isInteger(menu.theme_id) || !Number.isInteger(menu.regime_id)) return { erreur: 'Thème ou régime invalide' };
  if (menu.plats.length === 0 || !menu.plats.every((id) => Number.isInteger(id) && id > 0)) {
    return { erreur: 'Choisissez au moins un plat' };
  }
  return { menu };
}

// Enregistre un menu (création si id est null, sinon modification) + sa composition
async function enregistrerMenu(id, menu) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const valeurs = [menu.titre, menu.description, menu.nombre_personnes_minimum, menu.prix_minimum,
      menu.conditions, menu.quantite_restante, menu.theme_id, menu.regime_id];
    let menuId = id;
    if (id === null) {
      const { rows } = await client.query(
        `INSERT INTO menu (titre, description, nombre_personnes_minimum, prix_minimum,
                           conditions, quantite_restante, theme_id, regime_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING menu_id`,
        valeurs
      );
      menuId = rows[0].menu_id;
    } else {
      const { rowCount } = await client.query(
        `UPDATE menu SET titre=$1, description=$2, nombre_personnes_minimum=$3, prix_minimum=$4,
                         conditions=$5, quantite_restante=$6, theme_id=$7, regime_id=$8
         WHERE menu_id = $9`,
        [...valeurs, id]
      );
      if (rowCount === 0) {
        await client.query('ROLLBACK');
        return null;
      }
      await client.query('DELETE FROM menu_plat WHERE menu_id = $1', [id]);
    }
    // Composition : une ligne par plat dans la table de liaison menu_plat
    await client.query(
      'INSERT INTO menu_plat (menu_id, plat_id) SELECT $1, UNNEST($2::int[])',
      [menuId, menu.plats]
    );
    await client.query('COMMIT');
    return menuId;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// 23503 = clé étrangère invalide (thème, régime ou plat qui n'existe pas)
function erreurMenu(err, res) {
  if (err.code === '23503') return res.status(400).json({ erreur: 'Thème, régime ou plat inexistant' });
  console.error(err.message);
  return res.status(500).json({ erreur: 'Erreur serveur' });
}

app.post('/api/staff/menus', ...estPersonnel, async (req, res) => {
  const { erreur, menu } = validerMenu(req.body);
  if (erreur) return res.status(400).json({ erreur });
  try {
    const menuId = await enregistrerMenu(null, menu);
    res.status(201).json({ menu_id: menuId });
  } catch (err) {
    erreurMenu(err, res);
  }
});

app.put('/api/staff/menus/:id', ...estPersonnel, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ erreur: 'Identifiant invalide' });
  const { erreur, menu } = validerMenu(req.body);
  if (erreur) return res.status(400).json({ erreur });
  try {
    const menuId = await enregistrerMenu(id, menu);
    if (menuId === null) return res.status(404).json({ erreur: 'Menu introuvable' });
    res.json({ menu_id: menuId });
  } catch (err) {
    erreurMenu(err, res);
  }
});

// Supprimer un menu : impossible s'il a déjà été commandé (les commandes doivent garder leur menu)
app.delete('/api/staff/menus/:id', ...estPersonnel, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ erreur: 'Identifiant invalide' });
  try {
    const { rowCount } = await pool.query('DELETE FROM menu WHERE menu_id = $1', [id]);
    if (rowCount === 0) return res.status(404).json({ erreur: 'Menu introuvable' });
    res.status(204).end();
  } catch (err) {
    if (err.code === '23503') {
      return res.status(409).json({
        erreur: 'Ce menu a déjà été commandé : il ne peut pas être supprimé. Mettez son stock à 0 pour le retirer de la vente.',
      });
    }
    console.error(err.message);
    res.status(500).json({ erreur: 'Erreur serveur' });
  }
});

// Indiquer si du matériel est prêté (possible tant que la commande n'est pas livrée)
app.patch('/api/staff/commandes/:id/materiel', ...estPersonnel, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0 || typeof req.body.pret_materiel !== 'boolean') {
    return res.status(400).json({ erreur: 'Données invalides' });
  }
  try {
    const { rows } = await pool.query(
      `UPDATE commande SET pret_materiel = $1
       WHERE commande_id = $2 AND statut IN ('en_attente', 'accepte', 'en_preparation', 'en_cours_livraison')
       RETURNING pret_materiel`,
      [req.body.pret_materiel, id]
    );
    if (!rows[0]) {
      return res.status(409).json({ erreur: 'Modification impossible pour cette commande' });
    }
    res.json(rows[0]);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ erreur: 'Erreur serveur' });
  }
});

app.listen(PORT, () => {
  console.log(`Serveur lancé sur http://localhost:${PORT}`);
});