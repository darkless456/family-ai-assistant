// Copy .env.<name> to .env.local, which Expo auto-loads (it never loads
// .env.dev/.env.test/.env.prod directly). Usage: node scripts/sync-env.js dev
const fs = require('fs');
const path = require('path');

const name = process.argv[2];
if (!name) {
  console.error('Usage: node scripts/sync-env.js <dev|test|prod>');
  process.exit(1);
}

const appRoot = path.resolve(__dirname, '..');
const src = path.join(appRoot, `.env.${name}`);
const dst = path.join(appRoot, '.env.local');

if (!fs.existsSync(src)) {
  console.error(`Missing ${src} - copy .env.example to .env.${name} and fill it in first.`);
  process.exit(1);
}

fs.copyFileSync(src, dst);
console.log(`Synced .env.${name} -> .env.local`);
