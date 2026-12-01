# Mes remplacements (appli web)

Appli pour téléphone (iPhone et Android) et ordinateur : noter ses heures et jours de remplacement, y compris le week-end et les jours fériés, avec les totaux par mois et par année.

- Aucun compte, aucun serveur : les données restent sur l'appareil (stockage du navigateur). Sauvegarde et restauration par fichier dans Réglages.
- Fonctionne hors connexion une fois ouverte (service worker), installable sur l'écran d'accueil.
- Onglet Paie : heures et brut à déclarer par contrat (mois travaillé), estimation du bulletin, paie attendue (mois payé), suivi de la déclaration et ARE indicative.
- Le barème de l'employeur vient d'un profil JSON importé sur l'appareil. **Ne jamais mettre de profil, de bulletin ou de données personnelles dans ce dépôt public.**
- Export CSV lisible par Excel (mêmes colonnes que l'onglet Saisie du classeur `Suivi_remplacements.xlsm`).

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html`, `style.css` | page et mise en page |
| `core.js` | calculs (heures, nuits, fériés, jours, montants, alertes), sans dépendance |
| `paie.js` | paie estimée, contrats, déclaration mensuelle, import du profil |
| `app.js` | interface |
| `sw.js`, `manifest.webmanifest`, `icons/` | installation et hors ligne |
| `tests/core.test.js` | tests du moteur : `node tests/core.test.js` |
| `tests/paie.test.js` | tests de la paie, avec des chiffres fictifs : `node tests/paie.test.js` |
| `tests/sync.test.js` | tests de l'appli ouverte dans deux fenêtres : `node tests/sync.test.js` |
| `tools/make-icons.mjs` | régénère les icônes : `node tools/make-icons.mjs` |

## Essayer en local

```
python -m http.server 8790
```
puis ouvrir http://localhost:8790.

## Publier une nouvelle version

Changer `CACHE` dans `sw.js`, `VERSION` et les `?v=` dans `app.js`, ainsi que les `?v=` dans `index.html`, sinon les téléphones garderont l'ancienne version en cache.
