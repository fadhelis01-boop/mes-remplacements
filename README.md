# Mes remplacements (appli web)

Appli pour téléphone (iPhone et Android) et ordinateur : noter ses heures et jours de remplacement, y compris le week-end et les jours fériés, avec les totaux par mois et par année.

- Estimation du brut et du net des remplacements prévus, par mois de paie, sans jamais les compter dans la déclaration. SMIC légal daté appliqué si le barème est plus bas (`SMIC_LEGAL` dans `paie.js`, à mettre à jour à chaque revalorisation).
- S'ouvre sur le planning : remplacement en cours, prochain et suivant, remplacements à confirmer, contrats sans horaire et planning jour par jour.
- Aucun compte, aucun serveur : les données restent sur l'appareil (stockage du navigateur). Sauvegarde et restauration par fichier dans Réglages.
- Fonctionne hors connexion une fois ouverte (service worker), installable sur l'écran d'accueil.
- Sauvegardes protégées par mot de passe (PBKDF2 et AES-GCM), corbeille de 30 jours et brouillons gardés 7 jours.
- Code d'ouverture facultatif. Il cache l'écran, mais ne chiffre pas les données de l'appareil.
- Profil de paie créé à partir d'un bulletin, liste « À faire » et rappels pour le calendrier du téléphone.
- Onglet Paie : heures et brut à déclarer par contrat (mois travaillé), estimation du bulletin, paie attendue (mois payé), suivi de la déclaration et ARE indicative.
- Le profil de paie est créé à partir d'un bulletin ou importé depuis un fichier JSON. Il reste sur l'appareil. **Ne jamais mettre de profil, de bulletin ou de données personnelles dans ce dépôt public.**
- Export CSV lisible par Excel (mêmes colonnes que l'onglet Saisie du classeur `Suivi_remplacements.xlsm`).

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html`, `style.css` | page et mise en page |
| `core.js` | calculs (heures, nuits, fériés, jours, montants, alertes), sans dépendance |
| `paie.js` | paie estimée, contrats, déclaration mensuelle, import du profil |
| `coffre.js` | protection des sauvegardes et code d'ouverture |
| `guide.js` | explications affichées dans l'appli et liens officiels |
| `planning.js` | prochain remplacement, planning et contrôles, selon la date et l'heure |
| `app.js` | interface |
| `sw.js`, `manifest.webmanifest`, `icons/` | installation et hors ligne |
| `tests/core.test.js` | tests du moteur : `node tests/core.test.js` |
| `tests/paie.test.js` | tests de la paie, avec des chiffres fictifs : `node tests/paie.test.js` |
| `tests/sync.test.js` | tests de l'appli ouverte dans deux fenêtres : `node tests/sync.test.js` |
| `tests/coffre.test.js` | tests des sauvegardes protégées et du code : `node tests/coffre.test.js` |
| `tests/planning.test.js` | tests du planning, nuits et changements d'heure compris : `node tests/planning.test.js` |
| `tools/make-icons.mjs` | régénère les icônes : `node tools/make-icons.mjs` |

## Essayer en local

```
python -m http.server 8790
```
puis ouvrir http://localhost:8790.

## Publier une nouvelle version

Changer `CACHE` dans `sw.js`, `MOTEUR` dans `core.js` (et sa vérification au début de `app.js`), `VERSION` et les `?v=` dans `app.js`, ainsi que les `?v=` dans `index.html`, sinon les téléphones garderont l'ancienne version en cache.
