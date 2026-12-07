# Security policy / Politique de sécurité

> Français plus bas.

## Reporting a vulnerability

Please report vulnerabilities **privately**, never in a public issue:

- **GitHub private vulnerability report**: <https://github.com/Geoking2104/Filenymous/security/advisories/new>
  (Security tab › *Report a vulnerability*).
- Machine-readable contact: <https://filenymous.eu/.well-known/security.txt> (RFC 9116).
- **PGP**: no PGP key has been published yet. *Placeholder — to be filled in
  when a key exists.* Until then, use the GitHub private form (it is not public).

Please include: the affected service (direct transfer, one-time secret,
whistleblowing channel, Sharewall, Dropzone, Coffre-fort, CLI, extension,
relay), the version or commit, steps to reproduce, and the impact you expect.
**Never** include a real share link or key from someone else.

### What to expect

| Step | Target |
| --- | --- |
| Acknowledgement | within 5 working days |
| First assessment (severity, scope) | within 10 working days |
| Fix for critical / high issues | as fast as possible, usually within 30 days |
| Public advisory | after the fix is deployed, crediting you if you wish |

Filenymous is a small open-source (MIT) project with no bug bounty. We do
not take legal action against good-faith research that follows this policy.

### Scope

In scope: `https://filenymous.eu/app/` and its static pages, the relay
`wss://www.opendpe.net/filenymous-signal/` (signaling, `/ice`,
`/api/v1/secrets`, `/api/v1/reports`), the `filenymous` npm CLI, the browser
extension in `extension/`, and the code in this repository.

Out of scope: denial of service / volumetric tests, social engineering, the
OVH and OVHcloud infrastructure itself, third-party STUN servers, findings
that need a compromised device, and reports from automated scanners without a
working proof of concept. Please do not access or modify other people's data:
use your own shares.

Known, documented limits (not vulnerabilities): peers see each other's IP in
WebRTC; a share opened with the short code alone can be read by a malicious
relay (use the full link or QR code and compare the fingerprint); served
JavaScript is not signed. See the security model and transparency pages.

## Signaler une vulnérabilité

Signalez les vulnérabilités **en privé**, jamais dans une issue publique :

- **Formulaire privé GitHub** : <https://github.com/Geoking2104/Filenymous/security/advisories/new>
  (onglet Security › *Report a vulnerability*).
- Contact lisible par machine : <https://filenymous.eu/.well-known/security.txt> (RFC 9116).
- **PGP** : aucune clé PGP n’est encore publiée. *Emplacement réservé, à
  compléter lorsqu’une clé existera.* En attendant, utilisez le formulaire
  privé GitHub (il n’est pas public).

Indiquez le service concerné, la version ou le commit, les étapes pour
reproduire et l’impact attendu. N’incluez **jamais** le lien ou la clé d’un
partage appartenant à quelqu’un d’autre.

Délais visés : accusé de réception sous 5 jours ouvrés, première analyse
sous 10 jours ouvrés, correctif des failles critiques ou élevées au plus vite
(en général sous 30 jours), avis public après déploiement du correctif, avec
mention de votre nom si vous le souhaitez. Pas de prime aux bogues ; aucune
poursuite contre une recherche de bonne foi qui respecte cette politique.

## Acknowledgments

Thank you to everyone who reports issues responsibly. / Merci à toutes les
personnes qui signalent des failles de manière responsable.

## More

- Security model: <https://filenymous.eu/app/en/security/> · [FR](https://filenymous.eu/app/securite/) · [docs/SECURITY_MODEL.md](docs/SECURITY_MODEL.md)
- Transparency (what servers see, per service): <https://filenymous.eu/app/en/transparency/> · [docs/TRANSPARENCY.md](docs/TRANSPARENCY.md)
- Audit scope: [docs/AUDIT_SCOPE.md](docs/AUDIT_SCOPE.md)
