# Delaford Torrents

**Torrents** (codename Delaford): a torrent client for your home server,
used from any browser at home.

- Add a **magnet link** or a **.torrent file**; the download carries on on
  the server when your computer is off.
- Follow progress and speeds (the list refreshes itself), pause, resume,
  remove (keeping or deleting the files).
- **Download finished files** to the device you're on, straight from the page
  (with resume support for big files).
- **Sign in with your home account** ([Accounts](https://github.com/Dalexen/gracechurch-accounts)
  or [WebMail](https://github.com/Dalexen/pemberley-webmail)), or Torrents'
  own admin password. Administrators in Accounts can close Torrents to
  people or guests.
- People manage their own downloads; administrators manage everything and the
  settings (speed limits, when to stop sharing, whether people see each
  other's downloads).
- Updates itself from GitHub releases (Updates page, for administrators).
- The engine is [Transmission](https://transmissionbt.com/)'s daemon, run
  and watched by the app; its control port never leaves the container.
- Plain Node.js with no npm packages; every part is commented.

Only download what you have the right to.

## Install on ZimaOS / CasaOS

App Store › Custom install › Import, paste [`zimaos/compose.yaml`](zimaos/compose.yaml),
Install. Then open `http://<server>:8098`.

Finished downloads go to `/DATA/Downloads` (the Downloads share). Other
computers connect on port **51414** (TCP and UDP); forward it to the server
on your router for faster downloads (optional; Settings shows if it's open).

## Settings (environment)

| Variable | Default | |
|---|---|---|
| `WEB_PORT` | `8098` | the pages |
| `DATA_DIR` | `/data` | settings, sign-ins, Transmission's files |
| `DOWNLOAD_DIR` | `/downloads` | finished downloads |
| `PEER_PORT` | `51414` | for other computers |
| `ACCOUNTS_URL` | found by itself | the Accounts app |
| `WEBMAIL_URL` | | sign in with WebMail accounts (without Accounts) |
| `ALLOW_PUBLIC` | `false` | `true` lets addresses outside your home network in |

## License

MIT. Transmission is © the Transmission project (GPL v2/v3); it is installed
from Alpine Linux's packages when the app starts, not shipped here.
