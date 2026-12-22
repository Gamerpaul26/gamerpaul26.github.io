// Anmelden auf der Webseite mit demselben Konto wie im Spiel (Firebase, Projekt MeineKIGame).
// Gespeichert wird nur ein Anmelde-Schlüssel, nie das Passwort.
(() => {
  const KEY = 'AIzaSyDgfca0-OBpDbSx_VESPtg8uCgG9egbLPM';   // öffentliche Kennung, kein Geheimnis
  const AUTH = 'https://identitytoolkit.googleapis.com/v1/accounts:';
  const STS = 'https://securetoken.googleapis.com/v1/token?key=' + KEY;
  const DB = 'https://firestore.googleapis.com/v1/projects/meinekigame/databases/(default)/documents';
  const WURZEL = 'projects/meinekigame/databases/(default)/documents/';
  const SPEICHER = 'mki_konto';
  const NAME_MUSTER = /^[A-Za-z0-9][A-Za-z0-9_.-]{2,15}$/;
  const REPO = {handy: 'Gamerpaul26/meine-ki', pc: 'Gamerpaul26/meine-ki-pc'};
  const ORT = {garage: 'Garage', lager: 'Lager', rz: 'Rechenzentrum am Meer'};
  const RTDB = 'https://meinekigame-default-rtdb.europe-west1.firebasedatabase.app';

  let sitzung = null;      // {uid, email, refresh, token, bis, merken, name}
  let neueste = null;      // {handy, pc}
  let ansicht = 'anmelden';
  const $ = id => document.getElementById(id);
  const fehler = m => Object.assign(new Error(m), {eigen: true});
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

  // ---------------------------------------------------------------- Speicher
  function lesen() {
    for (const [s, merken] of [[window.localStorage, true], [window.sessionStorage, false]]) {
      try {
        const d = JSON.parse(s.getItem(SPEICHER) || 'null');
        if (d && d.uid && d.refresh) return {uid: d.uid, email: d.email || '', refresh: d.refresh, name: d.name || '', merken};
      } catch (e) { /* Speicher gesperrt */ }
    }
    return null;
  }

  function sichern() {
    try { localStorage.removeItem(SPEICHER); } catch (e) {}
    try { sessionStorage.removeItem(SPEICHER); } catch (e) {}
    if (!sitzung) return;
    try {
      (sitzung.merken ? localStorage : sessionStorage).setItem(SPEICHER,
        JSON.stringify({uid: sitzung.uid, email: sitzung.email, refresh: sitzung.refresh, name: sitzung.name || ''}));
    } catch (e) {}
  }

  // ---------------------------------------------------------------- Anfragen
  async function konto(was, daten) {
    const r = await fetch(AUTH + was + '?key=' + KEY, {method: 'POST',
      headers: {'Content-Type': 'application/json', 'X-Firebase-Locale': 'de'}, body: JSON.stringify(daten)});
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((j.error && j.error.message) || 'FEHLER');
    return j;
  }

  function anmeldung_merken(j, email, merken) {
    sitzung = {uid: j.localId, email: j.email || email, refresh: j.refreshToken, token: j.idToken,
      bis: Date.now() + Number(j.expiresIn || 3600) * 1000, merken, name: ''};
    sichern();
  }

  async function token() {
    if (!sitzung) throw new Error('ABGEMELDET');
    if (sitzung.token && sitzung.bis > Date.now() + 60000) return sitzung.token;
    const r = await fetch(STS, {method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'},
      body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(sitzung.refresh)});
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const m = (j.error && j.error.message) || 'FEHLER';
      if (/TOKEN_EXPIRED|USER_DISABLED|USER_NOT_FOUND|INVALID_REFRESH_TOKEN|MISSING_REFRESH_TOKEN/.test(m)) {
        sitzung = null;
        sichern();
        knopf_setzen();
      }
      throw new Error(m);
    }
    sitzung.token = j.id_token;
    sitzung.bis = Date.now() + Number(j.expires_in || 3600) * 1000;
    if (j.refresh_token && j.refresh_token !== sitzung.refresh) {
      sitzung.refresh = j.refresh_token;
      sichern();
    }
    return sitzung.token;
  }

  async function db(weg, art = 'GET', koerper) {
    const t = await token();
    const r = await fetch(DB + weg, {method: art, headers: {'Authorization': 'Bearer ' + t, 'Content-Type': 'application/json'},
      body: koerper ? JSON.stringify(koerper) : undefined});
    const j = await r.json().catch(() => ({}));
    return {status: r.status, json: j};
  }

  const feld = (doc, n) => {
    const f = ((doc || {}).fields || {})[n] || {};
    if (f.stringValue !== undefined) return f.stringValue;
    if (f.integerValue !== undefined) return Number(f.integerValue);
    return undefined;
  };

  // ---------------------------------------------------------------- Mehrspieler
  const wert = v => {
    if (typeof v === 'string') return {stringValue: v};
    if (typeof v === 'number') return {integerValue: String(Math.trunc(v))};
    if (typeof v === 'boolean') return {booleanValue: v};
    if (Array.isArray(v)) return {arrayValue: {values: v.map(wert)}};
    if (v && typeof v === 'object') return {mapValue: {fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, wert(x)]))}};
    return {nullValue: null};
  };
  const lesen_wert = f => {
    if (!f) return undefined;
    if ('stringValue' in f) return f.stringValue;
    if ('integerValue' in f) return Number(f.integerValue);
    if ('booleanValue' in f) return f.booleanValue;
    if ('arrayValue' in f) return (f.arrayValue.values || []).map(lesen_wert);
    if ('mapValue' in f) return Object.fromEntries(Object.entries(f.mapValue.fields || {}).map(([k, x]) => [k, lesen_wert(x)]));
    return null;
  };
  const dok = d => {
    const o = Object.fromEntries(Object.entries(d.fields || {}).map(([k, x]) => [k, lesen_wert(x)]));
    o._id = String(d.name || '').split('/').pop();
    o._zeit = d.updateTime || '';
    return o;
  };

  async function abfrage(sammlung, f, op, w) {
    const a = await db(':runQuery', 'POST', {structuredQuery: {from: [{collectionId: sammlung}],
      where: {fieldFilter: {field: {fieldPath: f}, op, value: wert(w)}}}});
    if (a.status !== 200 || !Array.isArray(a.json)) throw new Error('FEHLER');
    return a.json.filter(z => z.document).map(z => dok(z.document));
  }

  function neu(pfad, daten, maske) {
    const w = {update: {name: WURZEL + pfad, fields: Object.fromEntries(Object.entries(daten).map(([k, v]) => [k, wert(v)]))}};
    if (maske) w.updateMask = {fieldPaths: maske};
    return w;
  }

  async function schreiben(writes) {
    const a = await db(':commit', 'POST', {writes});
    if (a.status !== 200) throw new Error((a.json.error && a.json.error.message) || 'FEHLER');
  }

  async function rtdb(weg, art, wert_) {
    try {
      await fetch(RTDB + weg + '.json?auth=' + encodeURIComponent(await token()) + '&print=silent',
        {method: art, body: wert_ === undefined ? undefined : JSON.stringify(wert_)});
    } catch (e) {}
  }

  async function annehmen(e) {
    const jetzt = Date.now();
    await schreiben([
      neu('freunde/' + sitzung.uid + '/liste/' + e.von, {name: e.von_name, seit: jetzt}),
      neu('freunde/' + e.von + '/liste/' + sitzung.uid, {name: sitzung.name, seit: jetzt}),
      {delete: WURZEL + 'einladungen/' + e._id}]);
  }

  async function party_austreten(p) {
    // Wie im Spiel: der Letzte löscht, als Anführer übernimmt, wer am längsten dabei ist
    const ich = sitzung.uid;
    const liste = (p.liste || []).filter(u => u !== ich);
    if (!liste.length) {
      await schreiben([{delete: WURZEL + 'partys/' + p._id}, {delete: WURZEL + 'partynamen/' + String(p.name).toLowerCase()},
        {delete: WURZEL + 'partystaende/' + p._id}]);
      if (p.anfuehrer === ich) await rtdb('/live/' + p.schluessel, 'DELETE');
      return;
    }
    const namen = Object.assign({}, p.namen); delete namen[ich];
    const seit = Object.assign({}, p.seit); delete seit[ich];
    const d = {liste, namen, seit};
    if (p.anfuehrer === ich) {
      d.anfuehrer = liste.reduce((a, b) => (Number(seit[b] || 0) < Number(seit[a] || 0) ? b : a), liste[0]);
      await rtdb('/live/' + p.schluessel + '/l', 'PUT', d.anfuehrer);
    }
    await schreiben([neu('partys/' + p._id, d, Object.keys(d))]);
    await rtdb('/live/' + p.schluessel + '/m/' + ich, 'DELETE');
  }

  async function neueste_holen() {
    if (neueste) return neueste;
    const n = {};
    for (const art of ['handy', 'pc']) {
      try {
        const r = await fetch('https://api.github.com/repos/' + REPO[art] + '/releases/latest');
        if (r.ok) n[art] = String((await r.json()).tag_name || '').replace(/^v/, '');
      } catch (e) {}
    }
    neueste = n;
    return n;
  }

  function vergleich(a, b) {
    const x = String(a).split('.'), y = String(b).split('.');
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      const p = parseInt(x[i] || '0', 10) || 0, q = parseInt(y[i] || '0', 10) || 0;
      if (p !== q) return p < q ? -1 : 1;
    }
    return 0;
  }

  function text(e) {
    const m = String((e && e.message) || e || '');
    const liste = [
      [/EMAIL_EXISTS/, 'Mit dieser E-Mail-Adresse gibt es schon ein Konto. Melde dich damit an.'],
      [/INVALID_LOGIN_CREDENTIALS|INVALID_PASSWORD|EMAIL_NOT_FOUND/, 'E-Mail oder Passwort stimmt nicht.'],
      [/INVALID_EMAIL|MISSING_EMAIL/, 'Diese E-Mail-Adresse stimmt nicht.'],
      [/WEAK_PASSWORD/, 'Das Passwort braucht mindestens 6 Zeichen.'],
      [/PASSWORD_DOES_NOT_MEET/, 'Dieses Passwort ist zu einfach. Nimm ein längeres.'],
      [/TOO_MANY_ATTEMPTS/, 'Zu viele Versuche. Warte ein paar Minuten.'],
      [/USER_DISABLED/, 'Dieses Konto ist gesperrt.'],
      [/CREDENTIAL_TOO_OLD|REQUIRES_RECENT_LOGIN/, 'Melde dich dafür bitte kurz ab und wieder an.'],
      [/TOKEN_EXPIRED|USER_NOT_FOUND|INVALID_REFRESH_TOKEN|ABGEMELDET/, 'Bitte melde dich neu an.'],
      [/Failed to fetch|NetworkError|Load failed/, 'Keine Verbindung. Schau, ob das Internet an ist.'],
    ];
    for (const [r, s] of liste) if (r.test(m)) return s;
    return 'Das hat nicht geklappt. Probier es gleich noch einmal.';
  }

  const mail_ok = m => /^[^@\s]+@[^@\s]+\.[^@\s.]+$/.test(m) && !m.split('@')[1].startsWith('.');

  // ---------------------------------------------------------------- Konto-Aktionen
  async function anmelden(email, passwort, merken) {
    if (!email || !passwort) throw fehler('Gib E-Mail und Passwort ein.');
    const j = await konto('signInWithPassword', {email, password: passwort, returnSecureToken: true});
    anmeldung_merken(j, email, merken);
    const p = await db('/spieler/' + sitzung.uid);
    if (p.status === 200) {
      sitzung.name = feld(p.json, 'name') || '';
      sichern();
      return 'konto';
    }
    if (p.status === 404) return 'name';         // Registrierung wurde damals unterbrochen
    return 'konto';
  }

  async function registrieren(name, email, passwort, merken) {
    if (!name || !email || !passwort) throw fehler('Füll bitte alle drei Felder aus.');
    const f = name_fehler(name);
    if (f) throw fehler(f);
    if (!mail_ok(email)) throw fehler('Diese E-Mail-Adresse stimmt nicht.');
    if (passwort.length < 6) throw fehler('Das Passwort braucht mindestens 6 Zeichen.');
    const j = await konto('signUp', {email, password: passwort, returnSecureToken: true});
    anmeldung_merken(j, email, merken);
    return await name_setzen(name);
  }

  function name_fehler(n) {
    if (n.length < 3) return 'Der Benutzername braucht mindestens 3 Zeichen.';
    if (n.length > 16) return 'Der Benutzername darf höchstens 16 Zeichen haben.';
    if (!NAME_MUSTER.test(n)) return 'Im Benutzernamen gehen nur Buchstaben ohne Umlaute, Zahlen, Punkt, - und _.';
    return '';
  }

  async function name_setzen(name) {
    // Genau wie im Spiel: Name reservieren und Spieler anlegen, beides nur, wenn es das noch nicht gibt
    const f = name_fehler(name);
    if (f) throw fehler(f);
    const a = await db(':commit', 'POST', {writes: [
      {update: {name: WURZEL + 'benutzernamen/' + name.toLowerCase(), fields: {uid: {stringValue: sitzung.uid}}}, currentDocument: {exists: false}},
      {update: {name: WURZEL + 'spieler/' + sitzung.uid, fields: {name: {stringValue: name},
        erstellt: {integerValue: String(Math.floor(Date.now() / 1000))}}}, currentDocument: {exists: false}},
    ]});
    if (a.status === 200) {
      sitzung.name = name;
      sichern();
      return 'konto';
    }
    const p = await db('/spieler/' + sitzung.uid);
    if (p.status === 200) {
      sitzung.name = feld(p.json, 'name') || name;
      sichern();
      return 'konto';
    }
    if (p.status === 404) throw fehler('Den Namen „' + name + '“ gibt es schon. Such dir einen anderen aus.');
    throw new Error('FEHLER');
  }

  async function passwort_vergessen(email) {
    if (!mail_ok(email)) throw fehler('Gib die E-Mail-Adresse von deinem Konto ein.');
    try {
      await konto('sendOobCode', {requestType: 'PASSWORD_RESET', email});
    } catch (e) {
      if (!/EMAIL_NOT_FOUND/.test(e.message)) throw e;
    }
  }

  async function passwort_aendern(neu) {
    if (neu.length < 6) throw fehler('Das Passwort braucht mindestens 6 Zeichen.');
    const j = await konto('update', {idToken: await token(), password: neu, returnSecureToken: true});
    if (j.refreshToken) sitzung.refresh = j.refreshToken;
    if (j.idToken) {
      sitzung.token = j.idToken;
      sitzung.bis = Date.now() + Number(j.expiresIn || 3600) * 1000;
    }
    sichern();
  }

  async function konto_loeschen() {
    // Zuerst aus allen Partys austreten und Freundschaften beenden
    const ich = sitzung.uid;
    for (const p of await abfrage('partys', 'liste', 'ARRAY_CONTAINS', ich)) await party_austreten(p);
    const fl = await db('/freunde/' + ich + '/liste?pageSize=300');
    const weg = [];
    for (const d of (fl.json.documents || [])) {
      const u = String(d.name).split('/').pop();
      weg.push({delete: WURZEL + 'freunde/' + ich + '/liste/' + u}, {delete: WURZEL + 'freunde/' + u + '/liste/' + ich});
    }
    for (const e of await abfrage('einladungen', 'an', 'EQUAL', ich)) weg.push({delete: WURZEL + 'einladungen/' + e._id});
    for (const e of await abfrage('einladungen', 'von', 'EQUAL', ich)) weg.push({delete: WURZEL + 'einladungen/' + e._id});
    for (const n of ['privat', 'profil', 'online', 'limits']) weg.push({delete: WURZEL + n + '/' + ich});
    for (let i = 0; i < weg.length; i += 400) await schreiben(weg.slice(i, i + 400));
    const p = await db('/spieler/' + sitzung.uid);
    const name = p.status === 200 ? (feld(p.json, 'name') || '') : '';
    const writes = [{delete: WURZEL + 'spielstaende/' + sitzung.uid}];
    if (p.status === 200) writes.push({delete: WURZEL + 'spieler/' + sitzung.uid});
    if (name) writes.push({delete: WURZEL + 'benutzernamen/' + name.toLowerCase()});
    const a = await db(':commit', 'POST', {writes});
    if (a.status !== 200) throw new Error((a.json.error && a.json.error.message) || 'FEHLER');
    await konto('delete', {idToken: await token()});
    sitzung = null;
    sichern();
  }

  function abmelden() {
    sitzung = null;
    sichern();
    knopf_setzen();
  }

  // ---------------------------------------------------------------- Anzeige
  function geld(x) {
    const a = Math.abs(Number(x) || 0), neg = Number(x) < 0 ? '-' : '';
    const k = (v) => v.toLocaleString('de-AT', {minimumFractionDigits: 2, maximumFractionDigits: 2});
    if (a >= 1e12) return neg + k(a / 1e12) + ' Bio. €';
    if (a >= 1e9) return neg + k(a / 1e9) + ' Mrd. €';
    if (a >= 1e6) return neg + k(a / 1e6) + ' Mio. €';
    return neg + Math.floor(a + 0.0001).toLocaleString('de-AT') + ' €';
  }

  function dauer(s) {
    s = Math.max(0, Math.floor(Number(s) || 0));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return h > 0 ? h + ' Std. ' + m + ' Min.' : m + ' Min.';
  }

  function knopf_setzen() {
    const k = $('konto-knopf');
    if (!k) return;
    k.textContent = sitzung ? (sitzung.name || 'Mein Konto') : 'Anmelden';
  }

  function dialog() {
    let d = $('konto-dialog');
    if (d) return d;
    d = document.createElement('dialog');
    d.id = 'konto-dialog';
    d.setAttribute('aria-labelledby', 'konto-titel');
    d.innerHTML = '<div class="kd-kopf"><h2 id="konto-titel">Anmelden</h2><button type="button" class="kd-zu" aria-label="Schließen">×</button></div><div id="konto-inhalt"></div>';
    document.body.appendChild(d);
    d.querySelector('.kd-zu').addEventListener('click', () => d.close());
    d.addEventListener('click', e => { if (e.target === d) d.close(); });
    return d;
  }

  function zeigen(neu, meldung = '', gut = false) {
    ansicht = neu;
    const d = dialog();
    const titel = {anmelden: 'Anmelden', registrieren: 'Konto erstellen', vergessen: 'Passwort vergessen', name: 'Benutzername wählen',
      konto: 'Mein Konto', passwort: 'Passwort ändern', loeschen: 'Konto löschen'}[neu] || 'Mein Konto';
    $('konto-titel').textContent = titel;
    const inhalt = $('konto-inhalt');
    const hinweis = meldung ? '<p class="kd-meldung' + (gut ? ' gut' : '') + '" role="status">' + esc(meldung) + '</p>' : '';
    const merken = '<label class="kd-haken"><input type="checkbox" id="kd-merken"> Angemeldet bleiben</label>';
    if (neu === 'anmelden') {
      inhalt.innerHTML = '<div class="kd-reiter"><button type="button" class="an" disabled>Anmelden</button><button type="button" data-zu="registrieren">Konto erstellen</button></div>' + hinweis +
        '<form id="kd-form"><label>E-Mail<input id="kd-email" type="email" autocomplete="email" required></label>' +
        '<label>Passwort<input id="kd-pw" type="password" autocomplete="current-password" required></label>' + merken +
        '<button class="kd-los" type="submit">Anmelden</button></form><button type="button" class="kd-link" data-zu="vergessen">Passwort vergessen?</button>' +
        '<p class="kd-klein">Du meldest dich mit demselben Konto an wie im Spiel.</p>';
    } else if (neu === 'registrieren') {
      inhalt.innerHTML = '<div class="kd-reiter"><button type="button" data-zu="anmelden">Anmelden</button><button type="button" class="an" disabled>Konto erstellen</button></div>' + hinweis +
        '<form id="kd-form"><label>Benutzername<input id="kd-name" autocomplete="username" maxlength="16" required></label>' +
        '<label>E-Mail<input id="kd-email" type="email" autocomplete="email" required></label>' +
        '<label>Passwort<input id="kd-pw" type="password" autocomplete="new-password" minlength="6" required></label>' + merken +
        '<button class="kd-los" type="submit">Konto erstellen</button></form>' +
        '<p class="kd-klein">Mit diesem Konto meldest du dich danach auch im Spiel an. Was dabei gespeichert wird, steht beim <a href="#datenschutz">Datenschutz</a>.</p>';
    } else if (neu === 'vergessen') {
      inhalt.innerHTML = hinweis + '<form id="kd-form"><label>E-Mail von deinem Konto<input id="kd-email" type="email" autocomplete="email" required></label>' +
        '<button class="kd-los" type="submit">Link zum Zurücksetzen schicken</button></form><button type="button" class="kd-link" data-zu="anmelden">Zurück zum Anmelden</button>';
    } else if (neu === 'name') {
      inhalt.innerHTML = hinweis + '<p>Dein Konto hat noch keinen Benutzernamen. Such dir einen aus.</p><form id="kd-form"><label>Benutzername<input id="kd-name" autocomplete="username" maxlength="16" required></label>' +
        '<button class="kd-los" type="submit">Speichern</button></form>';
    } else if (neu === 'passwort') {
      inhalt.innerHTML = hinweis + '<form id="kd-form"><label>Neues Passwort<input id="kd-pw" type="password" autocomplete="new-password" minlength="6" required></label>' +
        '<button class="kd-los" type="submit">Passwort ändern</button></form><button type="button" class="kd-link" data-zu="konto">Zurück</button>';
    } else if (neu === 'loeschen') {
      inhalt.innerHTML = hinweis + '<p>Damit löschst du dein Konto und deinen Spielstand für immer, auch im Spiel auf allen Geräten. Das lässt sich nicht rückgängig machen.</p>' +
        '<form id="kd-form"><label>Zum Bestätigen deinen Benutzernamen eingeben<input id="kd-name" autocomplete="off" required></label>' +
        '<button class="kd-los gefahr" type="submit">Konto für immer löschen</button></form><button type="button" class="kd-link" data-zu="konto">Abbrechen</button>';
    } else {
      inhalt.innerHTML = hinweis + '<p class="kd-klein" id="kd-laedt">Dein Spielstand wird geladen …</p><div id="kd-stand"></div>' +
        '<div class="kd-knoepfe"><button type="button" data-zu="passwort">Passwort ändern</button><button type="button" id="kd-ab">Abmelden</button></div>' +
        '<button type="button" class="kd-link gefahr" data-zu="loeschen">Konto löschen</button>';
      stand_laden();
    }
    inhalt.querySelectorAll('[data-zu]').forEach(b => b.addEventListener('click', () => zeigen(b.dataset.zu)));
    const ab = $('kd-ab');
    if (ab) ab.addEventListener('click', () => { abmelden(); dialog().close(); });
    const form = $('kd-form');
    if (form) form.addEventListener('submit', e => { e.preventDefault(); absenden(form); });
    const erstes = inhalt.querySelector('input');
    if (erstes) setTimeout(() => erstes.focus(), 30);
    if (!d.open) d.showModal();
  }

  async function absenden(form) {
    const knopf = form.querySelector('button[type=submit]');
    const wert = id => ($(id) ? $(id).value.trim() : '');
    const pw = $('kd-pw') ? $('kd-pw').value : '';
    const merken = $('kd-merken') ? $('kd-merken').checked : false;
    knopf.disabled = true;
    const alt = knopf.textContent;
    knopf.textContent = 'Einen Moment …';
    try {
      if (ansicht === 'anmelden') {
        const weiter = await anmelden(wert('kd-email'), pw, merken);
        knopf_setzen();
        zeigen(weiter);
      } else if (ansicht === 'registrieren') {
        await registrieren(wert('kd-name'), wert('kd-email'), pw, merken);
        knopf_setzen();
        zeigen('konto', 'Dein Konto ist fertig. Damit kannst du dich jetzt auch im Spiel anmelden.', true);
      } else if (ansicht === 'vergessen') {
        await passwort_vergessen(wert('kd-email'));
        zeigen('anmelden', 'Wenn es ein Konto mit dieser E-Mail gibt, ist jetzt eine E-Mail zum Zurücksetzen unterwegs.', true);
      } else if (ansicht === 'name') {
        await name_setzen(wert('kd-name'));
        knopf_setzen();
        zeigen('konto');
      } else if (ansicht === 'passwort') {
        await passwort_aendern(pw);
        zeigen('konto', 'Dein Passwort ist geändert.', true);
      } else if (ansicht === 'loeschen') {
        if (wert('kd-name').toLowerCase() !== String(sitzung.name || '').toLowerCase()) throw fehler('Der Benutzername stimmt nicht.');
        await konto_loeschen();
        knopf_setzen();
        zeigen('anmelden', 'Dein Konto und dein Spielstand sind gelöscht.', true);
      }
    } catch (e) {
      const m = e && e.eigen ? e.message : text(e);
      if (ansicht === 'registrieren' && sitzung) {
        knopf_setzen();
        zeigen('name', m);
        return;
      }
      const p = form.parentNode.querySelector('.kd-meldung') || document.createElement('p');
      p.className = 'kd-meldung';
      p.setAttribute('role', 'alert');
      p.textContent = m;
      if (!p.parentNode) form.parentNode.insertBefore(p, form);
      knopf.disabled = false;
      knopf.textContent = alt;
      if (!sitzung && !['anmelden', 'registrieren', 'vergessen'].includes(ansicht)) zeigen('anmelden', 'Bitte melde dich neu an.');
    }
  }

  async function stand_laden() {
    const ziel = $('kd-stand');
    try {
      const [p, s, n] = await Promise.all([db('/spieler/' + sitzung.uid), db('/spielstaende/' + sitzung.uid), neueste_holen()]);
      if (ansicht !== 'konto' || !$('kd-stand')) return;
      if (p.status === 200) {
        sitzung.name = feld(p.json, 'name') || sitzung.name;
        sichern();
        knopf_setzen();
      }
      const zeilen = [['Benutzername', esc(sitzung.name || '–')], ['E-Mail', esc(sitzung.email)]];
      let stand = '';
      if (s.status === 200) {
        let d = {};
        try { d = JSON.parse(feld(s.json, 'daten') || '{}'); } catch (e) {}
        const v = Number(d.version || 0);
        if (v >= 1) zeilen.push(['Firma', esc(d.firma)], ['KI', esc(d.ki) + ' V' + v]);
        else zeilen.push(['Firma', 'Noch nicht gegründet']);
        zeilen.push(['Geld', esc(geld(d.geld))], ['Nutzer', Math.floor(Number(d.nutzer) || 0).toLocaleString('de-AT')],
          ['Ort', esc(ORT[d.ort] || 'Garage')], ['Gespielt', esc(dauer(d.spielzeit))]);
        const zeit = Number(feld(s.json, 'zeit') || d.zeit || 0);
        const geraet = String(feld(s.json, 'geraet') || '');
        if (zeit > 0) {
          const wann = new Date(zeit * 1000).toLocaleString('de-AT', {dateStyle: 'medium', timeStyle: 'short'});
          zeilen.push(['Zuletzt gespeichert', esc(wann) + (geraet ? ' am ' + (geraet.startsWith('PC-') ? 'PC' : 'Handy') : '')]);
        }
        const versionen = [['Handy', feld(s.json, 'version_handy'), n.handy], ['PC', feld(s.json, 'version_pc'), n.pc]].map(([wo, hat, neu]) => {
          if (!hat) return '<li><b>' + wo + ':</b> noch keine Angabe</li>';
          const alt = neu && vergleich(hat, neu) < 0;
          return '<li><b>' + wo + ':</b> ' + esc(hat) + (alt ? ' <span class="kd-alt">Version ' + esc(neu) + ' ist da, bitte aktualisieren</span>' : ' <span class="kd-ok">aktuell</span>') + '</li>';
        }).join('');
        stand = '<h3>Deine Versionen</h3><ul class="kd-versionen">' + versionen + '</ul>' +
          '<p class="kd-klein">Die Versionen erscheinen hier, sobald du am Gerät mit Handy 1.7.2 oder PC 1.3.2 oder neuer gespielt hast. Für Partys brauchen alle dieselbe Version.</p>';
      } else if (s.status === 404) {
        stand = '<p class="kd-klein">Online ist noch kein Spielstand gespeichert. Melde dich im Spiel mit diesem Konto an, dann erscheint er hier.</p>';
      } else {
        throw new Error((s.json.error && s.json.error.message) || 'FEHLER');
      }
      ziel.innerHTML = '<dl class="kd-liste">' + zeilen.map(([a, b]) => '<dt>' + a + '</dt><dd>' + b + '</dd>').join('') + '</dl>' + stand +
        '<div id="kd-mehr"></div>';
      const l = $('kd-laedt');
      if (l) l.remove();
      mehr_laden();
    } catch (e) {
      if (!sitzung) { zeigen('anmelden', 'Bitte melde dich neu an.'); return; }
      const l = $('kd-laedt');
      if (l) l.textContent = text(e);
    }
  }

  async function mehr_laden() {
    // Einladungen an mich und meine Partys
    const ziel = $('kd-mehr');
    if (!ziel) return;
    try {
      const [ein, partys] = await Promise.all([abfrage('einladungen', 'an', 'EQUAL', sitzung.uid), abfrage('partys', 'liste', 'ARRAY_CONTAINS', sitzung.uid)]);
      if (!$('kd-mehr')) return;
      const grenze = Date.now() - 7 * 86400000;
      const offen = ein.filter(e => Number(e.zeit || 0) >= grenze);
      let h = '<h3>Einladungen</h3>';
      if (!offen.length) h += '<p class="kd-klein">Gerade keine. Freunde lädst du im Spiel im Tablet unter „Freunde“ ein.</p>';
      for (const e of offen) {
        h += '<div class="kd-zeile"><span><b>' + esc(e.von_name) + '</b> möchte mit dir befreundet sein</span>' +
          '<span class="kd-knoepfe"><button type="button" data-ja="' + esc(e._id) + '">Annehmen</button><button type="button" data-nein="' + esc(e._id) + '">Ablehnen</button></span></div>';
      }
      h += '<h3>Deine Partys</h3>';
      if (!partys.length) h += '<p class="kd-klein">Du bist in keiner Party. Gründen kannst du eine im Spiel.</p>';
      for (const p of partys) {
        const namen = (p.liste || []).map(u => esc((p.namen || {})[u] || '?') + (u === p.anfuehrer ? ' ★' : '')).join(', ');
        const zuletzt = Number(p.zuletzt || 0) ? new Date(Number(p.zuletzt)).toLocaleDateString('de-AT', {dateStyle: 'medium'}) : '–';
        h += '<div class="kd-party"><b>' + esc(p.name) + '</b><span class="kd-klein">' + namen + '<br>Zuletzt gespielt: ' + esc(zuletzt) + '</span></div>';
      }
      if (partys.length) h += '<p class="kd-klein">★ ist der Anführer. Spielen, verwalten und austreten geht im Spiel.</p>';
      ziel.innerHTML = h;
      ziel.querySelectorAll('[data-ja],[data-nein]').forEach(b => b.addEventListener('click', async () => {
        const e = offen.find(x => x._id === (b.dataset.ja || b.dataset.nein));
        ziel.querySelectorAll('button').forEach(x => { x.disabled = true; });
        try {
          if (b.dataset.ja) await annehmen(e);
          else await schreiben([{delete: WURZEL + 'einladungen/' + e._id}]);
          mehr_laden();
        } catch (err) {
          ziel.insertAdjacentHTML('afterbegin', '<p class="kd-meldung" role="alert">' + esc(text(err)) + '</p>');
        }
      }));
    } catch (e) {
      ziel.innerHTML = '<p class="kd-klein">Einladungen und Partys konnten nicht geladen werden.</p>';
    }
  }

  // ---------------------------------------------------------------- Start
  function los() {
    sitzung = lesen();
    knopf_setzen();
    const k = $('konto-knopf');
    if (k) k.addEventListener('click', () => zeigen(sitzung ? 'konto' : 'anmelden'));
    if (location.hash === '#konto') zeigen(sitzung ? 'konto' : 'anmelden');
    if (sitzung && !sitzung.name) token().then(() => db('/spieler/' + sitzung.uid)).then(p => {
      if (sitzung && p.status === 200) { sitzung.name = feld(p.json, 'name') || ''; sichern(); knopf_setzen(); }
    }).catch(() => {});
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', los);
  else los();
})();
