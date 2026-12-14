# Transparency — what servers see / Transparence — ce que voient les serveurs

Public pages: <https://filenymous.eu/app/en/transparency/> · <https://filenymous.eu/app/transparence/>

**Source of truth:** `ui/seo/content.mjs` (`TRANSPARENCY`). This file is generated from it by
`node ui/scripts/gen-transparency-doc.mjs`; update both in the same PR whenever what a server
can see changes (spec FR-07.3, Definition of Done).

## Transparency: what our servers see

Filenymous uses three servers: static hosting (OVH) that serves the app, a relay (wss://www.opendpe.net/filenymous-signal/, OVHcloud VPS) with a Redis database, and a fallback TURN server. Here is, service by service, what each one actually sees.

### Direct transfer, streaming, CLI and extension (full link or QR)

- **What the server sees**:
  - The relay: both peers’ IP addresses, the share code (123-456-ABC), WebRTC parameters (ICE candidates, SDP) and timing.
  - The TURN server, only when a direct connection fails: IPs and already-encrypted bytes (hence the approximate size).
  - Known limit: file names, sizes and the message are protected only by WebRTC’s DTLS encryption, whose fingerprints go through the relay. A malicious relay stepping in could see them, never the content.
- **What it does not see**:
  - The key (after the # of the link), file contents, the password.
- **What is kept**:
  - Nothing on disk. The signaling room stays in memory while the sender is online (10 minutes of inactivity at most).

### Direct transfer with the short code only (no link)

- **What the server sees**:
  - As above, plus: the share secret travels encrypted with a key derived from the code, which the relay knows (it is the room name).
  - A malicious relay could therefore step in and read the share. For a sensitive file, send the full link or the QR code, and compare the share fingerprint.
- **What it does not see**:
  - The optional password: it is never sent; without it the content stays unreadable even to a malicious relay.
- **What is kept**:
  - Nothing on disk.

### Dropzone and Client-provider space

- **What the server sees**:
  - The relay: IPs, the dropzone id, contributors’ random ids and the deadline.
- **What it does not see**:
  - The keys (in the fragment), dropped files’ contents and names, the password.
- **What is kept**:
  - In memory only, until the deadline (30 days at most). Files go straight to the host’s browser.

### Sharewall

- **What the server sees**:
  - The relay: IPs, the wall id, the number of participants (8 at most). /wall connections are not logged by nginx.
- **What it does not see**:
  - Messages, files, notes, reactions, polls, shared screens: everything flows encrypted browser to browser through the host.
  - The “people + agents” features (agent ownership, cards to validate, human-only mode, activity, local routing, agent catalog; in preview, off by default) use the same encrypted channel: no Filenymous server sees or stores them. An AI agent, however, sends what it reads to its model provider.
- **What is kept**:
  - Nothing: content lives in the host browser’s memory and disappears when it closes.

### One-time secret

- **What the server sees**:
  - The relay: the IP that creates and reads it (standard nginx access log and in-memory rate limiting), the ciphertext size, the chosen duration.
- **What it does not see**:
  - The key (#s:<id>/<key>), the plaintext secret, the password.
- **What is kept**:
  - In Redis: the ciphertext and sha256(token), until the first read or expiry (60 s to 7 days). Redis currently runs without persistence: a restart also wipes pending secrets.

### Whistleblowing channel

- **What the server sees**:
  - The relay: the organisation’s public key and encrypted reports. These requests are not logged by nginx; rate limiting uses an HMAC of the IP with a regularly renewed key.
- **What it does not see**:
  - Report contents, attachments (EXIF/GPS/PDF metadata stripped in the browser), the whistleblower’s identity, the organisation’s private key.
- **What is kept**:
  - In Redis, encrypted: 90 days per report, 365 days per organisation mailbox.

### Vault (Coffre-fort)

- **What the server sees**:
  - The relay: the inbox id (signaling room) while the vault is unlocked, IPs during a peer-to-peer share.
- **What it does not see**:
  - Vault items, the recovery phrase, the password, the keys.
- **What is kept**:
  - Nothing server-side. The vault is encrypted in the browser (SQLite/OPFS).

### Document (editor and PDF tools)

- **What the server sees**:
  - Nothing: editing, signing and conversion happen in the browser.
- **What it does not see**:
  - The document, its name, its content.
- **What is kept**:
  - The draft is kept in the browser (IndexedDB) so you can resume later; PDFs only if you turn it on. “Close and forget” erases it.

### Messenger (profile and friends)

- **What the server sees**:
  - Nothing for now: invitations go through links you copy yourself.
- **What it does not see**:
  - Your profile, your photo, your friends list.
- **What is kept**:
  - In the browser only.

### Legacy magic link (Holochain app)

- **What the server sees**:
  - OVH hosting (/rcpt/): a random id and the time of opening or download, to show “opened” / “downloaded” to the sender, plus the IP like any web request.
- **What it does not see**:
  - The file, the key, the password, contacts.
- **What is kept**:
  - The id and timestamp on OVH hosting.

### Website and analytics

- **What the server sees**:
  - OVH hosting: the IP and the requested page (a website’s usual access logs).
  - Self-hosted Umami: the page path, no cookie, no local storage; nothing at all with Do Not Track or Global Privacy Control on.
- **What it does not see**:
  - The fragment (#…) and the query string: never sent. Umami is off on secret, report and Sharewall pages.
- **What is kept**:
  - Aggregated statistics in Umami; access logs as kept by the host.

> What we cannot do, by design: read your files, secrets, reports or vault, hand them to anyone, or analyse them.
>
> Report a vulnerability: see the disclosure policy (SECURITY.md on GitHub) and https://filenymous.eu/.well-known/security.txt. No external audit has been carried out yet; its scope is published in docs/AUDIT_SCOPE.md.

## Transparence : ce que voient nos serveurs

Filenymous utilise trois serveurs : l’hébergement statique (OVH) qui sert l’application, un relais (wss://www.opendpe.net/filenymous-signal/, VPS OVHcloud) avec une base Redis, et un serveur TURN de secours. Voici, service par service, ce que chacun voit réellement.

### Transfert direct, streaming, CLI et extension (lien complet ou QR)

- **Ce que le serveur voit**:
  - Le relais : les adresses IP des deux pairs, le code de partage (123-456-ABC), les paramètres WebRTC (candidats ICE, SDP) et l’heure.
  - Le serveur TURN, seulement si la connexion directe échoue : les IP et des octets déjà chiffrés (donc la taille approximative).
  - Limite connue : les noms et tailles des fichiers et le message ne sont protégés que par le chiffrement DTLS de WebRTC, dont les empreintes passent par le relais. Un relais malveillant qui s’interposerait pourrait les voir, jamais le contenu.
- **Ce qu’il ne voit pas**:
  - La clé (après le # du lien), le contenu des fichiers, le mot de passe.
- **Ce qui est conservé**:
  - Rien sur disque. La salle de signalisation reste en mémoire tant que l’expéditeur est en ligne (10 minutes sans activité au plus).

### Transfert direct avec le code court seul (sans lien)

- **Ce que le serveur voit**:
  - Comme ci-dessus, plus : le secret du partage voyage chiffré avec une clé dérivée du code, que le relais connaît (c’est le nom de la salle).
  - Un relais malveillant pourrait donc s’interposer et lire le partage. Pour un fichier sensible, envoyez le lien complet ou le QR code, et comparez l’empreinte du partage.
- **Ce qu’il ne voit pas**:
  - Le mot de passe éventuel : il n’est jamais transmis ; sans lui, le contenu reste illisible même pour un relais malveillant.
- **Ce qui est conservé**:
  - Rien sur disque.

### Dropzone et Espace client-prestataire

- **Ce que le serveur voit**:
  - Le relais : les IP, l’identifiant de la dropzone, les identifiants aléatoires des contributeurs et l’échéance.
- **Ce qu’il ne voit pas**:
  - Les clés (dans le fragment), le contenu et le nom des fichiers déposés, le mot de passe.
- **Ce qui est conservé**:
  - En mémoire uniquement, jusqu’à l’échéance (30 jours au plus). Les fichiers vont directement dans le navigateur de l’hôte.

### Sharewall

- **Ce que le serveur voit**:
  - Le relais : les IP, l’identifiant du mur, le nombre de participants (8 au plus). Les connexions /wall ne sont pas journalisées par nginx.
- **Ce qu’il ne voit pas**:
  - Les messages, fichiers, notes, réactions, sondages, écrans partagés : tout passe chiffré de navigateur à navigateur via l’hôte.
  - Les fonctions « personnes + agents » (propriété des agents, cartes à valider, mode humains seulement, activité, routage local, catalogue d’agents ; en aperçu, désactivées par défaut) passent par le même canal chiffré : aucun serveur Filenymous ne les voit ni ne les stocke. Un agent IA envoie en revanche ce qu’il lit au fournisseur de son modèle.
- **Ce qui est conservé**:
  - Rien : le contenu vit dans la mémoire du navigateur de l’hôte et disparaît à la fermeture.

### Secret à usage unique

- **Ce que le serveur voit**:
  - Le relais : l’IP de création et de lecture (journal d’accès nginx standard et limitation de débit en mémoire), la taille du texte chiffré, la durée choisie.
- **Ce qu’il ne voit pas**:
  - La clé (#s:<id>/<clé>), le secret en clair, le mot de passe.
- **Ce qui est conservé**:
  - Dans Redis : le texte chiffré et sha256(jeton), jusqu’à la première lecture ou l’expiration (60 s à 7 jours). Redis tourne actuellement sans persistance : un redémarrage efface aussi les secrets en attente.

### Canal de signalement

- **Ce que le serveur voit**:
  - Le relais : la clé publique de l’organisation et des signalements chiffrés. Ces requêtes ne sont pas journalisées par nginx ; la limitation de débit utilise un HMAC de l’IP avec une clé renouvelée régulièrement.
- **Ce qu’il ne voit pas**:
  - Le contenu des signalements, les pièces jointes (métadonnées EXIF/GPS/PDF retirées dans le navigateur), l’identité du lanceur d’alerte, la clé privée de l’organisation.
- **Ce qui est conservé**:
  - Dans Redis, chiffré : 90 jours par signalement, 365 jours par boîte d’organisation.

### Coffre-fort

- **Ce que le serveur voit**:
  - Le relais : l’identifiant de la boîte de réception (salle de signalisation) quand le coffre est déverrouillé, les IP lors d’un partage pair-à-pair.
- **Ce qu’il ne voit pas**:
  - Les éléments du coffre, la phrase de récupération, le mot de passe, les clés.
- **Ce qui est conservé**:
  - Rien côté serveur. Le coffre est chiffré dans le navigateur (SQLite/OPFS).

### Document (éditeur et outils PDF)

- **Ce que le serveur voit**:
  - Rien : l’édition, la signature et la conversion se font dans le navigateur.
- **Ce qu’il ne voit pas**:
  - Le document, son nom, son contenu.
- **Ce qui est conservé**:
  - Le brouillon est gardé dans le navigateur (IndexedDB) pour être repris plus tard ; les PDF seulement si vous l’activez. « Fermer et oublier » l’efface.

### Messagerie (profil et amis)

- **Ce que le serveur voit**:
  - Rien pour l’instant : les invitations passent par des liens que vous copiez vous-même.
- **Ce qu’il ne voit pas**:
  - Votre profil, votre photo, votre liste d’amis.
- **Ce qui est conservé**:
  - Dans le navigateur uniquement.

### Ancien lien magique (application Holochain)

- **Ce que le serveur voit**:
  - L’hébergement OVH (/rcpt/) : un identifiant aléatoire et l’heure d’ouverture ou de téléchargement, pour afficher « ouvert » / « téléchargé » à l’expéditeur, plus l’IP comme pour toute requête web.
- **Ce qu’il ne voit pas**:
  - Le fichier, la clé, le mot de passe, les contacts.
- **Ce qui est conservé**:
  - L’identifiant et l’horodatage sur l’hébergement OVH.

### Site web et mesure d’audience

- **Ce que le serveur voit**:
  - L’hébergement OVH : l’IP et la page demandée (journaux d’accès habituels d’un site).
  - Umami auto-hébergé : le chemin de la page, sans cookie ni stockage local ; rien si Do Not Track ou Global Privacy Control est actif.
- **Ce qu’il ne voit pas**:
  - Le fragment (#…) et la query string : jamais envoyés. Umami est coupé sur les pages de secret, de signalement et de Sharewall.
- **Ce qui est conservé**:
  - Statistiques agrégées dans Umami ; journaux d’accès selon l’hébergeur.

> Ce que nous ne pouvons pas faire, par construction : lire vos fichiers, vos secrets, vos signalements ou votre coffre, les remettre à quiconque, ou les analyser.
>
> Signaler une vulnérabilité : voir la politique de divulgation (SECURITY.md sur GitHub) et https://filenymous.eu/.well-known/security.txt. Aucun audit externe n’a encore été réalisé ; son périmètre est publié dans docs/AUDIT_SCOPE.md.
