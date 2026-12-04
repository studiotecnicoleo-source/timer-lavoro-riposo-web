/* Timer Lavoro/Riposo – web app. Stessa logica della versione Android. */
'use strict';

// ------------------------------------------------------------- utilità
const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, '0');
function hms(ms) {
  const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  return h > 0 ? `${h}:${pad(m)}:${pad(ss)}` : `${m}:${pad(ss)}`;
}
function hmsFull(ms) {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}
function dayKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
const fOra = (ms) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
function giornoLeggibile(key) {
  const [y, m, d] = key.split('-').map(Number);
  const s = new Date(y, m - 1, d).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ------------------------------------------------------------- archivio locale
const K_SESS = 'tlr_sessioni', K_PREF = 'tlr_prefs', K_RUN = 'tlr_incorso';
const Db = {
  tutte() { try { return JSON.parse(localStorage.getItem(K_SESS)) || []; } catch (e) { return []; } },
  salvaTutte(a) { localStorage.setItem(K_SESS, JSON.stringify(a)); },
  insert(s) { const a = this.tutte(); s.id = Date.now() + Math.random(); a.push(s); this.salvaTutte(a); return s.id; },
  update(id, att, note) { const a = this.tutte(); const s = a.find((x) => x.id === id); if (s) { s.attivita = att; s.note = note; this.salvaTutte(a); } },
  del(id) { this.salvaTutte(this.tutte().filter((x) => x.id !== id)); },
  totaliGiorno(g) {
    let l = 0, r = 0;
    for (const s of this.tutte()) if (s.giorno === g) { l += s.lavoroMs; r += s.riposoMs; }
    return [l, r];
  },
  ultimaAttivita() {
    const a = this.tutte().filter((s) => s.attivita).sort((x, y) => y.start - x.start);
    return a.length ? a[0].attivita : '';
  },
};
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

// ------------------------------------------------------------- audio (Web Audio)
let ac = null;
function audioInit() {
  // iOS: suona anche con l'interruttore laterale su "silenzioso" (Safari 17+)
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
  if (!ac) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ac = new AC();
  }
  if (ac.state !== 'running') ac.resume().catch(() => {});
  // buffer muto per "sbloccare" l'audio su iOS dopo il tocco
  const b = ac.createBuffer(1, 1, 22050), src = ac.createBufferSource();
  src.buffer = b; src.connect(ac.destination); src.start(0);
}
function tone(freq, ms, delayMs = 0) {
  if (!ac) return;
  if (ac.state !== 'running') ac.resume().catch(() => {});
  const t0 = ac.currentTime + 0.01 + delayMs / 1000, dur = ms / 1000, f = 0.008;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = 'sine'; o.frequency.value = freq;
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(0.7, t0 + f);
  g.gain.setValueAtTime(0.7, t0 + dur - f);
  g.gain.linearRampToValueAtTime(0, t0 + dur);
  o.connect(g); g.connect(ac.destination);
  o.start(t0); o.stop(t0 + dur + 0.02);
}
const Beeper = {
  countdown(lavoro) { tone(lavoro ? 880 : 587, 150); },
  inizioFase(lavoro) { tone(lavoro ? 1175 : 440, 650); },
  fineSessione() { tone(988, 220); tone(988, 220, 340); tone(1319, 700, 680); },
};

// ------------------------------------------------------------- schermo sempre acceso
let wakeLock = null;
const video = $('nosleep');
async function schermoAcceso(on) {
  if (on) {
    try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch (e) {}
    try { await video.play(); } catch (e) {}   // riserva per le versioni di iOS che ignorano il wake lock
  } else {
    try { if (wakeLock) await wakeLock.release(); } catch (e) {}
    wakeLock = null;
    video.pause();
  }
}

// ------------------------------------------------------------- stato timer
const T = {
  stato: 'FERMO',            // FERMO | IN_CORSO | IN_PAUSA
  faseLavoro: true,
  lavoroMs: 0, riposoMs: 0, cicliTarget: 0,
  ciclo: 1, fatti: 0,
  fineFase: 0, restoFase: 0, ultimoTick: 0, prossimoBip: 0,
  sL: 0, sR: 0, inizioWall: 0,
};
let oggiKey = '', oggiL = 0, oggiR = 0, interval = null, adesso = 0;
const now = () => performance.now();

function ricaricaOggi() {
  oggiKey = dayKey(Date.now());
  [oggiL, oggiR] = Db.totaliGiorno(oggiKey);
}
function leggiInt(el, def) {
  const s = el.value.trim();
  if (s === '') return def;
  const n = parseInt(s, 10);
  return isNaN(n) ? def : n;
}

function iniziaFase(lavoro, inizio) {
  T.faseLavoro = lavoro;
  const dur = lavoro ? T.lavoroMs : T.riposoMs;
  T.fineFase = inizio + dur;
  T.prossimoBip = Math.min(4, Math.floor((dur - 1) / 1000));
  // al rientro da sottofondo non suona i cambi fase ormai passati
  if (adesso - inizio < 1500) Beeper.inizioFase(lavoro);
}

function avanza() {
  adesso = now();
  for (;;) {
    const fino = Math.min(adesso, T.fineFase);
    if (fino > T.ultimoTick) {
      if (T.faseLavoro) T.sL += fino - T.ultimoTick; else T.sR += fino - T.ultimoTick;
      T.ultimoTick = fino;
    }
    const rim = T.fineFase - adesso;
    while (T.prossimoBip >= 1 && rim <= T.prossimoBip * 1000) {
      if (rim > (T.prossimoBip - 1) * 1000) Beeper.countdown(T.faseLavoro);
      T.prossimoBip--;
    }
    if (rim > 0) break;

    const t = T.fineFase;
    if (T.faseLavoro) {
      T.fatti++;
      if (T.cicliTarget > 0 && T.fatti >= T.cicliTarget) {
        if (adesso - t < 1500) Beeper.fineSessione();
        chiudiSessione(false);
        return;
      }
      if (T.riposoMs > 0) iniziaFase(false, t);
      else { T.ciclo++; iniziaFase(true, t); }
    } else {
      T.ciclo++;
      iniziaFase(true, t);
    }
  }
  salvaInCorso();
  aggiornaUi();
}

function avviaTick() { fermaTick(); interval = setInterval(() => { if (T.stato === 'IN_CORSO') avanza(); }, 50); }
function fermaTick() { if (interval) clearInterval(interval); interval = null; }

// La sessione in corso viene salvata di continuo: se iOS chiude la pagina, non si perde.
let ultimoSalvataggio = 0;
function salvaInCorso(forza) {
  if (T.stato === 'FERMO') return;
  const t = Date.now();
  if (!forza && t - ultimoSalvataggio < 1000) return;
  ultimoSalvataggio = t;
  localStorage.setItem(K_RUN, JSON.stringify(sessioneCorrente()));
}
function sessioneCorrente() {
  return {
    start: T.inizioWall, end: Date.now(), giorno: dayKey(T.inizioWall),
    lavoroSet: Math.round(T.lavoroMs / 1000), riposoSet: Math.round(T.riposoMs / 1000),
    cicliSet: T.cicliTarget, cicliFatti: T.fatti, lavoroMs: Math.round(T.sL), riposoMs: Math.round(T.sR),
    attivita: '', note: '',
  };
}
function recuperaInCorso() {
  const raw = localStorage.getItem(K_RUN);
  if (!raw) return;
  localStorage.removeItem(K_RUN);
  try {
    const s = JSON.parse(raw);
    if (s.lavoroMs + s.riposoMs >= 1000) {
      s.attivita = Db.ultimaAttivita();
      s.note = '(sessione recuperata: l\'app era stata chiusa)';
      Db.insert(s);
    }
  } catch (e) {}
}

// ------------------------------------------------------------- comandi
function avvia() {
  const l = leggiInt($('edLavoro'), -1), r = leggiInt($('edRiposo'), 0), c = leggiInt($('edCicli'), 0);
  if (l < 1 || l > 5999) return avviso('Tempo di lavoro: da 1 a 5999 secondi');
  if (r < 0 || r > 5999) return avviso('Tempo di riposo: da 0 a 5999 secondi');
  if (c < 0 || c > 999) return avviso('Cicli: da 1 a 999, oppure vuoto per continuo');
  localStorage.setItem(K_PREF, JSON.stringify({ lavoro: l, riposo: r, cicli: c }));
  document.activeElement && document.activeElement.blur();
  audioInit();

  Object.assign(T, {
    lavoroMs: l * 1000, riposoMs: r * 1000, cicliTarget: c,
    ciclo: 1, fatti: 0, sL: 0, sR: 0, inizioWall: Date.now(),
  });
  ricaricaOggi();
  adesso = now();
  T.ultimoTick = adesso;
  iniziaFase(true, adesso);
  T.stato = 'IN_CORSO';
  schermoAcceso(true);
  salvaInCorso(true);
  avviaTick();
  aggiornaUi();
}
function pausa() {
  if (T.stato !== 'IN_CORSO') return;
  avanza();
  if (T.stato !== 'IN_CORSO') return;
  fermaTick();
  T.restoFase = T.fineFase - now();
  T.stato = 'IN_PAUSA';
  salvaInCorso(true);
  aggiornaUi();
}
function riprendi() {
  if (T.stato !== 'IN_PAUSA') return;
  audioInit();
  const n = now();
  T.fineFase = n + T.restoFase;
  T.ultimoTick = n;
  T.stato = 'IN_CORSO';
  schermoAcceso(true);
  avviaTick();
  aggiornaUi();
}
function premutoStop() {
  if (T.stato === 'FERMO') return;
  const eraInCorso = T.stato === 'IN_CORSO';
  if (eraInCorso) pausa();
  if (T.stato === 'FERMO') return;
  modal({
    titolo: 'Terminare la sessione?',
    testo: `Lavoro ${hms(T.sL)} · Riposo ${hms(T.sR)}\nLa sessione verrà salvata nel registro.`,
    bottoni: [
      { label: 'Annulla', azione: () => { if (eraInCorso) riprendi(); } },
      { label: 'Termina', cls: 'danger', azione: () => chiudiSessione(false) },
    ],
  });
}
function chiudiSessione(silenzioso) {
  if (T.stato === 'FERMO') return;
  fermaTick();
  T.stato = 'FERMO';
  localStorage.removeItem(K_RUN);
  schermoAcceso(false);
  if (T.sL + T.sR < 1000) {
    if (!silenzioso) avviso('Sessione troppo breve: non registrata');
    aggiornaUi();
    return;
  }
  const s = sessioneCorrente();
  s.attivita = Db.ultimaAttivita();
  const id = Db.insert(s);
  T.sL = 0; T.sR = 0;
  ricaricaOggi();
  aggiornaUi();
  if (!silenzioso) chiediTesti(id, s.attivita);
}
function chiediTesti(id, attDefault) {
  modal({
    titolo: 'Sessione salvata',
    testo: 'Aggiungi tipo di attività e note (modificabili anche dal Registro).',
    campi: [
      { id: 'mAtt', ph: 'Tipo di attività (es. corsa, bici, HIIT…)', val: attDefault },
      { id: 'mNote', ph: 'Note', val: '', multi: true },
    ],
    bottoni: [
      { label: 'Salta' },
      { label: 'Salva', cls: 'primary', azione: (v) => Db.update(id, v.mAtt.trim(), v.mNote.trim()) },
    ],
  });
}

// ------------------------------------------------------------- interfaccia timer
const COL = { work: '#2E7D32', rest: '#1565C0', pause: '#B26A00', idle: '#2A2F36' };
function aggiornaUi() {
  if (dayKey(Date.now()) !== oggiKey) ricaricaOggi();
  let rim, colore, fase;
  if (T.stato === 'FERMO') {
    colore = COL.idle; fase = 'PRONTO';
    rim = Math.max(0, leggiInt($('edLavoro'), 20)) * 1000;
  } else {
    rim = T.stato === 'IN_CORSO' ? T.fineFase - now() : T.restoFase;
    fase = T.faseLavoro ? 'LAVORO' : 'RIPOSO';
    colore = T.faseLavoro ? COL.work : COL.rest;
    if (T.stato === 'IN_PAUSA') { fase = 'PAUSA · ' + fase; colore = COL.pause; }
  }
  $('pannello').style.background = colore;
  $('fase').textContent = fase;
  const sec = Math.max(0, Math.ceil(rim / 1000));
  const tv = $('tempo');
  if (sec < 60) { tv.className = 'sec'; tv.textContent = String(sec); }
  else { tv.className = 'min'; tv.textContent = `${Math.floor(sec / 60)}:${pad(sec % 60)}`; }

  if (T.stato === 'FERMO') {
    const ct = leggiInt($('edCicli'), 0);
    $('ciclo').textContent = ct > 0 ? `${ct} cicli` : 'cicli continui';
    $('sessione').textContent = '';
  } else {
    $('ciclo').textContent = T.cicliTarget > 0 ? `Ciclo ${T.ciclo} / ${T.cicliTarget}` : `Ciclo ${T.ciclo}`;
    $('sessione').textContent = `Sessione:  lavoro ${hms(T.sL)}   ·   riposo ${hms(T.sR)}`;
  }
  const inOggi = T.stato !== 'FERMO' && dayKey(T.inizioWall) === oggiKey;
  $('oggiL').textContent = hms(oggiL + (inOggi ? T.sL : 0));
  $('oggiR').textContent = hms(oggiR + (inOggi ? T.sR : 0));

  const b = $('btnAvvio');
  b.textContent = T.stato === 'FERMO' ? 'Avvia' : T.stato === 'IN_CORSO' ? 'Pausa' : 'Riprendi';
  b.style.background = T.stato === 'IN_CORSO' ? COL.pause : COL.work;
  $('btnStop').disabled = T.stato === 'FERMO';
  for (const id of ['edLavoro', 'edRiposo', 'edCicli']) $(id).disabled = T.stato !== 'FERMO';
}

// ------------------------------------------------------------- registro
function mostraRegistro(push = true) {
  $('scrTimer').classList.add('hidden');
  $('scrLog').classList.remove('hidden');
  if (push) history.pushState({ reg: 1 }, '');
  disegnaRegistro();
}
function mostraTimer() {
  $('scrLog').classList.add('hidden');
  $('scrTimer').classList.remove('hidden');
  ricaricaOggi();
  aggiornaUi();
}
function parametri(s) {
  return `${s.lavoroSet}s lavoro / ${s.riposoSet}s riposo · ` +
    (s.cicliSet > 0 ? `${s.cicliFatti}/${s.cicliSet} cicli` : `${s.cicliFatti} cicli (continuo)`);
}
function disegnaRegistro() {
  const tutte = Db.tutte().sort((a, b) => b.start - a.start);
  const L = $('lista');
  if (!tutte.length) { L.innerHTML = '<div class="vuoto">Nessuna sessione registrata.</div>'; return; }
  const gruppi = [];
  for (const s of tutte) {
    let g = gruppi[gruppi.length - 1];
    if (!g || g.giorno !== s.giorno) { g = { giorno: s.giorno, l: 0, r: 0, sess: [] }; gruppi.push(g); }
    g.l += s.lavoroMs; g.r += s.riposoMs; g.sess.push(s);
  }
  let h = '';
  for (const g of gruppi) {
    h += `<div class="giorno"><b>${esc(giornoLeggibile(g.giorno))}</b><span>Totale: lavoro ${hms(g.l)} · riposo ${hms(g.r)} · ` +
      `${g.sess.length} ${g.sess.length === 1 ? 'sessione' : 'sessioni'}</span></div>`;
    for (const s of g.sess) {
      h += `<div class="sess" data-id="${s.id}">
        <div class="t">${fOra(s.start)}–${fOra(s.end)}&nbsp;&nbsp; ${s.attivita ? esc(s.attivita) : '<span style="color:var(--txt2)">(attività non indicata)</span>'}</div>
        <div class="tot"><span style="color:var(--workL)">Lavoro ${hms(s.lavoroMs)}</span>&nbsp;&nbsp;&nbsp; <span style="color:var(--restL)">Riposo ${hms(s.riposoMs)}</span></div>
        <div class="p">${esc(parametri(s))}</div>
        ${s.note ? `<div class="n">${esc(s.note)}</div>` : ''}
      </div>`;
    }
  }
  L.innerHTML = h;
}
$('lista').addEventListener('click', (e) => {
  const el = e.target.closest('.sess');
  if (!el) return;
  const s = Db.tutte().find((x) => String(x.id) === el.dataset.id);
  if (s) modifica(s);
});
function modifica(s) {
  modal({
    titolo: `${giornoLeggibile(s.giorno)} · ${fOra(s.start)}`,
    testo: `Lavoro ${hms(s.lavoroMs)} · Riposo ${hms(s.riposoMs)}`,
    campi: [
      { id: 'mAtt', ph: 'Tipo di attività', val: s.attivita },
      { id: 'mNote', ph: 'Note', val: s.note, multi: true },
    ],
    bottoni: [
      { label: 'Elimina', cls: 'danger', azione: () => setTimeout(() => elimina(s), 0) },
      { label: 'Annulla' },
      { label: 'Salva', cls: 'primary', azione: (v) => { Db.update(s.id, v.mAtt.trim(), v.mNote.trim()); disegnaRegistro(); } },
    ],
  });
}
function elimina(s) {
  modal({
    titolo: 'Eliminare la sessione?',
    testo: `${giornoLeggibile(s.giorno)} ore ${fOra(s.start)}\nLavoro ${hms(s.lavoroMs)} · Riposo ${hms(s.riposoMs)}\n\nI totali del giorno verranno ricalcolati.`,
    bottoni: [
      { label: 'Annulla' },
      { label: 'Elimina', cls: 'danger', azione: () => { Db.del(s.id); disegnaRegistro(); } },
    ],
  });
}

// ------------------------------------------------------------- export CSV
function csv() {
  const q = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const d2 = (ms) => { const d = new Date(ms); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`; };
  const t2 = (ms) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
  let out = 'Data;Ora inizio;Ora fine;Lavoro impostato (s);Riposo impostato (s);Cicli impostati;Cicli completati;' +
    'Lavoro (s);Riposo (s);Lavoro (h:mm:ss);Riposo (h:mm:ss);Attività;Note\r\n';
  for (const s of Db.tutte().sort((a, b) => a.start - b.start)) {
    out += [d2(s.start), t2(s.start), t2(s.end), s.lavoroSet, s.riposoSet, s.cicliSet > 0 ? s.cicliSet : 'continuo',
      s.cicliFatti, Math.round(s.lavoroMs / 1000), Math.round(s.riposoMs / 1000), hmsFull(s.lavoroMs), hmsFull(s.riposoMs),
      q(s.attivita), q(s.note)].join(';') + '\r\n';
  }
  return out;
}
async function esporta() {
  if (!Db.tutte().length) return avviso('Registro vuoto');
  const d = new Date();
  const nome = `registro_allenamenti_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}.csv`;
  const blob = new Blob(['﻿' + csv()], { type: 'text/csv;charset=utf-8' });
  try {
    const file = new File([blob], nome, { type: 'text/csv' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: nome });   // iPhone: "Salva su File", Mail, WhatsApp…
      return;
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ------------------------------------------------------------- finestre di dialogo
function modal({ titolo, testo, campi = [], bottoni }) {
  const box = $('modalBox');
  let h = `<h2>${esc(titolo)}</h2>` + (testo ? `<p>${esc(testo)}</p>` : '');
  for (const c of campi) {
    h += c.multi
      ? `<textarea id="${c.id}" placeholder="${esc(c.ph)}">${esc(c.val)}</textarea>`
      : `<input id="${c.id}" placeholder="${esc(c.ph)}" value="${esc(c.val)}" autocapitalize="sentences">`;
  }
  h += '<div class="btns">' + bottoni.map((b, i) => `<button data-i="${i}" class="${b.cls || ''}">${esc(b.label)}</button>`).join('') + '</div>';
  box.innerHTML = h;
  $('modal').classList.remove('hidden');
  box.querySelectorAll('.btns button').forEach((btn) => {
    btn.onclick = () => {
      const v = {};
      for (const c of campi) v[c.id] = $(c.id).value;
      $('modal').classList.add('hidden');
      const b = bottoni[+btn.dataset.i];
      if (b.azione) b.azione(v);
    };
  });
}
function avviso(msg) { modal({ titolo: msg, bottoni: [{ label: 'OK', cls: 'primary' }] }); }

// ------------------------------------------------------------- avvio
(function init() {
  recuperaInCorso();
  let p = {};
  try { p = JSON.parse(localStorage.getItem(K_PREF)) || {}; } catch (e) {}
  $('edLavoro').value = p.lavoro ?? 20;
  $('edRiposo').value = p.riposo ?? 10;
  $('edCicli').value = p.cicli > 0 ? p.cicli : '';
  for (const id of ['edLavoro', 'edRiposo', 'edCicli']) $(id).addEventListener('input', () => { if (T.stato === 'FERMO') aggiornaUi(); });

  $('btnAvvio').onclick = () => { if (T.stato === 'FERMO') avvia(); else if (T.stato === 'IN_CORSO') pausa(); else riprendi(); };
  $('btnStop').onclick = premutoStop;
  $('btnRegistro').onclick = () => mostraRegistro();
  $('btnIndietro').onclick = () => history.back();
  $('btnCsv').onclick = esporta;
  window.addEventListener('popstate', () => mostraTimer());

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (ac && ac.state !== 'running') ac.resume().catch(() => {});
      if (T.stato !== 'FERMO') schermoAcceso(true);
      if (T.stato === 'IN_CORSO') avanza();
      ricaricaOggi(); aggiornaUi();
    } else {
      salvaInCorso(true);
    }
  });
  window.addEventListener('pagehide', () => salvaInCorso(true));

  ricaricaOggi();
  aggiornaUi();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
