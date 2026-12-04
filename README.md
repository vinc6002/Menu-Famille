# Menus en famille

Application web pour planifier les repas de la famille : bibliothèque de plats, menus hebdomadaires générés automatiquement avec gestion des restes, liste de courses calculée et exports vers Samsung Notes.

HTML, CSS et JavaScript vanilla. Aucun framework, aucune dépendance, aucun serveur nécessaire au fonctionnement : les données restent dans le navigateur (IndexedDB).

## Lancer l'application

**Sur ordinateur** : double-clic sur `index.html`. Les scripts sont des scripts classiques (pas de modules ES), donc l'ouverture en `file://` fonctionne.

**Sur téléphone** : héberger le dossier tel quel sur un hébergement statique HTTPS (GitHub Pages, Netlify, ton propre serveur…), ouvrir l'adresse dans Chrome ou Samsung Internet, puis « Ajouter à l'écran d'accueil ». L'application s'installe et fonctionne hors ligne (service worker).

Les données sont liées à l'adresse de la page : la version ouverte en double-clic et la version hébergée ont chacune leurs propres données. Pour passer de l'une à l'autre : Réglages → Sauvegarde → Exporter, puis Importer.

## Tests

Ouvrir `tests/index.html` (double-clic) : 56 tests de la logique métier, dont le scénario de validation du cahier des charges (création des plats, génération, restes, déplacement, remplacement, liste de courses, exports, fermeture et réouverture).

## Organisation du code

```
index.html              structure de la page, ordre de chargement des scripts
manifest.webmanifest    installation sur l'écran d'accueil
sw.js                   cache hors ligne (HTTPS uniquement)
css/
  base.css              jetons de couleur (clair/sombre), typographie
  layout.css            barre du haut, navigation bas (mobile) / côté (écran large)
  components.css        boutons, champs, dialogues, messages, puces…
  pages.css             styles propres à chaque page
  print.css             mise en page des PDF (menu, liste)
js/
  utils/                dates (AAAA-MM-JJ ↔ JJ/MM/AAAA), identifiants, gabarits HTML échappés
  domain/               logique pure, sans DOM ni stockage, testée
    units.js            unités, conversions, arrondis, affichage
    catalog.js          rayons, catégories, rangement automatique des ingrédients
    dishes.js           plats : création, validation
    planning.js         semaines, créneaux, semaine type
    preparations.js     préparations, rôle cuisson/restes, portions, cohérence
    generator.js        générateur de menus
    shopping.js         liste de courses : calcul + couche utilisateur
  data/                 IndexedDB (repli localStorage), migrations, sauvegarde JSON
  store.js              état en mémoire, actions, écriture automatique
  export/               exports texte, Markdown, impression/PDF, partage
  ui/                   composants (dialogues, sélecteurs) et pages
  router.js, app.js     navigation et démarrage
tests/                  lanceur de tests et jeux d'essai
```

Chaque fichier enregistre son module dans l'unique objet global `App` (`App.units`, `App.store`…).

## Règles métier principales

- Une **préparation** = une cuisson d'un plat. Les repas du menu pointent vers elle : le plus ancien est la cuisson, les suivants sont des restes.
- Les **achats** se calculent par préparation : une préparation compte une fois, un repas de restes ne génère jamais d'achat.
- **Portions** : capacité = personnes × repas obtenus × coefficient. Chaque repas consomme les personnes de son créneau ; un dépassement est signalé, jamais acheté en douce.
- Les ingrédients sont regroupés par **identifiant du catalogue** (« Œufs » et « oeuf » sont le même), convertis dans la même dimension (g/kg, ml/cl/l, unités) et arrondis une seule fois après addition.
- Un plat déjà servi est **archivé** au lieu d'être supprimé ; une semaine passée fige une copie de ses recettes.

## Faire évoluer le format des données

Augmenter `CURRENT_VERSION` dans `js/data/migrations.js` et ajouter la fonction `MIGRATIONS[n]`. Elle s'exécute à l'ouverture (après une copie de sécurité) et à l'import d'une ancienne sauvegarde. Penser à changer `CACHE` dans `sw.js` à chaque mise à jour des fichiers.

## Prévu pour plus tard

- **Synchronisation** : identifiants UUID, `updatedAt`, suppressions logiques et `deviceId` sont déjà en place ; les repositories ont une interface asynchrone prête pour un adaptateur cloud.
- **Stock à la maison** : `App.shopping.deductStock()` existe et est testé ; il suffit de lui fournir le stock.
