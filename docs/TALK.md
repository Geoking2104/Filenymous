# Filenymous Talk

Messagerie par cercles, sans compte, sans numéro, sans serveur de contenu.

Le cercle est l’unité. On y entre avec un secret dans le fragment du lien. Les messages restent sur l’appareil. Un relais aveugle peut livrer une enveloppe scellée si le pair est hors ligne. Le badge de transport dit ce qui se passe vraiment : direct, relais chiffré, ou cet appareil.

## Scénarios

### Cercle familial

Un parent crée le cercle. Les enfants entrent avec le carton du frigo, pas avec un numéro. Rétention courte ou permanente, au choix du cercle.

- Invitation par QR ou lien fragment.
- Messages, mur, sondage, liste, fichiers.
- Silence par membre ou par cercle.
- Rétention : 24 h, 7 j, 30 j, 1 an, ou tant que le cercle existe.

### Association ou petit groupe

Annonces, sondages, liste de courses ou d’ordre du jour, fichiers courts. L’organisateur invite, modère, change la rétention.

- Rôles : organisateur, membre.
- Couper le micro d’un membre.
- Bloquer localement.
- Annonce épinglée.

### Événement

QR à l’entrée. Cercle éphémère. Sondages et mur pendant l’événement. Fermeture ou export après.

- Date de fermeture.
- Rétention courte.
- Archive locale avant expiration, si activée.

### Projet

Décisions, fichiers, liste de tâches. Durée de vie limitée.

- Liste partagée (cocher, rayer, effacer).
- Transfert de messages.
- Recherche dans le cercle.

## Ce qui n’est pas là

- Pas de compte central.
- Pas de numéro de téléphone.
- Pas de serveur qui lit les messages.
- Pas de traduction automatique (service externe).
- Pas de push Apple ou Google : l’alerte dit seulement « Talk » tant que l’onglet est ouvert en arrière-plan. Fermer l’onglet coupe le réveil.

## Transport

| Badge | Signification |
|---|---|
| En direct | Canal temps réel entre onglets (BroadcastChannel). |
| Relais chiffré | Enveloppe scellée livrée par le relais WebSocket. Le relais voit l’identifiant du cercle, la taille, l’heure. Pas le contenu. |
| Cet appareil | Rien n’a quitté ce navigateur. |

Le relais est optionnel par cercle. On peut l’interdire pour une conversation sensible.

## Rétention

Choisie à la création, modifiable ensuite par l’organisateur. S’applique aux messages et fichiers envoyés après le changement. Les messages déjà envoyés gardent leur date.

Exceptions : messages système, notes du mur, sondages, listes, préférences de notification, état de lecture.

## Archive locale

Option dans le profil. Avant expiration, le message ou le fichier est copié dans une archive sur l’appareil. On peut la télécharger, la vider, ou restaurer un élément (sans date d’expiration).

## Stockage local

Tout est dans `localStorage` sous `filenymous-talk-v1`. Le profil affiche la taille, le détail par type, et permet de vider les médias (images, audio, vidéo, fichiers) sans toucher au texte.

## Mini-apps

- **Mur** : notes, réactions.
- **Sondage** : choix unique, multiple, oui/non, échelle. Résultat en direct ou après clôture.
- **Liste** : éléments cochables.
- **Fichiers** : dépôt, expiration, taille limitée par le navigateur.

## Notifications

Réglages dans le profil. Tous les messages, mentions seulement, ou silence par cercle. L’alerte ne contient ni texte, ni nom, ni cercle.

## Langues

FR, EN, DE, IT, ES, KR, ZH, AR, RU, HE. RTL pour l’arabe et l’hébreu.

## Stack

Propriétaire. Pas de SDK Tencent, pas de cloud. WebCrypto AES-GCM pour les enveloppes. localStorage + BroadcastChannel pour la présence et la synchronisation multi-onglets. WebSocket pour le relais aveugle (dev / preview). Soft-fail en production sans relais.
