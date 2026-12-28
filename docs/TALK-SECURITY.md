# Talk security

Talk is local-first. Messages stay on the device. A blind relay may carry a sealed envelope if the peer is offline. The relay sees the circle id, size and time. Not the content.

## Headers

The `/talk/` directory carries:

| Header | Value |
|---|---|
| X-Frame-Options | DENY |
| Referrer-Policy | no-referrer |
| X-Content-Type-Options | nosniff |
| Permissions-Policy | camera, microphone, geolocation, payment disabled |
| Content-Security-Policy | default-src 'self'; no objects, no frames, no forms |
| Cache-Control | no-store on HTML |

The CSP allows `wss:` for the optional relay and `blob:`/`data:` for local media. It blocks framing and external scripts.

## What is not protected by headers

- Local storage. The user can clear it. The archive is local.
- The fragment secret. It never leaves the browser. Do not put it in a query string.
- Service worker. The notification shows only “Talk”. Closing the tab stops the wake-up.

## Deploy

`deploy-ovh-talk.yml` uploads `deploy/ovh-talk/.htaccess` into `/home/filenyb/www/talk`.
