// Serveur Express de Vite & Gourmand
require('dotenv').config();
const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const path = require('path');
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

// Zone réservée aux employés et administrateurs
app.get('/api/staff/test', authentifier, autoriser('employe', 'administrateur'), (req, res) => {
  res.json({ message: 'Bienvenue dans la zone du personnel' });
});
app.listen(PORT, () => {
  console.log(`Serveur lancé sur http://localhost:${PORT}`);
});