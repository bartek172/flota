// Uruchamiane raz dziennie przez GitHub Actions: sprawdza terminy i wysyła powiadomienia na telefony.
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import * as webpush from 'web-push';
import { todaysAlerts } from './terminy.js';
import { VAPID_PUBLIC_KEY } from './config.js';

const need = k => { if (!process.env[k]) { console.error('Brak sekretu ' + k + ' (patrz instrukcja, krok 3).'); process.exit(1); } return process.env[k]; };
const sa = JSON.parse(need('FIREBASE_SERVICE_ACCOUNT'));
initializeApp({ credential: cert(sa) });
const db = getFirestore();
webpush.setVapidDetails('mailto:' + sa.client_email, VAPID_PUBLIC_KEY, need('VAPID_PRIVATE_KEY'));

const cars = (await db.collection('cars').get()).docs.map(d => ({ ...d.data(), id: d.id }));
let alerts = todaysAlerts(cars);
if (process.env.TEST === 'true') alerts = [{ title: 'Flota MATBUDSTAL', body: 'Test: powiadomienia działają 👍', tag: 'test' }];
console.log('Aut: ' + cars.length + ', powiadomień do wysłania: ' + alerts.length);
if (!alerts.length) process.exit(0);

// Przy wielu terminach naraz – jedno zbiorcze powiadomienie zamiast kilkunastu.
const payloads = alerts.length <= 3 ? alerts : [{
  title: 'Flota: ' + alerts.length + ' terminy wymagają uwagi',
  body: alerts.slice(0, 4).map(a => a.title.split(' (')[0] + ' – ' + a.body).join('\n') + (alerts.length > 4 ? '\n…i więcej w aplikacji' : ''),
  tag: 'zbiorcze'
}];

const subs = (await db.collection('subs').get()).docs;
console.log('Telefonów z włączonymi powiadomieniami: ' + subs.length);
for (const s of subs) {
  const { endpoint, keys } = s.data();
  for (const p of payloads) {
    try { await webpush.sendNotification({ endpoint, keys }, JSON.stringify(p), { TTL: 86400 }); }
    catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) { console.log('Usuwam nieaktualny telefon'); await s.ref.delete(); break; }
      console.error('Błąd wysyłki:', e.statusCode, e.body);
    }
  }
}
console.log('Gotowe.');
