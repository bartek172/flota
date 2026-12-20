// Wspólna logika terminów: używa jej aplikacja i codzienny automat powiadomień.
export const WARN = 14; // ile dni wcześniej ostrzegać
export const OIL_KM_WARN = 1000; // ile km przed wymianą oleju ostrzegać
export const LBL = { insp: 'Przegląd', oc: 'OC', ac: 'AC', tacho: 'Tachograf', oil: 'Wymiana oleju' };

export const pd = s => { if (!s) return null; const [y, m, d] = String(s).split('-').map(Number); return y ? new Date(y, m - 1, d) : null; };
export const today = (now = new Date()) => new Date(now.getFullYear(), now.getMonth(), now.getDate());
export const addM = (d, m) => { const x = new Date(d); x.setMonth(x.getMonth() + m); return x; };
export const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
export const fmt = d => d ? String(d.getDate()).padStart(2, '0') + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + d.getFullYear() : '';
export const dni = n => n === 1 ? '1 dzień' : n + ' dni';
const km = n => Number(n).toLocaleString('pl-PL') + ' km';

// Zwraca listę terminów auta: {key, label, date, n (dni do terminu), kmLeft, st: 'bad'|'warn'|'ok', txt}
export function items(c, now = new Date()) {
  const t0 = today(now), out = [];
  const days = d => Math.round((d - t0) / 864e5);
  const dt = (key, d) => {
    if (!d) return;
    const n = days(d);
    out.push({ key, label: LBL[key], date: d, n, kmLeft: null,
      st: n < 0 ? 'bad' : n <= WARN ? 'warn' : 'ok',
      txt: n < 0 ? 'po terminie ' + dni(-n) : n === 0 ? 'dziś!' : n <= WARN ? 'za ' + dni(n) : fmt(d) });
  };
  dt('insp', pd(c.insp));
  dt('oc', pd(c.oc));
  dt('ac', pd(c.ac));
  dt('tacho', pd(c.tacho));
  if (c.oilDate || c.oilKm != null) {
    const d = c.oilDate ? addM(pd(c.oilDate), Number(c.oilEveryM) || 12) : null;
    const n = d ? days(d) : null;
    const due = c.oilKm != null ? Number(c.oilKm) + (Number(c.oilEveryKm) || 15000) : null;
    const kmLeft = due != null && c.km != null ? due - Number(c.km) : null;
    let st = 'ok';
    if ((n != null && n < 0) || (kmLeft != null && kmLeft <= 0)) st = 'bad';
    else if ((n != null && n <= WARN) || (kmLeft != null && kmLeft <= OIL_KM_WARN)) st = 'warn';
    const parts = [];
    if (kmLeft != null) parts.push(kmLeft <= 0 ? 'przekroczone o ' + km(-kmLeft) : 'za ' + km(kmLeft));
    if (d) parts.push(n < 0 ? 'po terminie ' + dni(-n) : n <= WARN ? 'za ' + dni(n) : 'do ' + fmt(d));
    // do sortowania: kilometry blisko końca traktujemy jak termin "dziś" lub "po terminie"
    let sortN = n ?? 9999;
    if (kmLeft != null && kmLeft <= OIL_KM_WARN) sortN = Math.min(sortN, kmLeft <= 0 ? -1 : 0);
    out.push({ key: 'oil', label: LBL.oil, date: d, n: sortN, dateN: n, kmLeft, st, txt: parts.join(' · ') });
  }
  return out;
}

// Co wysłać dziś jako powiadomienie (automat uruchamia się raz dziennie).
// Daty: 14, 7, 1 i 0 dni przed terminem, a po terminie co 7 dni.
// Olej po kilometrach: w poniedziałki, gdy zostało mniej niż 1000 km.
export function todaysAlerts(cars, now = new Date()) {
  const monday = today(now).getDay() === 1, out = [];
  for (const c of cars) {
    const name = (c.plate || 'Auto') + (c.model ? ' (' + c.model + ')' : '');
    for (const i of items(c, now)) {
      const n = i.key === 'oil' ? i.dateN : i.n;
      let body = null;
      if (n != null) {
        if (n === 14 || n === 7) body = i.label + ' kończy się za ' + n + ' dni';
        else if (n === 1) body = i.label + ' kończy się JUTRO';
        else if (n === 0) body = i.label + ' kończy się DZIŚ';
        else if (n < 0 && (-n) % 7 === 0) body = i.label + ': po terminie już ' + dni(-n) + '!';
      }
      if (!body && i.key === 'oil' && monday && i.kmLeft != null && i.kmLeft <= OIL_KM_WARN)
        body = i.kmLeft <= 0 ? 'Wymiana oleju: przekroczone o ' + km(-i.kmLeft) : 'Wymiana oleju za ' + km(i.kmLeft);
      if (body) out.push({ title: name, body, tag: (c.id || c.plate) + '-' + i.key });
    }
  }
  return out;
}
