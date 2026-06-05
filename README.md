# Suivi de projet — CEN Corse

Outil de visualisation des temps Eurécia (réalisé) et des prévisions par projet et par année.

## Utilisation locale

```bash
npm install
npm run dev
```

Ouvrir http://localhost:3000

## Configuration Supabase (optionnel)

1. Copier `config.example.js` en `config.js`
2. Renseigner l’URL et la clé anon du projet Supabase
3. Exécuter `supabase/schema.sql` dans l’éditeur SQL Supabase

Sans `config.js`, l’outil fonctionne en **local** (données dans le navigateur).

## Publier pour les collègues (GitHub Pages)

1. Pousser le dépôt sur GitHub (`git_push.bat` ou commandes ci-dessous)
2. Sur GitHub : **Settings → Pages → Build and deployment**
   - Source : **Deploy from a branch**
   - Branch : **main** / dossier **/ (root)**
3. Pour la synchro Supabase en ligne : ajouter `config.js` sur la machine de déploiement avant le push (fichier ignoré par git — chaque poste le crée localement, ou déploiement manuel du fichier sur Pages si besoin)

URL type : `https://geyssa.github.io/PROJETS_VISUALISATION/`

## Données

- Les fichiers Excel **ne sont pas versionnés** (données métier)
- Chaque utilisateur importe son export Eurécia depuis l’accueil
