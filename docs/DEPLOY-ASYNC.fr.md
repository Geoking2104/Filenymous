# Plan de déploiement — relais asynchrone (FR-01, Phase 2)

> Rien de ce qui suit n'a été appliqué. Chaque étape demande le feu vert de Geoffroy.
> Tant que `ASYNC_RELAY_ENABLED` n'est pas à `1` sur le relais **et** que l'UI n'est pas
> construite avec le flag, le comportement est identique à aujourd'hui.

## 0. Pré-requis à vérifier (lecture seule)

Sur le VPS qui sert `www.opendpe.net/filenymous-signal/` :

```bash
df -h /var/lib            # espace libre : prévoir ≥ ASYNC_MAX_TOTAL_BYTES + 20 % de marge
node --version            # ≥ 18
systemctl status filenymous-signal --no-pager
redis-cli INFO persistence | grep -E 'aof_enabled|rdb_bgsave_in_progress'
redis-cli CONFIG GET maxmemory
```

Note : l'inspection SSH en lecture seule du 07/12 n'a pas abouti (port 22 injoignable
depuis la box) ; les valeurs d'espace disque restent donc **à confirmer**.

Dimensionnement Redis : une fiche `async:meta:*` pèse ~1–15 Ko (jetons, reçus scellés).
Avec 256 Mo et quelques centaines de partages, l'impact est négligeable.

## 1. Modifications exactes sur le VPS

1. **Code du relais** (dans `/opt/filenymous-signal/app`) : copier `server.js`, `vault.js`,
   `reports.js`, **`async.js` (nouveau, obligatoire : `server.js` l'importe)**,
   `package.json`, `package-lock.json`, puis `npm ci --omit=dev`. Pas de nouvelle dépendance.
2. **Répertoire de stockage** via systemd (compatible `ProtectSystem=strict`) :
   dans `/etc/systemd/system/filenymous-signal.service`, décommenter
   ```
   StateDirectory=filenymous-async
   StateDirectoryMode=0700
   ```
   → systemd crée `/var/lib/filenymous-async` (propriétaire `filenymous-signal`, 0700).
3. **Quota disque** : le relais applique `ASYNC_MAX_TOTAL_BYTES`. En option, une
   limite système supplémentaire : partition/LV dédié ou image loop montée sur
   `/var/lib/filenymous-async` (ex. 12 Go), pour qu'un bug ne remplisse jamais `/`.
4. **Variables d'environnement** dans `/etc/filenymous-signal.env` (0640 root:filenymous-signal) :
   ```
   ASYNC_RELAY_ENABLED=1
   ASYNC_STORAGE_DIR=/var/lib/filenymous-async
   ASYNC_MAX_SHARE_BYTES=2147483648      # 2 Go par partage (décision produit)
   ASYNC_MAX_TOTAL_BYTES=10737418240     # 10 Go au total (à ajuster selon df -h)
   ASYNC_MAX_TTL_S=604800                # 7 jours
   # facultatif (valeurs par défaut) :
   # ASYNC_CREATE_PER_HOUR=20  ASYNC_MAX_DOWNLOADS=100  ASYNC_UPLOAD_WINDOW_S=3600
   ```
   `REDIS_URL` existe déjà (Vault / signalements) ; le relais async ouvre son propre client.
5. **nginx** : insérer `p2p-signal/nginx-async-location.conf` dans le bloc serveur de
   `www.opendpe.net`, **avant** `location /filenymous-signal/` (`access_log off`,
   `client_max_body_size 1m`, pas de mise en tampon disque). Puis `nginx -t && systemctl reload nginx`.
6. **Redis** : aucun changement obligatoire. Sans persistance, un redémarrage de Redis
   fait perdre les fiches : au démarrage suivant (ou au prochain balayage, 60 s), le relais
   supprime les fichiers orphelins → les partages en cours disparaissent (sûr : rien ne
   reste sur disque). Option : activer AOF (`appendonly yes`) pour conserver les partages
   à travers un redémarrage de Redis — décision à prendre.
7. **Workflow UI** : `deploy-ovh-ui.yml` a une nouvelle case `async_relay` (défaut : non)
   qui construit l'UI avec `VITE_FLAG_ASYNC_RELAY_ENABLED=on`.

## 2. Déploiement progressif

1. Fusionner la PR (flag OFF partout) → redéployer l'UI normalement (aucun changement visible).
2. Déployer le code du relais (étape 1.1) **sans** `ASYNC_RELAY_ENABLED` → redémarrer,
   vérifier `curl https://www.opendpe.net/filenymous-signal/health` (`"async": false`) et un
   transfert direct dans deux onglets.
3. Appliquer 1.2, 1.4, 1.5 → `systemctl daemon-reload && systemctl restart filenymous-signal`.
   Vérifier :
   ```bash
   curl -s https://www.opendpe.net/filenymous-signal/health          # "async": true
   ls -ld /var/lib/filenymous-async                                   # drwx------ filenymous-signal
   curl -s -X POST -H 'content-type: application/json' -H 'Origin: https://filenymous.eu' \
     -d '{"v":1,"chunkCount":1,"ttl":3600,"maxDownloads":1}' \
     https://www.opendpe.net/filenymous-signal/api/async/shares      # 201 {id, ownerToken…}
   # puis révoquer ce partage de test :
   curl -s -X DELETE -H 'authorization: Bearer <ownerToken>' \
     https://www.opendpe.net/filenymous-signal/api/async/shares/<id>
   tail /var/log/nginx/access.log | grep api/async                    # doit être vide
   ```
   Test CLI de bout en bout (depuis n'importe quelle machine) :
   `npx filenymous@<version PR> upload --async test.bin --ttl 1h` puis `receive` du lien.
4. Lancer le workflow UI avec `async_relay = true` → test réel FR/EN, clair/sombre :
   envoi hors ligne, fermeture de l'onglet, téléchargement depuis un autre appareil,
   reçu, révocation via le lien de gestion.
5. Surveiller 48 h : `du -sh /var/lib/filenymous-async`, `journalctl -u filenymous-signal | grep async`
   (aucune IP n'y figure), nombre de fiches `redis-cli --scan --pattern 'async:meta:*' | wc -l`.
6. Avant 100 % / communication publique : audit du périmètre 10 (`docs/AUDIT_SCOPE.md`).

## 3. Retour arrière

- **UI seule** : relancer le workflow UI avec `async_relay = false` (ou le SHA précédent).
  L'option disparaît ; les liens `#async:` déjà envoyés ne s'ouvrent plus dans l'app.
- **Relais** : retirer `ASYNC_RELAY_ENABLED` (ou `=0`) de `/etc/filenymous-signal.env`
  puis `systemctl restart filenymous-signal` → `/api/async/*` répond 404, le P2P continue.
- **Purge des données** (si l'on abandonne) : `rm -rf /var/lib/filenymous-async/*` et
  `redis-cli --scan --pattern 'async:*' | xargs -r redis-cli DEL` ; recommenter
  `StateDirectory`, retirer le bloc nginx, `nginx -t && systemctl reload nginx`.
- **Code** : redéployer l'ancien `server.js` (sans `async.js`) si besoin ; aucune
  migration de données n'est nécessaire.
