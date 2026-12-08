# crottes.fr : mettre le site en ligne

Ce dossier contient tout le site **et** l'appli (c'est le même fichier : sur mobile, le site s'installe comme une appli).
Un seul service gratuit fait tout tourner : **Cloudflare Workers**. Il sert le site, appelle l'IA et compte les installations.

| Dossier / fichier | Rôle |
|---|---|
| `public/` | Le site et l'appli (pages, photos, icônes, mode hors ligne) |
| `src/index.js` | Le petit serveur : IA (`/api/identify`), compteur (`/api/event`), tableau de bord (`/stats`) |
| `wrangler.toml` | Les réglages Cloudflare (nom de domaine, base du compteur) |

## Avant de commencer (une seule fois)

1. **Créer un compte Cloudflare** gratuit sur cloudflare.com.
2. **Confier le domaine à Cloudflare** : dans le tableau de bord Cloudflare, « Ajouter un domaine », tapez `crottes.fr`, choisissez l'offre gratuite. Cloudflare vous donne deux « serveurs de noms ». Allez chez le bureau d'enregistrement où vous avez acheté le domaine (OVH, Gandi, IONOS…) et remplacez les serveurs de noms par ceux de Cloudflare. Ça prend de quelques minutes à 24 h.
3. **Installer Node.js** (version LTS) depuis nodejs.org.

## Mettre en ligne

Dans un terminal, depuis ce dossier :

```bash
npm install
npx wrangler login                      # ouvre le navigateur pour vous connecter à Cloudflare
npx wrangler d1 create crottes-stats    # crée la base du compteur
```

La dernière commande affiche un `database_id`. Collez-le dans `wrangler.toml` à la place de `A_REMPLACER`.

Choisissez ensuite le mot de passe de vos statistiques :

```bash
npx wrangler secret put STATS_KEY       # tapez un mot de passe de votre choix
```

Puis publiez :

```bash
npx wrangler deploy
```

C'est en ligne sur `https://crottes.fr` (et `www.crottes.fr`). Pour une mise à jour, refaites seulement `npx wrangler deploy`.

## Activer l'IA (payant à l'usage)

Sans clé, le site marche avec la clé de détermination et les fiches. Pour que le Crottoscope analyse les photos :

1. Créez une clé API sur console.anthropic.com et **fixez une limite de dépense mensuelle**.
2. `npx wrangler secret put ANTHROPIC_API_KEY` puis `npx wrangler deploy`.

Coût : environ un à deux centimes par photo analysée (modèle Claude Opus 5.5). Le tableau de bord compte les photos analysées.
Tant que la clé n'est pas réglée, mettez `apiUrl: ""` dans `public/config.js` pour que l'appli garde les photos en attente au lieu d'afficher une erreur.

## Voir combien de personnes ont installé l'appli

Ouvrez `https://crottes.fr/stats?k=VOTRE_MOT_DE_PASSE` (le `STATS_KEY` choisi plus haut). Vous y voyez :

- **Installations** : signalées par Android et les ordinateurs au moment où l'on installe.
- **Appareils ayant ouvert l'appli installée** : le meilleur chiffre pour « combien de téléphones ont l'appli », car l'iPhone ne signale pas l'installation elle-même, seulement la première ouverture.
- **Ouvertures de l'appli par jour**, **visites du site par jour**, **photos analysées par l'IA**.

Le compteur est anonyme : ni cookie, ni adresse IP, ni identifiant enregistrés, seulement « tel jour, tel événement, +1 ». Pas besoin de bandeau cookies pour lui.
Ce sont des chiffres indicatifs : quelqu'un qui vide son navigateur et revient est compté deux fois.

Plus tard, sur Google Play, la console Google Play donnera aussi le nombre exact de téléchargements.

## Installer l'appli sur un téléphone

- **Android (Chrome)** : ouvrez crottes.fr, touchez « Installer l'appli » en haut, ou le menu ⋮ puis « Installer l'application ».
- **iPhone (Safari)** : ouvrez crottes.fr, touchez le bouton Partager (carré avec une flèche) puis « Sur l'écran d'accueil ». Le bouton « Installer l'appli » du site rappelle la marche à suivre.

## Plus tard

- **Google Play** : emballer le site avec PWABuilder (pwabuilder.com). Compte développeur Google Play : 25 $ une fois.
- **Forum de la Crottosphère** : sur le site public il affiche « bientôt ». Il faudra des comptes et de la modération (base D1 de Cloudflare, gratuite au début).

## Licences des photos

Photos iNaturalist : CC0, CC BY, CC BY-SA et CC BY-NC, crédit affiché sur chaque photo. Les fiches marmotte, lynx, écureuil, ragondin et chien sont en CC BY-NC (pas d'usage commercial) : à remplacer si le site affiche de la pub ou devient payant.
