'use strict';
// ============================================================================
// config.js — every setting Torrents (codename Delaford) reads from its
// environment. All are optional; the defaults suit the ZimaOS install.
// ============================================================================
function env(name, fallback = '') {
  const v = process.env[name];
  return v === undefined || v.trim() === '' ? fallback : v.trim();
}

module.exports = {
  APP_NAME: env('APP_NAME', 'Torrents'),                   // name in the header
  WEB_PORT: Number(env('WEB_PORT', '8098')),               // the pages
  DATA_DIR: env('DATA_DIR', '/data'),                      // settings, sign-ins, and Transmission's own files
  DOWNLOAD_DIR: env('DOWNLOAD_DIR', '/downloads'),         // where finished downloads go
  PEER_PORT: Number(env('PEER_PORT', '51414')),            // the port other computers connect to (TCP and UDP)
  RPC_PORT: Number(env('RPC_PORT', '9092')),               // Transmission's control port, inside the container only
  ALLOW_PUBLIC: env('ALLOW_PUBLIC', 'false') === 'true',   // false: only home-network and VPN addresses may connect
  WEBMAIL_URL: env('WEBMAIL_URL', ''),                     // sign in with WebMail accounts (if no Accounts)
  ACCOUNTS_URL: env('ACCOUNTS_URL', ''),                   // sign in with home accounts (checked before WEBMAIL_URL)
};
