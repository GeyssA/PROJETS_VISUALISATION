# ProView — suivi des plans de charge du CEN Corse

ProView croise **le plan de charge annuel** (jours prévus par personne et par projet) avec **les extractions de temps Eurécia** (jours réalisés), pour voir où en est chaque projet, chaque personne, et l'ensemble de la structure.

## Utilisation

1. En début d'année, déposer le fichier Excel du plan de charge (feuille « plan charge » ; capacités lues dans la feuille de synthèse « Nb de jours max PdC »).
2. Chaque mois, déposer l'extraction Eurécia des temps (mensuelle ou générale). Les lignes déjà présentes dans un autre fichier sont ignorées ; un fichier du même nom remplace l'ancien.
3. Les libellés d'axe Eurécia sont rattachés aux projets par le code « CODE EURECIA N1 » ou le nom du projet. Les autres se rattachent une fois dans **Données** et ProView s'en souvient.
4. Pour montrer le suivi avant d'avoir les vraies extractions : **Données → Exemple d'extraction Eurécia (fictive)** fabrique, à partir du plan chargé, un fichier au format Eurécia (mêmes personnes et projets, jours tirés au hasard jusqu'à la fin du dernier mois écoulé). On peut le télécharger ou l'importer directement.

Écrans : vue d'ensemble, projets (liste + fiche), équipe (liste + fiche personne), données. `Ctrl K` ouvre la recherche. L'interrupteur en haut à droite passe du thème clair au thème sombre (choix mémorisé dans le navigateur).

## Règles de calcul

- **Prévu** : lignes « Incontournable » du plan (les lignes « En projet » peuvent être comptées via les réglages ; « Report… » et « ANNULE » sont exclues).
- **Attendu à date** : prévu × part des jours ouvrés écoulés (week-ends et jours fériés exclus) à la date de la dernière saisie Eurécia.
- **Statuts** : Dépassé (> 102 % du prévu), Terminé (97–102 %), En retard (< 80 % de l'attendu), En avance (> 112 %), Dans les temps, Non démarré.

## Données et confidentialité

- Les fichiers sont lus **dans le navigateur** (SheetJS) et gardés dans IndexedDB, sur l'ordinateur de la personne. Rien n'est envoyé en ligne.
- Les feuilles de coûts du plan de charge ne sont jamais lues.
- Aucun fichier Excel ne doit être versionné ici (dépôt public) : `*.xlsx` et `donnees-demo/` sont ignorés par git.

## Lancer en local

```bash
npx serve -l 3000   # ou : py -m http.server 3000
```

Pas d'étape de compilation : `index.html`, `css/app.css`, `js/*.js` (modules ES).
