import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import { initializeFirestore, persistentLocalCache, getFirestore, collection, doc, onSnapshot, setDoc, deleteDoc } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
import { firebaseConfig, VAPID_PUBLIC_KEY } from './config.js';
import { items, LBL, pd, today, addM, iso } from './terminy.js';

const $ = i => document.getElementById(i);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => v === '' || v == null ? null : Number(v);
const msg = t => { $('msg').textContent = t; };

if (firebaseConfig.apiKey === 'WKLEJ_TUTAJ') {
  document.body.insertAdjacentHTML('beforeend', '<p class="login">Uzupełnij plik config.js (krok 1 instrukcji).</p>');
  throw new Error('Brak konfiguracji Firebase');
}

const fb = initializeApp(firebaseConfig);
const auth = getAuth(fb);
let db;
try { db = initializeFirestore(fb, { localCache: persistentLocalCache() }); } catch { db = getFirestore(fb); }

let cars = [], unsub = null, editId = null, doneCtx = null;

// ---------- logowanie ----------
onAuthStateChanged(auth, user => {
  $('login').hidden = !!user; $('app').hidden = !user; $('logout').hidden = !user;
  if (unsub) { unsub(); unsub = null; }
  if (!user) { cars = []; return; }
  unsub = onSnapshot(collection(db, 'cars'), s => {
    cars = s.docs.map(d => ({ ...d.data(), id: d.id }));
    render();
  }, e => { msg('Brak dostępu do danych. Czy Twój e-mail jest na liście w regułach Firebase?'); console.error(e); });
  setupNotes();
});
$('login').onsubmit = async e => {
  e.preventDefault(); $('l_err').textContent = '';
  try { await signInWithEmailAndPassword(auth, $('l_email').value.trim(), $('l_pass').value); }
  catch (err) { $('l_err').textContent = /network/.test(err.code) ? 'Brak internetu.' : 'Zły e-mail lub hasło.'; }
};
$('logout').onclick = () => signOut(auth);

// ---------- widok ----------
function render() {
  const all = cars.flatMap(c => items(c).map(i => ({ ...i, c })));
  const bad = all.filter(i => i.st === 'bad'), warn = all.filter(i => i.st === 'warn');
  const pl = (n, a, b, c) => n === 1 ? a : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) ? b : c;
  $('headline').textContent = !cars.length ? 'Dodaj pierwsze auto'
    : bad.length ? bad.length + ' ' + pl(bad.length, 'termin', 'terminy', 'terminów') + ' po czasie' + (warn.length ? ', ' + warn.length + ' wkrótce' : '')
    : warn.length ? warn.length + ' ' + pl(warn.length, 'termin', 'terminy', 'terminów') + ' w ciągu 14 dni'
    : 'Wszystkie auta w porządku';
  $('sub').textContent = cars.length ? 'Aut w firmie: ' + cars.length + '. Ostrzeżenie pojawia się 14 dni przed terminem.' : 'Wpisz auto, a aplikacja sama policzy, kiedy co się kończy.';
  $('upcoming').innerHTML = [...bad, ...warn].sort((a, b) => a.n - b.n).map(i =>
    `<div class="${i.st}"><span class="plate">${esc(i.c.plate)}</span><div><strong>${esc(i.label)}</strong> <span>${esc(i.c.model || '')}</span></div><em>${esc(i.txt)}</em></div>`).join('');
  const q = $('q').value.trim().toLowerCase();
  const list = cars.filter(c => !q || [c.plate, c.model, c.driver].join(' ').toLowerCase().includes(q))
    .map(c => ({ c, it: items(c) }))
    .sort((a, b) => Math.min(9999, ...a.it.map(i => i.n)) - Math.min(9999, ...b.it.map(i => i.n)));
  $('cars').innerHTML = list.length ? list.map(({ c, it }) => `<article class="car">
    <div><h3><span class="plate">${esc(c.plate)}</span>${esc(c.model || '')}</h3>
    <div class="who">${c.driver ? 'Kierowca: ' + esc(c.driver) + ' · ' : ''}${c.km != null ? esc(Number(c.km).toLocaleString('pl-PL')) + ' km' : 'przebieg nieznany'}</div></div>
    <div class="items">${it.map(i => `<button class="it ${i.st}" data-done="${esc(c.id)}" data-k="${i.key}"><b>${esc(i.label)}</b><i>${esc(i.txt)}</i></button>`).join('') || '<span class="who">Brak wpisanych terminów</span>'}</div>
    ${c.notes ? `<div class="who">${esc(c.notes)}</div>` : ''}
    <div><button data-edit="${esc(c.id)}">Edytuj / przebieg</button></div>
  </article>`).join('') : `<div class="empty">${cars.length ? 'Nic nie pasuje do wyszukiwania.' : 'Brak aut. Kliknij <b>+ Dodaj auto</b>.'}</div>`;
}
$('q').oninput = render;

// ---------- dodawanie / edycja ----------
const F = ['plate', 'model', 'driver', 'km', 'insp', 'oc', 'ac', 'tacho', 'oilDate', 'oilKm', 'oilEveryKm', 'oilEveryM', 'notes'];
const NUMS = ['km', 'oilKm', 'oilEveryKm', 'oilEveryM'];
function openEdit(id) {
  editId = id; const c = cars.find(x => x.id === id) || {};
  $('ftitle').textContent = id ? 'Edytuj ' + (c.plate || '') : 'Nowe auto';
  F.forEach(k => { $('f_' + k).value = c[k] ?? ''; });
  $('fdel').hidden = !id; $('fdel').textContent = 'Usuń auto'; $('fdel').dataset.armed = '';
  $('dlg').showModal();
}
async function save(id, obj) {
  try { await setDoc(doc(db, 'cars', id), obj); msg('Zapisano.'); }
  catch (e) { msg('Nie udało się zapisać.'); console.error(e); }
}
$('add').onclick = () => openEdit(null);
$('fcancel').onclick = () => $('dlg').close();
$('f').onsubmit = e => {
  e.preventDefault();
  const o = {};
  F.forEach(k => { const v = $('f_' + k).value.trim(); o[k] = NUMS.includes(k) ? num(v) : v; });
  o.plate = o.plate.toUpperCase(); o.updated = Date.now(); o.updatedBy = auth.currentUser?.email || '';
  const id = editId || ('c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
  $('dlg').close(); save(id, o);
};
$('fdel').onclick = async () => {
  const b = $('fdel');
  if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Na pewno usunąć?'; return; }
  const id = editId; $('dlg').close();
  try { await deleteDoc(doc(db, 'cars', id)); msg('Usunięto auto.'); } catch { msg('Nie udało się usunąć.'); }
};

// ---------- „zrobione” ----------
document.addEventListener('click', e => {
  const ed = e.target.closest('[data-edit]'); if (ed) { openEdit(ed.dataset.edit); return; }
  const dn = e.target.closest('[data-done]'); if (!dn) return;
  const c = cars.find(x => x.id === dn.dataset.done), k = dn.dataset.k; if (!c) return;
  doneCtx = { c, k };
  $('dtitle').textContent = LBL[k] + ' – ' + c.plate;
  if (k === 'oil') {
    $('dhint').textContent = 'Olej wymieniony? Wpisz datę i przebieg wymiany.';
    $('dl1').textContent = 'Data wymiany'; $('d_date').value = iso(today());
    $('dl2').hidden = false; $('d_km').value = c.km ?? '';
  } else {
    $('dhint').textContent = 'Zrobione / opłacone? Wpisz nową datę ważności (domyślnie +1 rok).';
    $('dl1').textContent = 'Ważne do';
    const base = pd(c[k]) || today();
    $('d_date').value = iso(addM(base < today() ? today() : base, 12)); $('dl2').hidden = true;
  }
  $('dd').showModal();
});
$('dcancel').onclick = () => $('dd').close();
$('fd').onsubmit = e => {
  e.preventDefault();
  const { c, k } = doneCtx, o = { ...c }; delete o.id;
  if (k === 'oil') {
    o.oilDate = $('d_date').value; const km = num($('d_km').value); o.oilKm = km;
    if (km != null && (o.km == null || km > o.km)) o.km = km;
  } else o[k] = $('d_date').value;
  o.updated = Date.now(); o.updatedBy = auth.currentUser?.email || '';
  $('dd').close(); save(c.id, o);
};

// ---------- instalacja i powiadomienia ----------
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let swReg = null;
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').then(r => { swReg = r; setupNotes(); }).catch(console.error);

async function setupNotes() {
  const pushOk = 'PushManager' in window && 'Notification' in window && swReg;
  if (ios && !standalone) {
    $('installNote').hidden = false;
    $('installHow').textContent = 'W Safari stuknij przycisk Udostępnij (kwadrat ze strzałką), potem „Do ekranu początkowego”. Potem otwórz aplikację z ikonki i zaloguj się.';
    $('pushNote').hidden = true; return;
  }
  $('installNote').hidden = true;
  if (!pushOk) { $('pushNote').hidden = true; return; }
  const sub = await swReg.pushManager.getSubscription();
  $('pushNote').hidden = !!(sub && Notification.permission === 'granted');
  if (sub && Notification.permission === 'granted' && auth.currentUser) saveSub(sub); // odśwież zapis
}
$('pushOn').onclick = async () => {
  try {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') { msg('Powiadomienia zablokowane. Włącz je w ustawieniach telefonu dla tej aplikacji.'); return; }
    const reg = swReg || await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(VAPID_PUBLIC_KEY) });
    await saveSub(sub);
    $('pushNote').hidden = true; msg('Powiadomienia włączone.');
  } catch (e) { msg('Nie udało się włączyć powiadomień.'); console.error(e); }
};
async function saveSub(sub) {
  const j = sub.toJSON();
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(j.endpoint));
  const id = [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 40);
  await setDoc(doc(db, 'subs', id), { endpoint: j.endpoint, keys: j.keys, email: auth.currentUser?.email || '', ua: navigator.userAgent.slice(0, 200), saved: Date.now() });
}
function b64(s) {
  const p = '='.repeat((4 - s.length % 4) % 4), r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(r, c => c.charCodeAt(0));
}
