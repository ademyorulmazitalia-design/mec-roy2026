// ============================================
// MEC-ROY — script.js (VERSIONE CORRETTA)
// ============================================
// ✅ FIX #8: Fallback per t() e tGiorniSettimana()
// ✅ FIX #3: Rimosse tutte le override duplicate
// ✅ FIX #4: caricaDati legge correttamente le notifiche
// ✅ FIX #37: Uniformato tutto su sottocollezioni
// ============================================

// ─────────────────────────────────────────────
// ✅ FIX #8: FALLBACK TRADUZIONI (in cima)
// ─────────────────────────────────────────────
if (typeof window.t !== 'function') {
  window.t = function (chiave) { return chiave; };
  console.warn('⚠️ lingue.js non caricato — traduzioni disabilitate');
}
if (typeof window.tGiorniSettimana !== 'function') {
  window.tGiorniSettimana = () => ['Dom', 'Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'];
}

// ============================================
// CONFIGURAZIONE FIREBASE
// ============================================
const firebaseConfig = {
  apiKey: "AIzaSyCjVygYWWtq3FoARPQN_PufBXoUtZy1Z8g",
  authDomain: "mec-roy-2026.firebaseapp.com",
  projectId: "mec-roy-2026",
  storageBucket: "mec-roy-2026.firebasestorage.app",
  messagingSenderId: "236947448329",
  appId: "1:236947448329:web:57776a8a00011adb9fced8",
  measurementId: "G-1WHW3Z3RT6"
};

// Se la libreria Firebase non è arrivata (offline al primissimo
// avvio, cache del browser svuotata), script.js NON deve morire su
// "firebase is not defined": _firebaseDisponibile=false e all'avvio
// mostriamo il login con un messaggio chiaro (2026-fix79). Con il
// service worker fix79 le librerie stanno in cache e offline
// arrivano comunque.
let _firebaseDisponibile = false;
try {
  if (typeof window.firebase === 'object' && typeof firebase.initializeApp === 'function') {
    firebase.initializeApp(firebaseConfig);
    _firebaseDisponibile = true;
  }
} catch (e) { console.warn('⚠️ Firebase non inizializzato:', e); }

// ============================================
// CARICAMENTO ON-DEMAND DELLE LIBRERIE PESANTI
// ============================================
// JSZip, jsPDF, html2canvas, Firebase Messaging e il logo base64
// servono solo per export/backup/stampa/notifiche: non vengono più
// scaricati all'apertura, ma alla prima funzione che li richiede.
// La promessa è in cache (una sola richiesta anche con più click);
// in caso di errore la cache si azzera, così si può riprovare.
const LIBRERIE_LAZY = {
  jszip: {
    src: 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js',
    pronta: () => typeof window.JSZip === 'function',
    nome: 'JSZip (backup ZIP)'
  },
  jspdf: {
    src: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
    pronta: () => !!(window.jspdf && window.jspdf.jsPDF),
    nome: 'jsPDF (generazione PDF)'
  },
  html2canvas: {
    src: 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js',
    pronta: () => typeof window.html2canvas === 'function',
    nome: 'html2canvas (generazione PDF)'
  },
  messaging: {
    src: 'https://www.gstatic.com/firebasejs/10.4.0/firebase-messaging-compat.js',
    pronta: () => !!(window.firebase && typeof firebase.messaging === 'function'),
    nome: 'Firebase Messaging (notifiche)'
  },
  logo: {
    src: 'logo.js',
    pronta: () => typeof window.LOGO_BASE64 === 'string' && !!window.LOGO_BASE64,
    nome: 'logo per PDF'
  }
};
const _promesseLibrerieLazy = {};

function caricaLibreriaLazy(chiave) {
  const lib = LIBRERIE_LAZY[chiave];
  if (!lib) return Promise.reject(new Error('Libreria sconosciuta: ' + chiave));
  if (lib.pronta()) return Promise.resolve();
  if (_promesseLibrerieLazy[chiave]) return _promesseLibrerieLazy[chiave];

  _promesseLibrerieLazy[chiave] = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = lib.src;
    script.async = true;
    const timeout = setTimeout(() => {
      pulisci();
      reject(new Error('Tempo scaduto caricando ' + lib.nome + '. Controlla la connessione e riprova.'));
    }, 20000);
    function pulisci() {
      clearTimeout(timeout);
      script.onload = null;
      script.onerror = null;
    }
    script.onload = () => {
      pulisci();
      if (lib.pronta()) resolve();
      else reject(new Error(lib.nome + ' caricata ma non disponibile. Riprova.'));
    };
    script.onerror = () => {
      pulisci();
      script.remove();
      reject(new Error('Impossibile caricare ' + lib.nome + '. Controlla la connessione e riprova.'));
    };
    document.head.appendChild(script);
  }).catch(err => {
    // Niente cache dell'errore: il prossimo click riprova da capo.
    delete _promesseLibrerieLazy[chiave];
    throw err;
  });

  return _promesseLibrerieLazy[chiave];
}

function caricaLibrerieLazy(chiavi) {
  return Promise.all(chiavi.map(caricaLibreriaLazy));
}

const db = _firebaseDisponibile ? firebase.firestore() : null;
const auth = (_firebaseDisponibile && typeof firebase.auth === 'function') ? firebase.auth() : null;

// ============================================
// FIREBASE AUTHENTICATION (login con nome utente)
// ============================================
// L'interfaccia continua a chiedere il nome utente. Internamente lo
// convertiamo in un'email sintetica su un dominio riservato
// (example.com non riceve posta): es. "Mario.Rossi" ->
// "mario.rossi@mec-roy.example.com". Firebase Auth accetta questo
// formato (parte locale: lettere minuscole, cifre, punto, trattino,
// underscore; max 64 caratteri). Il nome utente originale resta
// l'identificativo usato in tutta l'app e come ID documento in
// Firestore (collezione "utenti"); nel profilo salviamo authUid e
// authEmail per collegare profilo e account Auth.
const AUTH_EMAIL_DOMAIN = 'mec-roy.example.com';

function normalizzaUsername(username) {
  return String(username || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')        // rimuove gli accenti
    .replace(/[^a-z0-9._-]+/g, '-')          // tutto il resto -> trattino
    .replace(/\.{2,}/g, '.')                 // niente punti doppi
    .replace(/^[._-]+|[._-]+$/g, '');        // niente simboli ai bordi
}

function emailSintetica(username) {
  const normalizzato = normalizzaUsername(username);
  if (!normalizzato || normalizzato.length > 64) return null;
  return normalizzato + '@' + AUTH_EMAIL_DOMAIN;
}

// ── Identità registrazioni/richieste (2026-fix10) ──────────────────
// Firestore salva id come stringa (doc id), il codice locale li crea
// numerici: senza normalizzazione la stessa registrazione arrivava
// dal listener realtime (id stringa) E dal push locale (id numero),
// comparendo due volte in Modifica Ore con totale gonfiato fino al
// refresh (riga "fantasma" -- Nessuna --). Ora id sempre stringa e
// ogni inserimento locale è un upsert per id.
function normalizzaIdDoc(oggetto) {
  if (oggetto && oggetto.id !== undefined && oggetto.id !== null) oggetto.id = String(oggetto.id);
  return oggetto;
}
function dedupPerId(arr) {
  const visti = new Map();
  (arr || []).forEach(x => {
    if (!x) return;
    normalizzaIdDoc(x);
    const chiave = x.id !== undefined && x.id !== null ? String(x.id) : null;
    if (!chiave) { visti.set(Symbol(), x); return; }
    if (!visti.has(chiave)) visti.set(chiave, x);
    else Object.assign(visti.get(chiave), x);
  });
  return Array.from(visti.values());
}
function upsertPerId(arr, oggetto) {
  normalizzaIdDoc(oggetto);
  const idx = arr.findIndex(x => String(x && x.id) === String(oggetto.id));
  if (idx === -1) arr.push(oggetto); else arr[idx] = { ...arr[idx], ...oggetto };
  return oggetto;
}
function messaggioSovrapposizione(data, esistente) {
  return t('ore_sovrapposte')
    .replace('{data}', data || '')
    .replace('{inizio}', (esistente && esistente.ora_inizio) || '')
    .replace('{fine}', (esistente && esistente.ora_fine) || '');
}
function trovaSovrapposizione(username, data, oraInizio, oraFine, escludiId) {
  return (dati.registrazioni || []).find(r =>
    chiaveUtente(r.utente_id || r.username || '') === chiaveUtente(username) &&
    dataISO(r.data) === dataISO(data) &&
    tipoRegistrazione(r) === 'lavoro' &&
    r.ora_inizio && r.ora_fine &&
    String(r.id) !== String(escludiId == null ? '' : escludiId) &&
    !(oraFine <= r.ora_inizio || oraInizio >= r.ora_fine)
  ) || null;
}

// Conferma in-app (2026-fix10): niente confirm nativo, che in PWA/
// automazioni può essere annullato in silenzio facendo sembrare
// rotti i cestini. Modale compatta, pulsanti grandi da telefono.
let _risolviConfermaInApp = null;
let _confermaConInput = false;
function confermaInApp(messaggio, etichettaConferma, opzioni) {
  opzioni = opzioni || {};
  return new Promise(resolve => {
    const modal = document.getElementById('modal-conferma');
    if (!modal) { resolve(opzioni.input ? null : false); return; }
    if (_risolviConfermaInApp) _risolviConfermaInApp(_confermaConInput ? null : false);
    _risolviConfermaInApp = resolve;
    _confermaConInput = !!opzioni.input;
    document.getElementById('conferma-testo').textContent = messaggio;
    const input = document.getElementById('conferma-input');
    if (input) {
      input.style.display = opzioni.input ? 'block' : 'none';
      input.value = opzioni.valoreIniziale == null ? '' : String(opzioni.valoreIniziale);
      input.placeholder = opzioni.placeholder || '';
      input.type = opzioni.tipoInput || 'text';
      if (opzioni.inputMode) input.setAttribute('inputmode', opzioni.inputMode); else input.removeAttribute('inputmode');
    }
    const btnOk = document.getElementById('conferma-ok');
    const btnAnnulla = document.getElementById('conferma-annulla');
    btnOk.textContent = etichettaConferma || t('conferma_elimina');
    btnOk.className = opzioni.pericolo === false ? 'btn-conferma-ok btn-conferma-salva' : 'btn-conferma-ok';
    btnAnnulla.textContent = opzioni.etichettaAnnulla || t('conferma_annulla');
    modal.classList.add('active');
    setTimeout(() => (opzioni.input && input ? input : btnAnnulla).focus(), 50);
  });
}
function inputInApp(messaggio, valoreIniziale, etichettaConferma, opzioni) {
  return confermaInApp(messaggio, etichettaConferma || t('conferma_salva'), Object.assign({}, opzioni || {}, { input: true, valoreIniziale: valoreIniziale, pericolo: false }));
}
function rispondiConfermaInApp(valore) {
  const input = document.getElementById('conferma-input');
  const risultato = _confermaConInput ? (valore ? (input ? input.value : '') : null) : !!valore;
  document.getElementById('modal-conferma')?.classList.remove('active');
  if (_risolviConfermaInApp) _risolviConfermaInApp(risultato);
  _risolviConfermaInApp = null;
  _confermaConInput = false;
}
function mostraAvviso(testo) {
  if (typeof mostraToastNotifica === 'function') mostraToastNotifica(String(testo || ''));
}
function mostraEsitoAzione(testo) {
  if (typeof mostraToastNotifica === 'function') mostraToastNotifica(testo);
}

// Messaggi di errore Auth chiari, nella lingua scelta (fallback italiano)
function messaggioErroreAuth(err) {
  const codice = err && err.code ? err.code : '';
  const messaggi = {
    'auth/invalid-credential': t('auth_errore_credenziali'),
    'auth/invalid-login-credentials': t('auth_errore_credenziali'),
    'auth/user-not-found': t('auth_errore_credenziali'),
    'auth/wrong-password': t('auth_errore_credenziali'),
    'auth/network-request-failed': t('auth_errore_rete'),
    'auth/too-many-requests': t('auth_errore_troppi_tentativi'),
    'auth/operation-not-allowed': t('auth_errore_non_abilitato'),
    'auth/weak-password': t('auth_errore_password_debole'),
    'auth/email-already-in-use': t('auth_errore_gia_migrato'),
    'auth/invalid-email': t('auth_errore_username'),
    'auth/requires-recent-login': t('auth_errore_rilogin'),
    'permission-denied': t('auth_errore_permessi'),
    'firestore/permission-denied': t('auth_errore_permessi')
  };
  return messaggi[codice] || (err && err.message ? err.message : t('auth_errore_generico'));
}

async function impostaPersistenzaAuth(ricordami) {
  // 2026-fix86: sessione SEMPRE persistente (LOCAL), con o senza
  // "Ricordami" (decisione di Adem, 15/12/2026): chi esce dall'app
  // — anche con Indietro dalla home — e poi rientra NON deve
  // rifare il login; la sessione si chiude solo con il Logout
  // esplicito. "Ricordami" resta per nome utente e password
  // custodita dal telefono, non per la durata della sessione.
  await auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL);
}

function profiloSenzaPassword(utente) {
  const profilo = { ...(utente || {}) };
  delete profilo.password;
  return profilo;
}

// Pulizia una tantum delle vecchie credenziali salvate in chiaro
// (versioni precedenti dell'app) e delle password eventualmente
// presenti nella cache locale dei dati.
function pulisciCredenzialiLegacyLocali() {
  try {
    localStorage.removeItem('ricordami_password');
    const saved = localStorage.getItem('datiLavoroV2');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && Array.isArray(parsed.utenti)) {
        let modificato = false;
        parsed.utenti.forEach(u => {
          if (u && 'password' in u) { delete u.password; modificato = true; }
        });
        if (modificato) localStorage.setItem('datiLavoroV2', JSON.stringify(parsed));
      }
    }
  } catch (e) { /* pulizia non bloccante */ }
}
pulisciCredenzialiLegacyLocali();

// ✅ Nuova sintassi Firebase v10 (rimuove l'avviso di deprecazione)
if (db) {
  db.settings({
    cacheSizeBytes: firebase.firestore.CACHE_SIZE_UNLIMITED,
    ignoreUndefinedProperties: true
  });
  // Persistenza offline Firestore (2026-fix79): profilo e dati
  // restano in IndexedDB sul telefono, così chi ha già fatto login
  // entra e legge i dati salvati anche senza internet; le scritture
  // fatte offline partono da sole al ritorno della rete. Errori
  // noti e non bloccanti: 'failed-precondition' (più schede senza
  // sincronizzazione) e 'unimplemented' (browser senza IndexedDB):
  // in quei casi l'app continua come prima, con la cache di avvio.
  try {
    db.enablePersistence({ synchronizeTabs: true })
      .catch(err => console.warn('⚠️ Persistenza offline non attiva:', err && err.code));
  } catch (e) { console.warn('⚠️ Persistenza offline non attiva:', e); }
}

// ============================================
// VARIABILI GLOBALI
// ============================================
let dati = {
  utenti: [],
  commesse: [],
  aziende: [{ id: 1, nome: 'MEC-ROY srls' }],
  registrazioni: [],
  richieste: [],
  notifiche: []
};
let utenteCorrente = null;
let prossimoId = 1;
let commessaCorrenteDettaglio = null;
let datiCaricati = false;
let _migrazioneDatiFatta = false;
// Avvio immediato da cache (2026-fix7): la main può comparire con
// profilo/dati dell'ultima sessione confermata mentre Auth e
// Firestore si aggiornano in sottofondo. La cache non contiene
// password né token FCM e viene cancellata al logout.
const CACHE_AVVIO_KEY = 'mecroy_cache_avvio_v1';
let _avvioDaCache = false;
let _sessioneConfermata = false;
let _datiFreschi = false;
let _ultimoErroreDati = null;
let _timerSalvaCacheAvvio = null;
let _caricaDatiInCorso = null;
let _ultimoTentativoDati = null; // {at, freschi} anti doppia lettura in serie
// Refresh visivamente fermo (2026-fix8): se i dati freschi sono
// identici alla cache non si ridisegna nulla; i listener realtime
// iniziali con gli stessi dati non devono far tremare i valori.
let _datiFreschiUgualiCache = false;
let _timerIndicatoreAggiornamento = null;
let _timerAggiornaUIRealtime = null;
let _ultimoHtmlCalendario = null;
let _ultimoHtmlCalendarioDettagliato = null;
let _chiaveScrollCalendario = null;
let _ultimoBadgeRichieste = null;
let _ultimoBadgeNotifiche = null;

function _valoreCanonico(valore) {
  if (valore === null || valore === undefined) return valore;
  if (typeof valore.toDate === 'function') return valore.toDate().toISOString();
  if (valore instanceof Date) return valore.toISOString();
  if (Array.isArray(valore)) return valore.map(_valoreCanonico);
  if (typeof valore === 'object') {
    const out = {};
    Object.keys(valore).sort().forEach(k => {
      // Token/password non sono valori visibili: una loro rotazione
      // non deve ridisegnare la schermata.
      if (k === 'password' || k === 'token_fcm' || k === 'tokens_fcm') return;
      if (valore[k] !== undefined) out[k] = _valoreCanonico(valore[k]);
    });
    return out;
  }
  return valore;
}
function _firmaCollezione(arr) {
  const elementi = (Array.isArray(arr) ? arr : []).map(_valoreCanonico);
  elementi.sort((a, b) => {
    const ka = String((a && (a.id ?? a.username ?? a.nome)) ?? '');
    const kb = String((b && (b.id ?? b.username ?? b.nome)) ?? '');
    return ka.localeCompare(kb, 'it', { numeric: true })
      || JSON.stringify(a).localeCompare(JSON.stringify(b));
  });
  return JSON.stringify(elementi);
}
function collezioniUguali(a, b) {
  return _firmaCollezione(a) === _firmaCollezione(b);
}
function datiUguali(a, b) {
  if (!a || !b) return false;
  return ['utenti', 'commesse', 'aziende', 'registrazioni', 'richieste', 'notifiche']
    .every(k => collezioniUguali(a[k], b[k]));
}
function profiliVisibiliUguali(a, b) {
  if (!a || !b) return false;
  return JSON.stringify(_valoreCanonico(profiloPerCache(a)))
    === JSON.stringify(_valoreCanonico(profiloPerCache(b)));
}

// ✅ FIX #21: variabile foto dichiarata globalmente in cima
window._fotoNuovoDipendenteBase64 = null;
window._fotoModaleBase64 = null;
window._usernameModaleFoto = null;
window._idRichiestaProtocollo = null;
window._nmNumeriCorrenti = [];
window._nmHistoryState = 'commesse';
window._timerBenvenuto = null;

// Realtime
let _stoSalvando = false;
let _unsubscribeSnapshot = null;
let _unsubReg = null;
let _unsubRich = null;
let _unsubNot = null;
let _unsubUt = null;

// Filtri
let filtriCommessa = { dataInizio: '', dataFine: '', ricerca: '', dipendenti: [] };
let dipendenteCorrenteDettaglio = null;
let filtriDipendente = {
  vista: 'mese',
  giorno: '',
  mese: new Date().getMonth() + 1,
  anno: new Date().getFullYear()
};

// Numeri Mancanti
const NM_CARTELLE_LABEL = {
  filo: 'FILO',
  cavo: 'CAVO',
  adesive: 'ADESIVE',
  targhette: 'TARGHETTE GIALLE',
  morsetti: 'MORSETTI'
};
const NM_CARTELLE_COLONNE = {
  filo: 3, cavo: 2, adesive: 4, targhette: 6, morsetti: 6
};

let nmCommessaCorrente = null;
let nmCartellaCorrente = null;
let nmCommessaDaCancellare = null;
let nmCommesseCache = {};

function nmGetCollection() {
  return db.collection('numeri_mancanti_commesse');
}

// ============================================
// ✅ FIX #37: HELPER FIRESTORE PUNTUALI
// (unica fonte di verità: sottocollezioni)
// ============================================
function _dbFirestore() {
  return firebase.firestore();
}

// ─── REGISTRAZIONI ─────────────────────────
async function regAggiungi(reg) {
  const id = String(reg.id || (Date.now() * 1000 + Math.floor(Math.random() * 1000)));
  const doc = { ...reg, id };
  reg.id = id;
  await _dbFirestore().collection('registrazioni').doc(id).set(doc);
  return doc;
}
async function regAggiorna(id, datiNuovi) {
  await _dbFirestore().collection('registrazioni').doc(String(id)).update(datiNuovi);
}
async function regCancella(id) {
  await _dbFirestore().collection('registrazioni').doc(String(id)).delete();
}
function regAscolta(callback) {
  return _dbFirestore().collection('registrazioni').onSnapshot(snap => {
    const arr = [];
    snap.forEach(d => arr.push(normalizzaIdDoc(d.data())));
    callback(dedupPerId(arr));
  });
}

// ─── RICHIESTE ─────────────────────────────
async function richAggiungi(rich) {
  const id = String(rich.id || (Date.now() * 1000 + Math.floor(Math.random() * 1000)));
  const doc = { ...rich, id };
  rich.id = id;
  await _dbFirestore().collection('richieste').doc(id).set(doc);
  return doc;
}
async function richAggiorna(id, datiNuovi) {
  await _dbFirestore().collection('richieste').doc(String(id)).update(datiNuovi);
}
function richAscolta(callback) {
  return _dbFirestore().collection('richieste').onSnapshot(snap => {
    const arr = [];
    snap.forEach(d => arr.push(normalizzaIdDoc(d.data())));
    callback(dedupPerId(arr));
  });
}

// ─── NOTIFICHE ─────────────────────────────
async function notAggiungi(not) {
  const id = String(not.id || (Date.now() * 1000 + Math.floor(Math.random() * 1000)));
  const doc = { ...not, id };
  await _dbFirestore().collection('notifiche').doc(id).set(doc);
  return doc;
}
async function notAggiorna(id, datiNuovi) {
  await _dbFirestore().collection('notifiche').doc(String(id)).update(datiNuovi);
}
function notAscolta(callback) {
  return _dbFirestore().collection('notifiche').onSnapshot(snap => {
    const arr = [];
    snap.forEach(d => arr.push(normalizzaIdDoc(d.data())));
    callback(dedupPerId(arr));
  });
}

// ─── UTENTI ────────────────────────────────
async function utenteSalva(utente) {
  if (!utente.username) throw new Error('username mancante');
  // La password non va MAI salvata in Firestore: la gestisce Firebase Auth.
  await _dbFirestore().collection('utenti').doc(utente.username).set(profiloSenzaPassword(utente));
}
async function utenteAggiorna(username, datiNuovi) {
  const datiPuliti = { ...(datiNuovi || {}) };
  // Consenti solo la cancellazione esplicita del vecchio campo password
  // (FieldValue.delete), mai la scrittura di un valore.
  if ('password' in datiPuliti && typeof datiPuliti.password === 'string') delete datiPuliti.password;
  await _dbFirestore().collection('utenti').doc(username).update(datiPuliti);
}
async function utenteCancella(username) {
  await _dbFirestore().collection('utenti').doc(username).delete();
}
function utentiAscolta(callback) {
  return _dbFirestore().collection('utenti').onSnapshot(snap => {
    const arr = [];
    snap.forEach(d => arr.push(profiloDaDocumento(d)));
    callback(arr);
  });
}

// Converte un documento utente in profilo applicativo: mai la password
// in memoria/UI. Se il vecchio campo password è ancora presente e non
// c'è un account Auth collegato, l'utente è "da migrare".
function profiloDaDocumento(doc) {
  const datiDoc = doc.data() || {};
  const profilo = profiloSenzaPassword(datiDoc);
  if (!profilo.username) profilo.username = doc.id;
  if (datiDoc.password && !profilo.authUid) profilo.authMigrato = false;
  return profilo;
}

// ============================================
// MATCH ROBUSTO REGISTRAZIONI <-> DIPENDENTE
// Le registrazioni storiche possono avere utente_id con
// maiuscole/spazi/accenti diversi dallo username del profilo,
// oppure data in formati diversi (ISO con ora, DD/MM/YYYY,
// Timestamp Firestore). Il calendario non deve segnare
// "Assente" per un semplice mismatch di formato.
// ============================================
function chiaveUtente(valore) {
  return normalizzaUsername(valore == null ? '' : String(valore));
}
function registrazioneDiDipendente(r, dip) {
  if (!r || !dip) return false;
  const chiaviDip = [dip.username, dip.id, dip.authUid]
    .map(chiaveUtente).filter(Boolean);
  const chiaviReg = [r.utente_id, r.username, r.utente, r.dipendente_id, r.authUid]
    .map(chiaveUtente).filter(Boolean);
  return chiaviReg.some(k => chiaviDip.includes(k));
}
function dataISO(valore) {
  if (!valore) return '';
  if (typeof valore.toDate === 'function') valore = valore.toDate();
  if (valore instanceof Date) {
    return valore.getFullYear() + '-' + String(valore.getMonth()+1).padStart(2,'0') + '-' + String(valore.getDate()).padStart(2,'0');
  }
  if (typeof valore === 'object' && typeof valore.seconds === 'number') {
    return dataISO(new Date(valore.seconds * 1000));
  }
  const t = String(valore).trim();
  let m = t.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/);
  if (m) return m[1] + '-' + m[2].padStart(2,'0') + '-' + m[3].padStart(2,'0');
  m = t.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})/);
  if (m) return m[3] + '-' + m[2].padStart(2,'0') + '-' + m[1].padStart(2,'0');
  return t;
}
function tipoRegistrazione(r) {
  return String((r && r.tipo) || 'lavoro').trim().toLowerCase();
}
// Regola ore MEC-ROY (2026-fix76): niente minuti nei totali.
// Orario normale 08:00-12:00 e 13:00-17:00: senza flag
// Straordinario, i minuti fuori da queste fasce non contano
// (08:00-12:01 e 13:00-17:01 = 4 ore). Con flag Straordinario
// si contano solo mezz'ore intere, con tolleranza di 3 minuti:
// da 27 minuti oltre l'orario normale conta gia' mezz'ora
// (13:00-17:26 = 4 ore; 13:00-17:27 = 4,5 ore).
function minutiOrario(valore) {
  const parti = String(valore || '').split(':').map(Number);
  if (!Number.isFinite(parti[0]) || !Number.isFinite(parti[1] || 0)) return null;
  return parti[0] * 60 + (parti[1] || 0);
}
// Regola Adem (16 dicembre 2026): NON si salvano ore nel futuro.
// Se la registrazione e' di OGGI, l'ora di FINE non puo' superare
// l'ora attuale del telefono (es. alle 09:40 puoi salvare 08:00-09:30,
// NON 08:00-12:00). Date passate: nessun blocco. Date future: blocco
// totale. Ritorna il messaggio di errore, o null se l'orario e' valido.
function erroreOrarioFuturo(data, oraFine, adesso) {
  const ora = (adesso instanceof Date) ? adesso : new Date();
  const oggiStr = ora.getFullYear() + '-' + String(ora.getMonth() + 1).padStart(2, '0') + '-' + String(ora.getDate()).padStart(2, '0');
  const dataStr = dataISO(data);
  if (!dataStr) return null;
  if (dataStr > oggiStr) return 'Non puoi registrare ore per una data futura.';
  if (dataStr === oggiStr) {
    const fineMin = minutiOrario(oraFine);
    const adessoMin = ora.getHours() * 60 + ora.getMinutes();
    if (fineMin !== null && fineMin > adessoMin) {
      const hh = String(ora.getHours()).padStart(2, '0');
      const mm = String(ora.getMinutes()).padStart(2, '0');
      return 'Non puoi salvare oltre l\'ora attuale: sono le ' + hh + ':' + mm + '. L\'ora di fine puo\' arrivare al massimo alle ' + hh + ':' + mm + '.';
    }
  }
  return null;
}
function arrotondaMezzOra(minuti) {
  if (!Number.isFinite(minuti) || minuti <= 0) return 0;
  return Math.floor((minuti + 3) / 30) / 2;
}
function calcolaOreLavoro(oraInizio, oraFine, straordinario) {
  const inizio = minutiOrario(oraInizio);
  const fine = minutiOrario(oraFine);
  if (inizio === null || fine === null || fine <= inizio) return 0;
  if (straordinario) return arrotondaMezzOra(fine - inizio);
  const fasceNormali = [[8 * 60, 12 * 60], [13 * 60, 17 * 60]];
  const minutiNormali = fasceNormali.reduce((totale, fascia) =>
    totale + Math.max(0, Math.min(fine, fascia[1]) - Math.max(inizio, fascia[0])), 0);
  // Lavoro interamente fuori dalle fasce normali (es. recupero
  // serale senza flag): resta conteggiato a mezz'ore, max 8.
  const minutiDaContare = minutiNormali > 0 ? minutiNormali : (fine - inizio);
  return Math.min(8, arrotondaMezzOra(minutiDaContare));
}
function isStraordinarioRegistrazione(r) {
  if (!r) return false;
  if (r.straordinario === true) return true;
  if (String(r.descrizione || '').toUpperCase().includes('STRAORDINARIO')) return true;
  // Registrazioni vecchie: prima del fix40 il flag veniva salvato
  // solo oltre 8 ore. Se le ore salvate superano quelle normali
  // ma rientrano nella durata a mezz'ore, il flag era attivo.
  if (tipoRegistrazione(r) !== 'lavoro' || !r.ora_inizio || !r.ora_fine) return false;
  const oreSalvate = Number(r.ore);
  if (!Number.isFinite(oreSalvate)) return false;
  return oreSalvate > calcolaOreLavoro(r.ora_inizio, r.ora_fine, false)
    && oreSalvate <= calcolaOreLavoro(r.ora_inizio, r.ora_fine, true) + 0.001;
}
function oreRegistrazione(r) {
  if (!r) return 0;
  if (tipoRegistrazione(r) === 'lavoro' && r.ora_inizio && r.ora_fine
      && !(r.ora_inizio === '00:00' && r.ora_fine === '00:00')) {
    return calcolaOreLavoro(r.ora_inizio, r.ora_fine, isStraordinarioRegistrazione(r));
  }
  if (typeof r.ore === 'number' && r.ore > 0) return r.ore;
  return 0;
}
// Registrazioni per il calendario: niente esclusione cieca di
// quelle con richiesta_id (possono essere le uniche ore del
// giorno); si deduplicano solo i doppioni veri stesso
// dipendente/giorno/tipo/orari, preferendo quella senza
// richiesta_id.
function registrazioniPerCalendario() {
  const viste = new Map();
  (dati.registrazioni || []).forEach(r => {
    const chiave = [
      chiaveUtente(r.utente_id || r.username || r.utente || r.dipendente_id || ''),
      dataISO(r.data), tipoRegistrazione(r),
      r.ora_inizio || '', r.ora_fine || ''
    ].join('|');
    const esistente = viste.get(chiave);
    if (!esistente || (esistente.richiesta_id && !r.richiesta_id)) viste.set(chiave, r);
  });
  return Array.from(viste.values());
}
function richiestaDiDipendente(r, dip) {
  return registrazioneDiDipendente(r, dip);
}
// Unisce eventuali array legacy di dati/main (backup pre-
// migrazione) con le collezioni, senza doppioni per id:
// se alcune ore esistono solo lì, tornano visibili.
function unisciLegacy(mainData, target = dati) {
  if (!mainData) return;
  const unisci = (destinazione, legacy) => {
    if (!Array.isArray(legacy)) return;
    const ids = new Set(destinazione.map(x => String(x && x.id)));
    legacy.forEach(x => {
      if (x && !ids.has(String(x.id))) { destinazione.push(normalizzaIdDoc(x)); ids.add(String(x.id)); }
    });
  };
  unisci(target.registrazioni, mainData.registrazioni);
  unisci(target.richieste, mainData.richieste);
  unisci(target.notifiche, mainData.notifiche);
  if (Array.isArray(mainData.utenti)) {
    const usernames = new Set(target.utenti.map(u => chiaveUtente(u.username)));
    mainData.utenti.forEach(u => {
      if (u && u.username && !usernames.has(chiaveUtente(u.username))) {
        target.utenti.push(profiloSenzaPassword(u));
        usernames.add(chiaveUtente(u.username));
      }
    });
  }
}

// ============================================
// CARICAMENTO / SALVATAGGIO DATI
// ============================================

// ✅ FIX #4: caricaDati legge correttamente le notifiche
// ✅ FIX #37: legge solo da sottocollezioni (niente array vecchi)
function caricaDati() {
  // Deduplica: ripristino sessione e entraInApp possono chiedere i
  // dati freschi insieme, una sola lettura in parallelo.
  if (_caricaDatiInCorso) return _caricaDatiInCorso;
  // Precarico e entraInApp arrivano a pochi ms di distanza: se un
  // tentativo è appena finito, riusane l'esito invece di rifare
  // un secondo giro di rete in serie.
  if (_ultimoTentativoDati && Date.now() - _ultimoTentativoDati.at < 10000) {
    return Promise.resolve(_ultimoTentativoDati.freschi);
  }
  _caricaDatiInCorso = caricaDatiInterna()
    .then(freschi => { _ultimoTentativoDati = { at: Date.now(), freschi }; return freschi; })
    .finally(() => { _caricaDatiInCorso = null; });
  return _caricaDatiInCorso;
}
async function caricaDatiInterna() {
  // Letture in parallelo e sostituzione atomica: i dati freschi
  // rimpiazzano la cache solo se TUTTE le letture riescono. Se una
  // fallisce, la cache resta visibile ma marcata come non aggiornata
  // (niente dati vecchi mascherati da nuovi, niente mezze collezioni
  // che creano doppioni o totali incoerenti).
  try {
    const db = _dbFirestore();
    const [mainSnap, regSnap, richSnap, notSnap, utSnap] = await Promise.all([
      db.collection('dati').doc('main').get(),
      db.collection('registrazioni').get(),
      db.collection('richieste').get(),
      db.collection('notifiche').get(),
      db.collection('utenti').get()
    ]);
    if (!mainSnap.exists) {
      throw Object.assign(new Error('dati/main non trovato'),
        { code: 'mecroy/dati-main-mancante' });
    }
    const mainData = mainSnap.data() || {};
    if (mainData.assistenteImpostazioni) {
      assistenteImpostazioni = Object.assign({}, ASSISTENTE_IMPOSTAZIONI_DEFAULT, mainData.assistenteImpostazioni);
    }
    const nuoviDati = {
      aziende: mainData.aziende || [{ id: 1, nome: 'MEC-ROY srls' }],
      commesse: mainData.commesse || [],
      registrazioni: [], richieste: [], notifiche: [], utenti: []
    };
    regSnap.forEach(d => nuoviDati.registrazioni.push(normalizzaIdDoc(d.data())));
    richSnap.forEach(d => nuoviDati.richieste.push(normalizzaIdDoc(d.data())));
    notSnap.forEach(d => nuoviDati.notifiche.push(normalizzaIdDoc(d.data())));
    utSnap.forEach(d => nuoviDati.utenti.push(profiloDaDocumento(d)));
    unisciLegacy(mainData, nuoviDati);
    nuoviDati.registrazioni = dedupPerId(nuoviDati.registrazioni);
    nuoviDati.richieste = dedupPerId(nuoviDati.richieste);
    nuoviDati.notifiche = dedupPerId(nuoviDati.notifiche);

    // Confronto prima della sostituzione: se è tutto identico a
    // quanto già a schermo (cache), entraInApp salta il re-render.
    _datiFreschiUgualiCache = datiCaricati && datiUguali(dati, nuoviDati);
    _migrazioneDatiFatta = mainData.migrazione_fatta === true;
    dati = nuoviDati;
    let maxId = 0;
    dati.registrazioni.forEach(r => { if (Number(r.id) > maxId) maxId = Number(r.id); });
    dati.richieste.forEach(r => { if (Number(r.id) > maxId) maxId = Number(r.id); });
    dati.notifiche.forEach(n => { if (Number(n.id) > maxId) maxId = Number(n.id); });
    prossimoId = maxId + 1;
    datiCaricati = true;
    _datiFreschi = true;
    _ultimoErroreDati = null;
    try {
      const copiaCache = { ...dati, utenti: (dati.utenti || []).map(u => profiloSenzaPassword(u)) };
      localStorage.setItem('datiLavoroV2', JSON.stringify(copiaCache));
    } catch (e) {}
    if (_sessioneConfermata && utenteCorrente) salvaCacheAvvio();
    return true;
  } catch (e) {
    console.warn('⚠️ Errore caricamento dati freschi:', e);
    _datiFreschiUgualiCache = false;
    _datiFreschi = false;
    _ultimoErroreDati = e;
    return false;
  }
}

// ✅ FIX #7: salvaDati imposta correttamente _stoSalvando
// ✅ FIX #37: salva solo aziende/commesse in dati/main
async function salvaDati() {
  _stoSalvando = true;
  try {
    const daSalvare = {
      aziende: dati.aziende || [],
      commesse: dati.commesse || []
    };
    // Se la vecchia migrazione è già stata fatta, rimuovi gli array
    // legacy da dati/main: contenevano anche le vecchie password.
    if (_migrazioneDatiFatta) {
      // Solo l'array utenti legacy va rimosso (conteneva le
      // vecchie password). Registrazioni/richieste/notifiche
      // legacy restano come backup: cancellarle potrebbe
      // distruggere ore presenti solo lì.
      daSalvare.utenti = firebase.firestore.FieldValue.delete();
    }
    await _dbFirestore().collection('dati').doc('main').set(daSalvare, { merge: true });
    try {
      const copiaCache = { ...dati, utenti: (dati.utenti || []).map(u => profiloSenzaPassword(u)) };
      localStorage.setItem('datiLavoroV2', JSON.stringify(copiaCache));
    } catch (e) {}
  } catch (err) {
    console.warn('⚠️ Errore salvataggio dati/main:', err);
  } finally {
    setTimeout(() => { _stoSalvando = false; }, 1500);
  }
}

// ============================================
// ASCOLTO REALTIME
// ✅ FIX #37: solo sottocollezioni + dati/main
// ============================================
function attivaAscoltoRealtime() {
  // Ferma i listener precedenti
  [_unsubscribeSnapshot, _unsubReg, _unsubRich, _unsubNot, _unsubUt].forEach(fn => {
    if (typeof fn === 'function') { try { fn(); } catch (e) {} }
  });

  console.log('🔄 Attivo ascolti realtime...');

  // 1. dati/main → aziende, commesse
  _unsubscribeSnapshot = _dbFirestore().collection('dati').doc('main').onSnapshot(snap => {
    if (!snap.exists || _stoSalvando) return;
    const remoto = snap.data();
    if (remoto.assistenteImpostazioni) {
      assistenteImpostazioni = Object.assign({}, ASSISTENTE_IMPOSTAZIONI_DEFAULT, remoto.assistenteImpostazioni);
    }
    const prima = {
      aziende: dati.aziende, commesse: dati.commesse,
      registrazioni: dati.registrazioni, richieste: dati.richieste,
      notifiche: dati.notifiche, utenti: dati.utenti
    };
    dati.aziende = remoto.aziende || dati.aziende || [];
    dati.commesse = remoto.commesse || dati.commesse || [];
    unisciLegacy(remoto);
    dati.registrazioni = dedupPerId(dati.registrazioni);
    dati.richieste = dedupPerId(dati.richieste);
    dati.notifiche = dedupPerId(dati.notifiche);
    // Snapshot iniziale identico ai dati già a schermo: niente UI.
    if (utenteCorrente && !datiUguali(prima, dati)) aggiornaUIDopoRealtime();
  });

  // 2. registrazioni
  _unsubReg = regAscolta(arr => {
    if (collezioniUguali(dati.registrazioni, arr)) return;
    dati.registrazioni = arr;
    if (utenteCorrente) aggiornaUIDopoRealtime();
  });

  // 3. richieste
  _unsubRich = richAscolta(arr => {
    if (collezioniUguali(dati.richieste, arr)) return;
    dati.richieste = arr;
    if (utenteCorrente) aggiornaUIDopoRealtime();
  });

  // 4. notifiche
  _unsubNot = notAscolta(arr => {
    const primaVolta = _notificheNote === null;
    if (primaVolta) _notificheNote = new Set(arr.map(n => String(n.id)));
    const uguali = collezioniUguali(dati.notifiche, arr);
    dati.notifiche = arr;
    if (uguali) { arr.forEach(n => _notificheNote.add(String(n.id))); return; }
    if (utenteCorrente) {
      aggiornaBadgeNotifiche();
      if (!primaVolta) {
        arr.filter(n => n.utente_id === utenteCorrente.username && !n.letto && !_notificheNote.has(String(n.id)))
          .forEach(n => mostraToastNotifica(n.messaggio || 'MEC-ROY'));
      }
    }
    arr.forEach(n => _notificheNote.add(String(n.id)));
  });

  // 5. utenti
  _unsubUt = utentiAscolta(arr => {
    if (collezioniUguali(dati.utenti, arr)) return;
    dati.utenti = arr;
    if (utenteCorrente) aggiornaUIDopoRealtime();
  });
}

function aggiornaUIDopoRealtime() {
  if (!utenteCorrente) return;
  // Più collezioni possono cambiare insieme: un solo re-render
  // silenzioso invece di 4-5 ridisegni in sequenza.
  clearTimeout(_timerAggiornaUIRealtime);
  _timerAggiornaUIRealtime = setTimeout(aggiornaUIDopoRealtimeInterna, 60);
}
function aggiornaUIDopoRealtimeInterna() {
  if (!utenteCorrente) return;
  pianificaSalvaCacheAvvio();
  aggiornaBadgeRichieste();
  aggiornaBadgeNotifiche();

  const panelAttivo = document.querySelector('.panel.active');
  if (!panelAttivo) return;
  const id = panelAttivo.id;

  if (id === 'panel-richieste' && utenteCorrente.ruolo === 'admin') caricaRichiesteAdmin();
  if (id === 'panel-registra') caricaRegistrazioniOggi();
  if (id === 'panel-richiedi') caricaRichiesteDipendente();
  if (id === 'panel-dipendenti' && utenteCorrente.ruolo === 'admin') caricaListaDipendenti();
  if (id === 'panel-commesse' && utenteCorrente.ruolo === 'admin') caricaListaCommesse();
  if (id === 'panel-calendario') caricaCalendario();
  if (id === 'panel-modifica') caricaRegistrazioniModifica();
}

// ============================================
// HELPER
// ============================================
function isWeekendOggi() {
  const giorno = new Date().getDay();
  return giorno === 0 || giorno === 6;
}

function isOltre20() {
  return new Date().getHours() >= 20;
}

// ✅ FIX #9: controlloSovrapposizioni completo
function controllaSovrapposizioni(username, data, ora_inizio, ora_fine, tipo) {
  const isRecupero = (tipo === 'recupero_ore');

  // 1. Controllo su registrazioni esistenti (lavoro)
  if (ora_inizio && ora_fine) {
    const oreEsistenti = dati.registrazioni.filter(r =>
      chiaveUtente(r.utente_id || r.username || '') === chiaveUtente(username) &&
      dataISO(r.data) === dataISO(data) &&
      tipoRegistrazione(r) === 'lavoro' &&
      r.ora_inizio && r.ora_fine &&
      !(ora_fine <= r.ora_inizio || ora_inizio >= r.ora_fine)
    );
    if (oreEsistenti.length > 0) {
      const r = oreEsistenti[0];
      return { tipo: 'ore', messaggio: messaggioSovrapposizione(data, r), esistente: r };
    }
  }

  // 2. Controllo su richieste pendenti/approvate
  const richiesteEsistenti = dati.richieste.filter(r => {
    if (r.utente_id !== username) return false;
    if (r.stato === 'rifiutata' || r.stato === 'annullata') return false;

    if (r.tipo === 'recupero_ore' && isRecupero) {
      return r.data === data &&
        r.ora_inizio && r.ora_fine &&
        ora_inizio && ora_fine &&
        !(ora_fine <= r.ora_inizio || ora_inizio >= r.ora_fine);
    }

    if (r.tipo !== 'recupero_ore') {
      if (data >= r.data_inizio && data <= r.data_fine) {
        return true;
      }
    }
    return false;
  });

  if (richiesteEsistenti.length > 0) {
    const r = richiesteEsistenti[0];
    const tipoLabel = r.tipo.replace('_', ' ');
    if (r.tipo === 'recupero_ore') {
      return {
        tipo: 'richiesta',
        messaggio: t('richiesta_sovrapposta').replace('{data}', r.data)
          .replace('{inizio}', r.ora_inizio).replace('{fine}', r.ora_fine)
      };
    }
    return {
      tipo: 'richiesta',
      messaggio: t('richiesta_esistente_periodo').replace('{tipo}', tipoLabel)
        .replace('{inizio}', r.data_inizio).replace('{fine}', r.data_fine)
    };
  }

  return null;
}

async function hashPassword(password, salt) {
  const data = new TextEncoder().encode(salt + ':' + password);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

// ============================================
// LOGIN CON FIREBASE AUTHENTICATION
// ============================================
// Flusso:
// 1. Prova l'accesso Firebase Auth (email sintetica dal nome utente).
// 2. Se l'account Auth non esiste ancora, verifica la vecchia
//    password salvata in Firestore (hash SHA-256 o testo in chiaro,
//    solo durante la transizione) e, se corretta, crea l'account
//    Auth con la password inserita e rimuove il campo password dal
//    profilo. Da quel momento la password vive solo in Firebase Auth.
// 3. Se l'account Auth esiste già con una password diversa, NON si
//    entra con la vecchia password: va usata quella nuova.
let _loginInCorso = false;
let _entrataInCorso = false;
let _bioVerificato = false;       // impronta già verificata in questa sessione
let _nmApertoSenzaLogin = false;  // Numeri Mancanti aperto dalla schermata di login
let _nmProfiloVerificato = null;  // profilo Auth verificato solo per azioni Numeri Mancanti (fix27)
let _nmVerificaProfiloInCorso = null;
let _risolviMigrazionePassword = null;

async function verificaPasswordLegacy(profilo, password) {
  if (!profilo || typeof profilo.password !== 'string' || !profilo.password) return false;
  if (/^[a-f0-9]{64}$/.test(profilo.password)) {
    const hashInserito = await hashPassword(password, profilo.username);
    return profilo.password === hashInserito;
  }
  return profilo.password === password;
}

function _errorePermessiTransitorio(err) {
  const codice = err && err.code ? err.code : '';
  return codice === 'permission-denied' || codice === 'firestore/permission-denied'
    || codice === 'unavailable' || codice === 'firestore/unavailable';
}
async function _conRetryPermessi(fn, tentativi = 4) {
  let ultimoErrore = null;
  for (let i = 0; i < tentativi; i++) {
    try { return await fn(); } catch (err) {
      ultimoErrore = err;
      if (!_errorePermessiTransitorio(err) || i === tentativi - 1) throw err;
      // Appena dopo signIn il token può non essere ancora propagato a
      // Firestore: forza refresh token e riprova con backoff breve.
      try { if (auth && auth.currentUser) await auth.currentUser.getIdToken(true); } catch (e) {}
      await new Promise(r => setTimeout(r, 350 * (i + 1)));
    }
  }
  throw ultimoErrore;
}
async function leggiProfilo(username) {
  const snap = await _dbFirestore().collection('utenti').doc(username).get();
  if (!snap.exists) return null;
  const datiDoc = snap.data() || {};
  return { ...datiDoc, username: datiDoc.username || snap.id };
}

async function leggiProfiloPerAuth(user, usernameHint, opzioni = {}) {
  if (usernameHint) {
    const profilo = await leggiProfilo(usernameHint);
    if (profilo && (!profilo.authUid || profilo.authUid === user.uid)) return profilo;
    // Nome utente digitato a mano: se il suo profilo è collegato a un
    // altro account Auth è un errore di credenziali. Nel ripristino
    // sessione invece l'hint può essere vecchio: si cerca per authUid.
    if (profilo && profilo.authUid && profilo.authUid !== user.uid && opzioni.strictHint) return profilo;
  }
  const snap = await _dbFirestore().collection('utenti')
    .where('authUid', '==', user.uid).limit(1).get();
  if (!snap.empty) {
    const doc = snap.docs[0];
    const datiDoc = doc.data() || {};
    return { ...datiDoc, username: datiDoc.username || doc.id };
  }
  if (user.displayName && user.displayName !== usernameHint) {
    return leggiProfilo(user.displayName);
  }
  return null;
}

// Collega il profilo all'account Auth e rimuove la vecchia password.
async function sincronizzaProfiloAuth(profilo, user) {
  if (profilo.authUid && profilo.authUid !== user.uid) {
    const err = new Error(t('auth_errore_credenziali'));
    err.code = 'auth/invalid-credential';
    throw err;
  }
  const aggiornamenti = {};
  if (profilo.authUid !== user.uid) aggiornamenti.authUid = user.uid;
  if (profilo.authEmail !== user.email) aggiornamenti.authEmail = user.email;
  if (!profilo.authMigrato) aggiornamenti.authMigrato = true;
  if ('password' in profilo) aggiornamenti.password = firebase.firestore.FieldValue.delete();
  if (Object.keys(aggiornamenti).length > 0) {
    await _dbFirestore().collection('utenti').doc(profilo.username).update(aggiornamenti);
  }
  const profiloPulito = profiloSenzaPassword(profilo);
  profiloPulito.authUid = user.uid;
  profiloPulito.authEmail = user.email;
  profiloPulito.authMigrato = true;
  return profiloPulito;
}

function salvaRicordami(username, attivo) {
  // Mai la password in localStorage: la sessione la mantiene Firebase
  // Auth (persistenza LOCAL). Qui salviamo solo il nome utente.
  localStorage.removeItem('ricordami_password');
  if (attivo) {
    localStorage.setItem('ricordami_username', username);
    localStorage.setItem('ricordami_attivo', 'true');
  } else {
    localStorage.removeItem('ricordami_username');
    localStorage.removeItem('ricordami_attivo');
    cancellaCacheAvvio();
  }
}

function mostraErroreLogin(messaggio) {
  const erroreDiv = document.getElementById('errore');
  if (erroreDiv) {
    erroreDiv.textContent = messaggio;
    erroreDiv.style.display = 'block';
  }
  const loginBox = document.querySelector('.login-box');
  if (loginBox) {
    loginBox.classList.remove('shake');
    void loginBox.offsetWidth;
    loginBox.classList.add('shake');
    setTimeout(() => loginBox.classList.remove('shake'), 550);
  }
}

// Modale per scegliere una nuova password (>= 6 caratteri, minimo
// Firebase Auth) quando la vecchia password è troppo corta per la
// migrazione. Restituisce la nuova password o null se annullato.
function chiediNuovaPasswordMigrazione() {
  return new Promise(resolve => {
    const modal = document.getElementById('modal-migrazione-password');
    if (!modal) { resolve(null); return; }
    _risolviMigrazionePassword = resolve;
    document.getElementById('mig-pwd-nuova').value = '';
    document.getElementById('mig-pwd-conferma').value = '';
    document.getElementById('mig-pwd-msg').innerHTML = '';
    modal.classList.add('active');
    setTimeout(() => document.getElementById('mig-pwd-nuova').focus(), 200);
  });
}
function confermaMigrazionePassword() {
  const nuova = document.getElementById('mig-pwd-nuova').value;
  const conferma = document.getElementById('mig-pwd-conferma').value;
  const msg = document.getElementById('mig-pwd-msg');
  if (!nuova || nuova.length < 6) {
    msg.innerHTML = '<div class="error">' + t('auth_errore_password_debole') + '</div>';
    return;
  }
  if (nuova !== conferma) {
    msg.innerHTML = '<div class="error">' + t('auth_errore_password_diverse') + '</div>';
    return;
  }
  document.getElementById('modal-migrazione-password').classList.remove('active');
  if (_risolviMigrazionePassword) _risolviMigrazionePassword(nuova);
  _risolviMigrazionePassword = null;
}
function annullaMigrazionePassword() {
  document.getElementById('modal-migrazione-password')?.classList.remove('active');
  if (_risolviMigrazionePassword) _risolviMigrazionePassword(null);
  _risolviMigrazionePassword = null;
}

// ── Cache di avvio immediato (2026-fix7) ─────────────────────────
// Solo profilo senza password/token e ultimi dati già visti da
// questo utente su questo telefono. Serve a mostrare subito la
// main al refresh; Auth e dati freschi arrivano in sottofondo e
// sostituiscono tutto. Cancellata al logout e se la sessione non
// risulta valida.
function profiloPerCache(utente) {
  const profilo = profiloSenzaPassword(utente);
  delete profilo.token_fcm;
  delete profilo.tokens_fcm;
  return profilo;
}
function datiPerCache() {
  return {
    utenti: (dati.utenti || []).map(u => profiloPerCache(u)),
    commesse: dati.commesse || [],
    aziende: dati.aziende || [{ id: 1, nome: 'MEC-ROY srls' }],
    registrazioni: dati.registrazioni || [],
    richieste: dati.richieste || [],
    notifiche: dati.notifiche || []
  };
}
function salvaCacheAvvio() {
  try {
    if (!_sessioneConfermata || !utenteCorrente || !utenteCorrente.username) return;
    if (localStorage.getItem('ricordami_attivo') !== 'true') return;
    localStorage.setItem(CACHE_AVVIO_KEY, JSON.stringify({
      username: utenteCorrente.username,
      profilo: profiloPerCache(utenteCorrente),
      dati: datiPerCache(),
      salvatoIl: Date.now()
    }));
  } catch (e) { /* cache piena/non disponibile: avvio normale */ }
}
function pianificaSalvaCacheAvvio() {
  if (!_sessioneConfermata || !utenteCorrente) return;
  clearTimeout(_timerSalvaCacheAvvio);
  _timerSalvaCacheAvvio = setTimeout(salvaCacheAvvio, 800);
}
function cancellaCacheAvvio() {
  try {
    localStorage.removeItem(CACHE_AVVIO_KEY);
    localStorage.removeItem('datiLavoroV2');
  } catch (e) {}
  _avvioDaCache = false;
}
function leggiCacheAvvio() {
  try {
    if (localStorage.getItem('ricordami_attivo') !== 'true') return null;
    const username = leggiSessione() || localStorage.getItem('ricordami_username');
    if (!username) return null;
    // Impronta attiva: mai main da cache prima dello sblocco.
    const bioUser = localStorage.getItem('bio_last_user');
    if (bioUser === username && localStorage.getItem(BIO_STORAGE_KEY + bioUser)) return null;
    const raw = localStorage.getItem(CACHE_AVVIO_KEY);
    if (!raw) return null;
    const cache = JSON.parse(raw);
    if (!cache || cache.username !== username || !cache.profilo
        || cache.profilo.username !== username
        || !['admin', 'dipendente'].includes(cache.profilo.ruolo)
        || !cache.dati) return null;
    if (!cache.salvatoIl || Date.now() - cache.salvatoIl > 30 * 24 * 60 * 60 * 1000) {
      cancellaCacheAvvio();
      return null;
    }
    const d = cache.dati;
    if (![d.utenti, d.commesse, d.aziende, d.registrazioni, d.richieste, d.notifiche]
        .every(Array.isArray)) return null;
    d.utenti = d.utenti.map(u => profiloPerCache(u));
    cache.profilo = profiloPerCache(cache.profilo);
    return cache;
  } catch (e) { return null; }
}
function mostraStatoAggiornamento(testo, errore = false) {
  const el = document.getElementById('stato-aggiornamento');
  if (!el) return;
  // Offline l'indicatore "dati salvati sul telefono" resta visibile:
  // una pulizia generica non deve nasconderlo (2026-fix79).
  if (!testo && _indicatoreOfflineAttivo && navigator.onLine === false) return;
  clearTimeout(_timerIndicatoreAggiornamento);
  _timerIndicatoreAggiornamento = null;
  if (!testo) {
    if (el.style.display !== 'none') el.style.display = 'none';
    if (el.textContent) el.textContent = '';
    return;
  }
  const mostra = () => {
    if (el.textContent !== testo) el.textContent = testo;
    el.classList.toggle('errore', !!errore);
    if (el.style.display !== 'block') el.style.display = 'block';
  };
  // Refresh normale: se i dati arrivano entro ~800ms l'indicatore
  // non compare nemmeno. Errori sempre immediati e chiari.
  if (!errore && testo.includes('Aggiornamento')) {
    _timerIndicatoreAggiornamento = setTimeout(mostra, 800);
  } else {
    mostra();
  }
}
// Indicatore offline discreto (2026-fix79): chi entra senza rete
// deve sapere che sta vedendo i dati salvati sul telefono, non dati
// aggiornati. Riusa la pillola di stato esistente; sparisce da solo
// quando la connessione torna.
let _indicatoreOfflineAttivo = false;
function aggiornaIndicatoreOffline() {
  document.documentElement.classList.toggle('offline-boot', navigator.onLine === false);
  const el = document.getElementById('stato-aggiornamento');
  if (!el) return;
  if (utenteCorrente && navigator.onLine === false) {
    _indicatoreOfflineAttivo = true;
    clearTimeout(_timerIndicatoreAggiornamento);
    _timerIndicatoreAggiornamento = null;
    el.classList.remove('errore');
    if (el.textContent !== '📴 Sei offline: dati salvati sul telefono') {
      el.textContent = '📴 Sei offline: dati salvati sul telefono';
    }
    if (el.style.display !== 'block') el.style.display = 'block';
  } else if (_indicatoreOfflineAttivo) {
    _indicatoreOfflineAttivo = false;
    mostraStatoAggiornamento(null);
  }
}
window.addEventListener('online', aggiornaIndicatoreOffline);
window.addEventListener('offline', aggiornaIndicatoreOffline);

function pannelloAttivo() {
  const panel = document.querySelector('.panel.active');
  return panel ? panel.id.replace('panel-', '') : null;
}
function _istantaneaStatoUI() {
  const valori = {};
  document.querySelectorAll('#main-page input[id], #main-page select[id], #main-page textarea[id]')
    .forEach(el => {
      if (el.type === 'password') return;
      valori[el.id] = { value: el.value, checked: !!el.checked };
    });
  const calScroll = document.querySelector('.cal-tabella-scroll');
  return {
    valori,
    scrollY: window.scrollY || 0,
    calScrollLeft: calScroll ? calScroll.scrollLeft : null
  };
}
function _ripristinaStatoUI(stato) {
  if (!stato) return;
  Object.entries(stato.valori || {}).forEach(([id, v]) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (el.tagName === 'SELECT') {
      if ([...el.options].some(o => o.value === v.value)) el.value = v.value;
    } else if (el.type === 'checkbox' || el.type === 'radio') {
      el.checked = v.checked;
    } else if (el.value !== v.value) {
      el.value = v.value;
    }
  });
  const calScroll = document.querySelector('.cal-tabella-scroll');
  if (calScroll && stato.calScrollLeft !== null) calScroll.scrollLeft = stato.calScrollLeft;
  if (window.scrollY !== stato.scrollY) window.scrollTo(0, stato.scrollY);
}
function configuraEMostraMain(profilo, opzioni = {}) {
  const tabPrima = opzioni.preservaTab ? pannelloAttivo() : null;
  const statoUI = opzioni.preservaStato ? _istantaneaStatoUI() : null;
  const daLista = dati.utenti.find(u => u.username === profilo.username);
  utenteCorrente = { ...(daLista || {}), ...profiloSenzaPassword(profilo) };
  if (daLista) Object.assign(daLista, utenteCorrente);
  else dati.utenti.push(utenteCorrente);

  salvaSessione(utenteCorrente.username);
  caricaLinguaSalvata(utenteCorrente.username);
  _nmApertoSenzaLogin = false;
  _nmProfiloVerificato = utenteCorrente;
  const btnLogout = document.querySelector('.btn-logout');
  if (btnLogout) {
    const logoutHtml = '<i class="fas fa-sign-out-alt"></i> Logout';
    if (btnLogout.innerHTML !== logoutHtml) btnLogout.innerHTML = logoutHtml;
    btnLogout.onclick = logout;
  }
  const ruoloBadge = document.getElementById('user-ruolo');
  const ruoloTesto = utenteCorrente.ruolo === 'admin' ? t('dip_admin') : t('dip_dipendente');
  if (ruoloBadge.textContent !== ruoloTesto) ruoloBadge.textContent = ruoloTesto;
  const ruoloClasse = 'badge ' + utenteCorrente.ruolo;
  if (ruoloBadge.className !== ruoloClasse) ruoloBadge.className = ruoloClasse;

  aggiornaFotoHeader();
  // Pulsanti header decisi subito, non all'evento load: Attiva
  // notifiche/Diagnostica/Installa non compaiono dopo facendo
  // spostare Logout. Impronta già attiva: pulsante sincrono.
  if (typeof aggiornaPulsanteNotifiche === 'function') aggiornaPulsanteNotifiche();
  if (typeof aggiornaPulsantiInstalla === 'function') aggiornaPulsantiInstalla();
  try {
    const btnDisattiva = document.getElementById('btn-disattiva-impronta');
    if (btnDisattiva) {
      const bioAttiva = localStorage.getItem('bio_last_user') === utenteCorrente.username
        && !!localStorage.getItem('bio_credentials_' + utenteCorrente.username);
      btnDisattiva.style.display = bioAttiva ? 'flex' : 'none';
    }
  } catch (e) {}
  inizializzaAppPerUtente(utenteCorrente);
  applicaTraduzioni();
  renderCodaOffline();
  popolaTendinaLingua();
  configuraUIUtente(utenteCorrente);
  if (tabPrima && tabPrima !== pannelloAttivo()
      && document.getElementById('panel-' + tabPrima)) {
    showTab(tabPrima);
  }
  // Niente caricaCalendario extra qui: showTab('calendario') lo ha
  // già disegnato una volta; il secondo giro faceva tremare i valori.
  if (statoUI) {
    _ripristinaStatoUI(statoUI);
    if (pannelloAttivo() === 'calendario') caricaCalendario();
    _ripristinaStatoUI(statoUI);
  }

  const mostraMain = () => {
    document.documentElement.classList.remove('sessione-probabile');
    document.getElementById('login-page').style.display = 'none';
    document.getElementById('main-page').style.display = 'block';
    document.getElementById('errore').style.display = 'none';
  };
  const loginBox = document.querySelector('.login-box');
  if (opzioni.animazione && loginBox) {
    loginBox.classList.add('fade-out');
    setTimeout(() => { mostraMain(); loginBox.classList.remove('fade-out'); }, 220);
  } else {
    mostraMain();
  }
  return utenteCorrente;
}
// Main immediata da cache, prima ancora che Auth risponda. Resta
// "provvisoria" finché ripristinaSessioneAuth conferma la sessione:
// se non è valida, cache cancellata e login pulito.
function entraDaCacheAvvio() {
  if (utenteCorrente || _nmApertoSenzaLogin) return false;
  const cache = leggiCacheAvvio();
  if (!cache) return false;
  dati = cache.dati;
  let maxId = 0;
  dati.registrazioni.forEach(r => { if (Number(r.id) > maxId) maxId = Number(r.id); });
  dati.richieste.forEach(r => { if (Number(r.id) > maxId) maxId = Number(r.id); });
  dati.notifiche.forEach(n => { if (Number(n.id) > maxId) maxId = Number(n.id); });
  prossimoId = maxId + 1;
  datiCaricati = true;
  _datiFreschi = false;
  _avvioDaCache = true;
  _sessioneConfermata = false;
  configuraEMostraMain(cache.profilo);
  if (navigator.onLine === false) aggiornaIndicatoreOffline();
  else mostraStatoAggiornamento('↻ Aggiornamento…');
  return true;
}

// Ingresso nell'app dopo autenticazione riuscita (login manuale,
// ripristino sessione o impronta). I dati si caricano solo ora:
// con le regole Firestore chiuse, prima del login non sono leggibili.
async function entraInApp(profilo, opzioni = {}) {
  if (_entrataInCorso) return false;
  _entrataInCorso = true;
  try {
    const eraDaCache = _avvioDaCache;
    const profiloPrima = utenteCorrente;
    _sessioneConfermata = true;
    const freschi = await caricaDati();
    const invariato = eraDaCache && freschi && _datiFreschiUgualiCache
      && profiliVisibiliUguali(profiloPrima, profilo);
    if (invariato) {
      // Dati freschi identici alla cache già a schermo: nessun
      // re-render, nessun valore che trema. Aggiorna solo in
      // memoria eventuali campi non visibili (token esclusi da UI).
      utenteCorrente = { ...(utenteCorrente || {}), ...profiloSenzaPassword(profilo) };
      const daLista = dati.utenti.find(u => u.username === profilo.username);
      if (daLista) Object.assign(daLista, utenteCorrente);
      aggiornaBadgeRichieste();
      aggiornaBadgeNotifiche();
      ripristinaTabPerRuolo(utenteCorrente);
    } else {
      configuraEMostraMain(profilo, {
        animazione: opzioni.animazione && !eraDaCache,
        preservaTab: eraDaCache,
        preservaStato: eraDaCache
      });
    }
    attivaAscoltoRealtime();
    occhioEvento('login_ok', {});
    occhioSvuotaLocale();
    avviaRetryCodaOffline();
    _avvioDaCache = false;
    if (freschi) salvaCacheAvvio();
    if (navigator.onLine === false) {
      // Entrata offline riuscita: indicatore discreto, niente
      // allarme rosso: i dati sono quelli salvati sul telefono.
      aggiornaIndicatoreOffline();
    } else if (freschi) {
      mostraStatoAggiornamento(null);
    } else {
      // Dati non aggiornati: detto chiaramente, mai mascherati.
      mostraStatoAggiornamento('⚠️ Dati non aggiornati: controlla la connessione', true);
    }

    if (opzioni.benvenuto) mostraSchermataBenvenuto(utenteCorrente);

    if (opzioni.attivaImpronta && typeof bioSupportato === 'function' && bioSupportato()) {
      setTimeout(async () => {
        if (utenteCorrente && bioSupportato()) {
          const risultato = await attivaBiometrico(utenteCorrente.username);
          if (risultato.ok) {
            if (typeof aggiornaUILoginBiometrico === 'function') aggiornaUILoginBiometrico();
          } else {
            mostraAvviso('⚠️ ' + risultato.errore);
          }
        }
      }, 500);
    }
    return true;
  } finally {
    _entrataInCorso = false;
  }
}

// ── Password custodita dal TELEFONO, mai dall'app ──────────────────
// Con Ricordami attivo, dopo un login riuscito chiediamo al browser/
// sistema (Google Password Manager, portachiavi) di salvare la
// credenziale: al rientro dopo il Logout la ricompila lui, con lo
// sblocco del telefono. Nessuna password in localStorage.
async function salvaCredenzialeTelefono(username, password) {
  try {
    if (!window.PasswordCredential || !navigator.credentials
        || typeof navigator.credentials.store !== 'function') return;
    const cred = new PasswordCredential({ id: username, name: username, password });
    await navigator.credentials.store(cred);
  } catch (e) { /* fallback silenzioso: resta l'autofill del form */ }
}
async function compilaCredenzialeTelefono() {
  try {
    if (!navigator.credentials || typeof navigator.credentials.get !== 'function') return;
    if (localStorage.getItem('ricordami_attivo') !== 'true') return;
    const cred = await navigator.credentials.get({ password: true, mediation: 'optional' });
    if (cred && cred.id) {
      document.getElementById('username').value = cred.id;
      if (cred.password) document.getElementById('password').value = cred.password;
      document.getElementById('ricordami').checked = true;
    }
  } catch (e) { /* niente credenziale salvata: resta il nome precompilato */ }
}

function impostaPulsanteAccesso(caricamento) {
  const btn = document.querySelector('#login-form .btn-entra-login');
  if (!btn) return;
  if (caricamento) {
    if (!btn.dataset.htmlOriginale) btn.dataset.htmlOriginale = btn.innerHTML;
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    btn.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i> <span>Accesso…</span>';
  } else {
    btn.disabled = false;
    btn.removeAttribute('aria-busy');
    if (btn.dataset.htmlOriginale) btn.innerHTML = btn.dataset.htmlOriginale;
  }
}

async function login(event) {
  if (event) event.preventDefault();
  if (_loginInCorso) return;
  _loginInCorso = true;

  const erroreDiv = document.getElementById('errore');
  const username = document.getElementById('username').value.trim();
  const password = document.getElementById('password').value;
  const ricordami = document.getElementById('ricordami').checked;
  const checkboxAttiva = document.getElementById('attiva-impronta');
  const attivaImpronta = !!(checkboxAttiva && checkboxAttiva.checked);

  try {
    if (!username || !password) {
      mostraErroreLogin(t('auth_errore_credenziali'));
      return;
    }
    if (navigator.onLine === false) {
      // Il login con password richiede la rete (Auth verifica le
      // credenziali sul server). Chi ha già una sessione attiva non
      // passa di qui: rientra da solo all'apertura (2026-fix79).
      const maiEntrato = localStorage.getItem('ricordami_attivo') !== 'true'
        && !leggiSessione() && !leggiCacheAvvio();
      mostraErroreLogin(maiEntrato
        ? 'Senza internet: per il primo accesso serve la connessione'
        : '📴 Sei offline: il login con password richiede la connessione');
      return;
    }
    if (!auth) {
      mostraErroreLogin(t('auth_errore_non_abilitato'));
      return;
    }
    const email = emailSintetica(username);
    if (!email) {
      mostraErroreLogin(t('auth_errore_username'));
      return;
    }

    erroreDiv.style.display = 'none';
    impostaPulsanteAccesso(true);

    // Sessione sempre persistente sul dispositivo (2026-fix86:
    // LOCAL con o senza Ricordami; si esce solo con Logout).
    // Deve avvenire PRIMA del signIn; se fallisce non bloccare il
    // login (la persistenza di default di Firebase è comunque LOCAL).
    try {
      await impostaPersistenzaAuth(ricordami || attivaImpronta);
    } catch (e) { console.warn('⚠️ setPersistence:', e); }

    let credenziale = null;
    let erroreAuth = null;
    try {
      credenziale = await auth.signInWithEmailAndPassword(email, password);
    } catch (e) {
      erroreAuth = e;
      occhioEvento('login_errore', { _utente: username, motivo: (e && e.code) || 'errore' });
    }

    if (credenziale) {
      try { await credenziale.user.getIdToken(true); } catch (e) {}
      let profilo;
      try {
        profilo = await _conRetryPermessi(() =>
          leggiProfiloPerAuth(credenziale.user, username, { strictHint: true }));
      } catch (e) {
        // Mai signOut su permission-denied transitorio: sessione valida,
        // messaggio accurato e riprova senza distruggere Ricordami.
        mostraErroreLogin(_errorePermessiTransitorio(e)
          ? t('auth_errore_permessi') : messaggioErroreAuth(e));
        return;
      }
      if (!profilo || profilo.username !== username) {
        await auth.signOut().catch(() => {});
        mostraErroreLogin(t('auth_errore_credenziali'));
        return;
      }
      let profiloPulito;
      try {
        profiloPulito = await _conRetryPermessi(() =>
          sincronizzaProfiloAuth(profilo, credenziale.user));
      } catch (e) {
        if (!_errorePermessiTransitorio(e)) await auth.signOut().catch(() => {});
        mostraErroreLogin(messaggioErroreAuth(e));
        return;
      }
      _bioVerificato = true;
      salvaRicordami(username, ricordami || attivaImpronta);
      if (ricordami) await salvaCredenzialeTelefono(username, password);
      await entraInApp(profiloPulito, { benvenuto: true, animazione: true, attivaImpronta });
      return;
    }

    // Accesso Auth fallito: la migrazione dalla vecchia password è
    // consentita solo se l'account Auth potrebbe non esistere ancora
    // (o se Email/Password non è ancora stato abilitato in console).
    const codiciMigrazione = [
      'auth/user-not-found', 'auth/wrong-password',
      'auth/invalid-credential', 'auth/invalid-login-credentials',
      'auth/operation-not-allowed'
    ];
    if (!codiciMigrazione.includes(erroreAuth.code)) {
      mostraErroreLogin(messaggioErroreAuth(erroreAuth));
      return;
    }

    let profilo = null;
    try {
      profilo = await leggiProfilo(username);
    } catch (e) {
      // Con regole chiuse, senza login il profilo legacy non è
      // leggibile: se Auth ha rifiutato, quasi sempre è password
      // errata o account già migrato. Non spaventare con le regole.
      mostraErroreLogin(t('auth_errore_credenziali'));
      return;
    }
    if (!profilo || !(await verificaPasswordLegacy(profilo, password))) {
      mostraErroreLogin(t('auth_errore_credenziali'));
      return;
    }

    // Vecchia password corretta. Se Email/Password non è abilitato in
    // console Firebase, entra temporaneamente come prima e avvisa:
    // così l'app non si blocca se il codice viene pubblicato prima
    // dell'attivazione. La migrazione avverrà al primo login utile.
    const entraLegacyTemporaneo = async () => {
      _bioVerificato = true;
      salvaRicordami(username, ricordami || attivaImpronta);
      if (ricordami) await salvaCredenzialeTelefono(username, password);
      await entraInApp(profilo, { benvenuto: true, animazione: true, attivaImpronta });
      setTimeout(() => mostraAvviso('⚠️ ' + t('auth_errore_non_abilitato')), 800);
    };
    if (erroreAuth.code === 'auth/operation-not-allowed') {
      await entraLegacyTemporaneo();
      return;
    }

    let passwordAuth = password;
    if (passwordAuth.length < 6) {
      erroreDiv.style.display = 'none';
      passwordAuth = await chiediNuovaPasswordMigrazione();
      if (!passwordAuth) {
        mostraErroreLogin(t('auth_errore_password_debole'));
        return;
      }
    }

    try {
      credenziale = await auth.createUserWithEmailAndPassword(email, passwordAuth);
    } catch (e) {
      if (e.code === 'auth/operation-not-allowed') {
        await entraLegacyTemporaneo();
        return;
      }
      if (e.code === 'auth/email-already-in-use') {
        // L'account Auth esiste già con un'altra password: la vecchia
        // password non deve più far entrare.
        mostraErroreLogin(t('auth_errore_gia_migrato'));
        return;
      }
      mostraErroreLogin(messaggioErroreAuth(e));
      return;
    }

    try {
      await credenziale.user.updateProfile({ displayName: username });
    } catch (e) { console.warn('⚠️ displayName non impostato:', e); }

    const profiloPulito = await sincronizzaProfiloAuth(profilo, credenziale.user);
    console.log('🔐 Account migrato a Firebase Authentication:', username);
    _bioVerificato = true;
    salvaRicordami(username, ricordami || attivaImpronta);
    if (ricordami) await salvaCredenzialeTelefono(username, passwordAuth);
    await entraInApp(profiloPulito, { benvenuto: true, animazione: true, attivaImpronta });
  } catch (err) {
    console.error('❌ Errore login:', err);
    mostraErroreLogin(messaggioErroreAuth(err));
  } finally {
    impostaPulsanteAccesso(false);
    document.getElementById('password').value = '';
    _loginInCorso = false;
  }
}

// Visibilita tab per ruolo (2026-fix28). Numeri Mancanti dal login
// nasconde tutte le .tab, inclusi i pulsanti dentro GESTIONE e
// OPERATIVITA: senza ripristinarli, all'admin restavano solo
// Calendario/Numeri Mancanti. Questo helper e' idempotente e viene
// richiamato a ogni ingresso/showTab, cosi' le tab admin non spariscono
// a refresh o tornando da Numeri Mancanti.
function ripristinaTabPerRuolo(utente) {
  if (!utente) return;
  const isAdmin = utente.ruolo === 'admin';
  const set = (id, display) => { const el = document.getElementById(id); if (el) el.style.display = display; };
  set('tab-registra', isAdmin ? 'none' : 'inline-block');
  set('tab-richiedi', isAdmin ? 'none' : 'inline-block');
  set('dropdown-gestione', isAdmin ? 'inline-block' : 'none');
  set('dropdown-operativita', isAdmin ? 'inline-block' : 'none');
  document.querySelectorAll('#dropdown-gestione .dropdown-btn, #dropdown-operativita .dropdown-btn')
    .forEach(el => { el.style.display = 'inline-block'; });
  set('tab-calendario', 'inline-block');
  set('tab-numeri-mancanti', 'inline-block');
  // Pannello Assistente completo: SOLO admin, i dipendenti non lo vedono mai.
  set('tab-assistente', isAdmin ? 'inline-block' : 'none');
  // Tenda assistente ✦: per admin E dipendenti. Il
  // dipendente dalla tenda vede solo le proprie cose.
  set('assistente-tenda-linguetta', 'block');
}

// Estrae la logica di configurazione UI (usata anche dal login biometrico)
function configuraUIUtente(utente) {
  ripristinaTabPerRuolo(utente);
  if (utente.ruolo === 'admin') {
    document.getElementById('cal-filtro-dipendente').style.display = 'block';
    document.getElementById('btn-password').style.display = 'flex';
    document.getElementById('azienda-container').style.display = 'inline-block';
    document.getElementById('cal-vista-selector').style.display = 'flex';

    caricaSelectAziende();
    caricaSelectAziendeCommesse();
    caricaSelectDipendentiModifica();
    caricaSelectDipendentiCalendario();
    caricaRichiesteAdmin();
    caricaListaDipendenti();
    aggiornaBadgeRichieste();
    showTab('calendario');
  } else {
    document.getElementById('cal-filtro-dipendente').style.display = 'none';
    document.getElementById('btn-password').style.display = 'flex';
    document.getElementById('azienda-container').style.display = 'none';
    document.getElementById('cal-vista-selector').style.display = 'flex';
    showTab('registra');
  }

  document.getElementById('notifiche-container').style.display = 'inline-block';
  aggiornaBadgeNotifiche();
  caricaDarkMode();
}

// Inizializza date, select, listener comuni
function inizializzaAppPerUtente(utente) {
  const oggi = new Date().toISOString().split('T')[0];
  const dataReg = document.getElementById('data-reg');
  if (dataReg) {
    dataReg.value = oggi;
    dataReg.disabled = true;
    dataReg.style.backgroundColor = '#f0f0f0';
    dataReg.style.cursor = 'not-allowed';
  }

  const adesso = new Date();
  const calMese = document.getElementById('cal-mese');
  const calAnno = document.getElementById('cal-anno');
  if (calMese) calMese.value = adesso.getMonth() + 1;
  if (calAnno) calAnno.value = adesso.getFullYear();

  ['richiesta-data-inizio', 'richiesta-data-fine', 'modifica-data', 'recupero-data'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = oggi;
  });

  caricaSelectRecuperoCommesse();

  const tipoRichiesta = document.getElementById('tipo-richiesta');
  if (tipoRichiesta && !tipoRichiesta.dataset.listenerAggiunto) {
    tipoRichiesta.dataset.listenerAggiunto = 'true';
    tipoRichiesta.addEventListener('change', function () {
      const tipo = this.value;
      document.getElementById('gruppo-certificato').style.display = tipo === 'malattia' ? 'block' : 'none';
      document.getElementById('gruppo-recupero').style.display = tipo === 'recupero_ore' ? 'block' : 'none';
      document.getElementById('campi-standard').style.display = (tipo === 'recupero_ore') ? 'none' : 'block';
      const mostraOrari = (tipo === 'ferie' || tipo === 'permesso');
      document.getElementById('riga-orari-opzionali').style.display = mostraOrari ? 'flex' : 'none';
      document.getElementById('hint-orari-opzionali').style.display = mostraOrari ? 'block' : 'none';
    });
  }

  if (utente.ruolo === 'dipendente') {
    const oraInizio = document.getElementById('ora-inizio');
    if (oraInizio) {
      const ora = new Date();
      oraInizio.value = ora.getHours().toString().padStart(2, '0') + ':00';
    }
    const straord = document.getElementById('straordinario');
    if (straord && !straord.dataset.listenerAggiunto) {
      straord.dataset.listenerAggiunto = 'true';
      straord.addEventListener('change', function () {
        const oraInizio = document.getElementById('ora-inizio');
        if (this.checked) {
          oraInizio.disabled = false;
          oraInizio.style.backgroundColor = 'white';
          oraInizio.style.cursor = 'text';
          document.getElementById('info-registrazione').innerHTML = `
            <div class="info-msg" style="background:#ffebee;border-color:#d32f2f;color:#d32f2f;">
              ⏰ <strong>Modalità Straordinario attivata!</strong> Le ore oltre le 8 verranno segnate come straordinario.
            </div>`;
        } else {
          const inizioSalvato = oraInizio.value;
          const fineSalvata = document.getElementById('ora-fine').value;
          caricaUltimaRegistrazione();
          if (inizioSalvato) oraInizio.value = inizioSalvato;
          if (fineSalvata) document.getElementById('ora-fine').value = fineSalvata;
        }
      });
    }
    caricaUltimaRegistrazione();
    caricaRegistrazioniOggi(); // ⭐ AGGIUNGI QUESTA RIGA
        // ⭐ PROMEMORIA IN-APP: Controlla se ci sono giorni scorsi senza ore registrate
    setTimeout(() => {
      if (utenteCorrente.ruolo !== 'dipendente') return;
      
      const oggi = new Date();
      const ieri = new Date(oggi);
      ieri.setDate(oggi.getDate() - 1);
      const dataIeri = ieri.toISOString().split('T')[0];
      
      // Se ieri era domenica o sabato, non segnalare
      const giornoSettIeri = ieri.getDay();
      if (giornoSettIeri === 0 || giornoSettIeri === 6) return;

      // Controlla se ieri c'erano registrazioni
      const regIeri = dati.registrazioni.filter(r => 
        r.utente_id === utenteCorrente.username && 
        r.data === dataIeri && 
        r.tipo === 'lavoro'
      );

      // Controlla se ieri c'era una richiesta approvata (ferie/malattia)
      const richiestaApprovata = dati.richieste.find(r =>
        r.utente_id === utenteCorrente.username && 
        r.stato === 'approvata' &&
        r.data_inizio <= dataIeri && r.data_fine >= dataIeri
      );

      if (regIeri.length === 0 && !richiestaApprovata) {
        const infoDiv = document.getElementById('info-registrazione');
        if (infoDiv && !document.getElementById('avviso-ore-dimenticate')) {
          const avviso = document.createElement('div');
          avviso.id = 'avviso-ore-dimenticate';
          avviso.className = 'info-msg';
          avviso.style.cssText = 'background:#fff3cd; border-color:#ffc107; color:#856404; margin-bottom:15px; font-weight:bold;';
          avviso.innerHTML = `⚠️ <strong>Attenzione:</strong> Non hai registrato le ore di ieri! <br><small>Clicca su "Richiedi" -> "Recupero Ore" per segnalarle.</small>`;
          infoDiv.insertBefore(avviso, infoDiv.firstChild);
        }
      }
    }, 1500);
  }

  const menuC = document.getElementById('commesse-menu');
  const aggC = document.getElementById('commesse-aggiungi');
  const anaC = document.getElementById('commesse-analizza');
  if (menuC) menuC.style.display = 'block';
  if (aggC) aggC.style.display = 'none';
  if (anaC) anaC.style.display = 'none';

  caricaSelectCommesse();
  caricaListaCommesse();
  caricaRichiesteDipendente();

  setTimeout(() => {
    if (typeof chiediPermessoNotifiche === 'function') chiediPermessoNotifiche();
    if (typeof ascoltaRinnovoToken === 'function') ascoltaRinnovoToken();
  }, 1500);

  // Init smart time
  ['ora-inizio', 'ora-fine', 'recupero-ora-inizio', 'recupero-ora-fine',
    'richiesta-ora-inizio', 'richiesta-ora-fine'].forEach(id => {
    const el = document.getElementById(id);
    if (el && !el.dataset.smartTimeInit && typeof initSmartTime === 'function') {
      el.dataset.smartTimeInit = 'true';
      initSmartTime(el);
    }
  });
}

// ============================================
// SHOW TAB
// ============================================
function showTab(tab) {
  if (utenteCorrente) ripristinaTabPerRuolo(utenteCorrente);
  // L'Assistente è solo admin: un dipendente non può aprirlo in nessun modo.
  if (tab === 'assistente' && (!utenteCorrente || utenteCorrente.ruolo !== 'admin')) {
    tab = (utenteCorrente && utenteCorrente.ruolo === 'admin') ? 'calendario' : 'registra';
  }
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.dropdown-btn').forEach(b => b.classList.remove('active'));

  const tabButton = document.querySelector(`.tab[onclick="showTab('${tab}')"]`);
  if (tabButton) tabButton.classList.add('active');

  if (tab === 'dipendenti' || tab === 'commesse') {
    const btn = document.querySelector('#dropdown-gestione .dropdown-btn');
    if (btn) btn.classList.add('active');
  }
  if (tab === 'modifica' || tab === 'richieste') {
    const btn = document.querySelector('#dropdown-operativita .dropdown-btn');
    if (btn) btn.classList.add('active');
  }

  const panel = document.getElementById('panel-' + tab);
  if (panel) panel.classList.add('active');

  if (tab === 'modifica') caricaRegistrazioniModifica();
  if (tab === 'commesse') caricaListaCommesse();
  if (tab === 'dipendenti') caricaListaDipendenti();
  if (tab === 'richieste') { caricaRichiesteAdmin(); aggiornaBadgeRichieste(); }
  if (tab === 'richiedi') caricaRichiesteDipendente();
  if (tab === 'modelli3d') { caricaModelli3D(); }
  if (tab === 'assistente') { apriAssistente(); }
  occhioEvento('pagina', { tab: tab });
  if (tab === 'numeri-mancanti') {
    nmMostraSchermataCommesse();
    nmCommessaCorrente = null;
    nmCartellaCorrente = null;
    
    // ⭐ Mostriamo un messaggio di caricamento e diamo il tempo a Firebase di rispondere
    const divCommesse = document.getElementById('nm-lista-commesse');
    if (divCommesse) divCommesse.innerHTML = '<p class="text-muted">⏳ Caricamento commesse...</p>';
    
    // Ritardiamo leggermente la chiamata per essere sicuri che tutto sia pronto
    setTimeout(() => {
      nmCaricaListaCommesse();
    }, 300); // 300 millisecondi di attesa
  }

  if (tab === 'calendario') {
    const adesso = new Date();
    const meseSelect = document.getElementById('cal-mese');
    const annoInput = document.getElementById('cal-anno');
    // Imposta mese/anno correnti solo la prima volta: se
    // l'utente ha scelto un altro mese, non resettarlo.
    if (meseSelect && !meseSelect.dataset.impostato) {
      meseSelect.value = adesso.getMonth() + 1;
      meseSelect.dataset.impostato = '1';
    }
    if (annoInput && !annoInput.value) annoInput.value = adesso.getFullYear();
    caricaCalendario();
  }

  // 2026-fix86: registra la sezione per il tasto Indietro di
  // sistema (vedi gestore navigazione prima del FIX #11).
  _navNotaTab(tab);
}

// ============================================
// DARK MODE
// ============================================
function toggleDarkMode() {
  const container = document.getElementById('app-container');
  const body = document.body;
  container.classList.toggle('dark-mode');
  body.classList.toggle('dark-mode');
  const btn = document.getElementById('btn-darkmode');
  const isDark = container.classList.contains('dark-mode');
  document.documentElement.classList.toggle('tema-scuro', isDark);
  if (isDark) {
    btn.innerHTML = '<i class="fas fa-sun"></i>';
    localStorage.setItem('darkMode_' + (utenteCorrente?.username || 'default'), 'true');
  } else {
    btn.innerHTML = '<i class="fas fa-moon"></i>';
    localStorage.setItem('darkMode_' + (utenteCorrente?.username || 'default'), 'false');
  }
}
function caricaDarkMode() {
  if (!utenteCorrente) return;
  const saved = localStorage.getItem('darkMode_' + utenteCorrente.username);
  const isDark = saved === 'true';
  // Sincronizza anche la classe applicata prima del primo disegno:
  // se questo utente usa il tema chiaro, via il tema scuro ereditato.
  document.documentElement.classList.toggle('tema-scuro', isDark);
  document.getElementById('app-container').classList.toggle('dark-mode', isDark);
  document.body.classList.toggle('dark-mode', isDark);
  document.getElementById('btn-darkmode').innerHTML =
    isDark ? '<i class="fas fa-sun"></i>' : '<i class="fas fa-moon"></i>';
}

// ============================================
// AZIENDE
// ============================================
function caricaSelectAziende() {
  const select = document.getElementById('select-azienda');
  if (!select) return;
  const val = select.value;
  select.innerHTML = `<option value="0">${t('header_tutte')}</option>`;
  (dati.aziende || []).forEach(a => {
    select.innerHTML += `<option value="${a.id}">${a.nome}</option>`;
  });
  if (val) select.value = val;
}

function caricaSelectAziendeCommesse() {
  const select = document.getElementById('commessa-azienda');
  if (!select) return;
  select.innerHTML = '<option value="0">-- Seleziona Azienda --</option>';
  (dati.aziende || []).forEach(a => {
    select.innerHTML += `<option value="${a.id}">${a.nome}</option>`;
  });
}

function caricaSelectRecuperoCommesse() {
  const select = document.getElementById('recupero-commessa');
  if (!select) return;
  if (!dati || !Array.isArray(dati.commesse)) {
    setTimeout(caricaSelectRecuperoCommesse, 300);
    return;
  }
  select.innerHTML = '<option value="">-- Seleziona --</option>';
  dati.commesse.forEach(c => {
    select.innerHTML += `<option value="${c.id}">${nmEscapaHtml(nomeCommessaDisplay(c))}</option>`;
  });
}

function cambiaAzienda() {
  caricaCalendario();
  caricaListaDipendenti();
}

function apriModalAziende() {
  if (utenteCorrente?.ruolo !== 'admin') { mostraAvviso('Solo gli amministratori possono gestire le aziende'); return; }
  const modal = document.getElementById('modal-aziende');
  if (modal) { modal.classList.add('active'); caricaListaAziende(); }
}
function chiudiModalAziende() {
  document.getElementById('modal-aziende')?.classList.remove('active');
}
function aggiungiAzienda() {
  const nome = document.getElementById('azienda-nome').value.trim();
  const msg = document.getElementById('msg-azienda');
  if (!nome) { msg.innerHTML = '<div class="error">❌ Inserisci il nome dell\'azienda</div>'; return; }
  if (!dati.aziende) dati.aziende = [];
  const maxId = dati.aziende.reduce((max, a) => a.id > max ? a.id : max, 0);
  dati.aziende.push({ id: maxId + 1, nome });
  salvaDati();
  document.getElementById('azienda-nome').value = '';
  msg.innerHTML = '<div class="success">✅ Azienda aggiunta con successo!</div>';
  caricaListaAziende();
  caricaSelectAziende();
  caricaSelectAziendeCommesse();
}
function caricaListaAziende() {
  const div = document.getElementById('lista-aziende');
  if (!div) return;
  if (!dati.aziende || dati.aziende.length === 0) {
    div.innerHTML = '<p class="text-muted">Nessuna azienda</p>';
    return;
  }
  let html = '<div class="table-wrapper"><table><thead><tr><th>ID</th><th>Nome</th><th>Azioni</th></tr></thead><tbody>';
  dati.aziende.forEach(a => {
    const canDelete = dati.aziende.length > 1;
    html += `<tr><td>${a.id}</td><td><strong>${a.nome}</strong></td><td>${canDelete ? `<button class="btn-danger" onclick="eliminaAzienda(${a.id})"><i class="fas fa-trash"></i></button>` : '<span style="color:#999;font-size:0.8em;">(ultima)</span>'}</td></tr>`;
  });
  html += '</tbody></table></div>';
  div.innerHTML = html;
}
async function eliminaAzienda(id) {
  if (!(await confermaInApp('Eliminare questa azienda? Verranno eliminati anche i dipendenti associati.'))) return;
  const usernames = dati.utenti.filter(u => u.azienda_id === id).map(u => u.username);
  dati.utenti = dati.utenti.filter(u => u.azienda_id !== id);
  dati.registrazioni = dati.registrazioni.filter(r => !usernames.includes(r.utente_id));
  dati.richieste = dati.richieste.filter(r => !usernames.includes(r.utente_id));
  dati.notifiche = dati.notifiche.filter(n => !usernames.includes(n.utente_id));
  dati.aziende = dati.aziende.filter(a => a.id !== id);
  salvaDati();
  caricaListaAziende();
  caricaSelectAziende();
  caricaSelectAziendeCommesse();
  caricaListaDipendenti();
  mostraAvviso('🗑️ Azienda eliminata');
}

// ============================================
// ULTIMA REGISTRAZIONE
// ============================================
function caricaUltimaRegistrazione() {
  if (utenteCorrente?.ruolo === 'admin') return;

  const oraInizioEl = document.getElementById('ora-inizio');
  const oraFineEl = document.getElementById('ora-fine');
  const straordEl = document.getElementById('straordinario');
  const infoDiv = document.getElementById('info-registrazione');
  if (!oraInizioEl || !oraFineEl || !infoDiv) return;

  oraInizioEl.disabled = false;
  oraInizioEl.style.backgroundColor = 'white';

  if (isOltre20()) {
    infoDiv.innerHTML = `
      <div class="error" style="background:#ffebee;border-color:#d32f2f;color:#d32f2f;font-weight:bold;">
        ⛔ <strong>Ore 20:00 superate!</strong> Non è più possibile registrare ore per oggi.
        <br><small>Contatta l'amministratore per eventuali recuperi.</small>
      </div>`;
    oraInizioEl.disabled = true;
    oraFineEl.disabled = true;
    if (straordEl) straordEl.disabled = true;
    return;
  }

  const oggi = new Date().toISOString().split('T')[0];
  const oraCorrente = new Date();
  const oreCorrente = oraCorrente.getHours();
  const isPomeriggio = oreCorrente >= 13;

  const registrazioniOggi = dati.registrazioni.filter(r =>
    r.utente_id === utenteCorrente.username && r.data === oggi && r.tipo === 'lavoro'
  );

  if (straordEl && straordEl.checked) return;

  let ultima = null;
  if (registrazioniOggi.length > 0) {
    ultima = registrazioniOggi.reduce((max, r) => r.ora_fine > max.ora_fine ? r : max, registrazioniOggi[0]);
  }

  if (isPomeriggio) {
    oraInizioEl.disabled = false;
    oraInizioEl.style.backgroundColor = 'white';
    oraFineEl.disabled = false;
    oraFineEl.style.backgroundColor = 'white';

    if (ultima) {
      const h = parseInt(ultima.ora_fine.split(':')[0]);
      oraInizioEl.value = h < 13 ? '13:00' : ultima.ora_fine;
    } else {
      const oreOra = oreCorrente.toString().padStart(2, '0') + ':00';
      oraInizioEl.value = (oreCorrente <= 23) ? oreOra : '13:00';
    }

    const oraCorrenteMinuti = oraCorrente.getHours() * 60 + oraCorrente.getMinutes();
    const inizioMinuti = parseInt(oraInizioEl.value.split(':')[0]) * 60 + parseInt(oraInizioEl.value.split(':')[1] || 0);
    if (inizioMinuti > oraCorrenteMinuti) {
      oraInizioEl.value = oreCorrente.toString().padStart(2, '0') + ':00';
    }
    const hFine = (parseInt(oraInizioEl.value.split(':')[0]) + 1).toString().padStart(2, '0');
    oraFineEl.value = hFine + ':00';
    infoDiv.innerHTML = `<div class="info-msg" style="background:#fff3cd;border-color:#ffc107;color:#856404;">⏰ <strong>Pomeriggio</strong> - Ora inizio e fine sono modificabili.</div>`;
    return;
  }

  if (!ultima) {
    oraInizioEl.disabled = false;
    oraInizioEl.value = oreCorrente.toString().padStart(2, '0') + ':00';
    oraFineEl.disabled = false;
    const hFine = (parseInt(oraInizioEl.value.split(':')[0]) + 1).toString().padStart(2, '0');
    oraFineEl.value = hFine + ':00';
    infoDiv.innerHTML = `<div class="info-msg">⏱️ Prima registrazione - Inserisci gli orari.</div>`;
    return;
  }

  oraInizioEl.value = ultima.ora_fine;
  oraInizioEl.disabled = true;
  oraInizioEl.style.backgroundColor = '#f0f0f0';
  oraFineEl.disabled = false;
  oraFineEl.style.backgroundColor = 'white';
  const hFine = (parseInt(ultima.ora_fine.split(':')[0]) + 1).toString().padStart(2, '0');
  oraFineEl.value = hFine + ':00';
  infoDiv.innerHTML = `<div class="info-msg">⏱️ <strong>Ora inizio:</strong> ${ultima.ora_fine} (bloccata) - Puoi modificare l'ora fine.</div>`;
}

// ============================================
// SELECT COMMESSE
// ============================================
function caricaSelectCommesse() {
  const select = document.getElementById('commessa');
  if (!select) return;
  if (!dati || !Array.isArray(dati.utenti)) {
    setTimeout(caricaSelectCommesse, 300);
    return;
  }
  const valCorrente = select.value;
  select.innerHTML = `<option value="">${t('reg_commessa_ph')}</option>`;
  if (!dati.commesse || dati.commesse.length === 0) {
    select.innerHTML = `<option value="">${t('reg_commessa_nessuna')}</option>`;
    return;
  }
  dati.commesse.forEach(c => {
    select.innerHTML += `<option value="${c.id}">${nmEscapaHtml(nomeCommessaDisplay(c))}</option>`;
  });
  if (valCorrente) select.value = valCorrente;
}

// ============================================
// COMMESSE CRUD
// ============================================

// Commesse ore (2026-fix11): due caselle [PRIMO] -A- [SECONDO],
// sempre maiuscolo come Numeri Mancanti. Le registrazioni puntano a
// commessa_id, quindi rinominare non perde né sposta le ore.
function normalizzaParteCommessa(valore) {
  return String(valore == null ? '' : valore).trim().toUpperCase().replace(/\s+/g, '');
}
function codiceCommessaDaParti(primo, secondo) {
  return normalizzaParteCommessa(primo) + '-A-' + normalizzaParteCommessa(secondo);
}
function chiaveNomeCommessa(nome) {
  return String(nome == null ? '' : nome).trim().toUpperCase().replace(/\s+/g, ' ');
}
function nomeCommessaDisplay(commessa) {
  const nome = typeof commessa === 'string' ? commessa : (commessa && commessa.nome);
  return chiaveNomeCommessa(nome);
}
function dividiNomeCommessa(nome) {
  const pulito = chiaveNomeCommessa(nome);
  const m = pulito.match(/^(.+)-A-(.+)$/);
  if (m) return { primo: m[1].trim(), secondo: m[2].trim(), formatoStandard: true };
  return { primo: pulito, secondo: '', formatoStandard: false };
}
function validaPartiCommessa(primo, secondo) {
  const p1 = normalizzaParteCommessa(primo), p2 = normalizzaParteCommessa(secondo);
  if (!p1 || !p2) return { ok: false, errore: t('com_errore_parti') };
  if (!/^[A-Z0-9]+$/.test(p1) || !/^[A-Z0-9]+$/.test(p2)) return { ok: false, errore: t('com_errore_caratteri') };
  return { ok: true, primo: p1, secondo: p2, codice: codiceCommessaDaParti(p1, p2) };
}
function _maiuscoloInputCommessa(input, idAltro) {
  if (!input) return;
  let v = String(input.value || '');
  // Incolla codice completo nella prima casella: dividi su -A-
  const m = v.trim().match(/^(.+?)-a-(.+)$/i);
  if (m && idAltro) {
    const altro = document.getElementById(idAltro);
    if (altro && !altro.value.trim()) altro.value = normalizzaParteCommessa(m[2]);
    v = m[1];
  }
  const pos = input.selectionStart;
  input.value = v.toUpperCase().replace(/\s+/g, '');
  try { if (pos != null) input.setSelectionRange(pos, pos); } catch (e) {}
}
function aggiornaAnteprimaCommessa(input) {
  _maiuscoloInputCommessa(input, input && input.id === 'commessa-primo' ? 'commessa-secondo' : null);
  const primo = document.getElementById('commessa-primo');
  const secondo = document.getElementById('commessa-secondo');
  const anteprima = document.getElementById('commessa-anteprima');
  if (!primo || !secondo || !anteprima) return;
  const codice = codiceCommessaDaParti(primo.value || '____', secondo.value || '____');
  anteprima.textContent = t('com_anteprima').replace('{codice}', codice);
}
let _modificaCommessaId = null;
let _modificaCommessaLegacy = false;
function aggiornaAnteprimaModificaCommessa(input) {
  _maiuscoloInputCommessa(input, input && input.id === 'modcomm-primo' ? 'modcomm-secondo' : null);
  const primo = document.getElementById('modcomm-primo');
  const secondo = document.getElementById('modcomm-secondo');
  const anteprima = document.getElementById('modcomm-anteprima');
  if (!primo || !secondo || !anteprima) return;
  const codice = secondo.value.trim()
    ? codiceCommessaDaParti(primo.value || '____', secondo.value)
    : chiaveNomeCommessa(primo.value || '____');
  anteprima.textContent = t('com_anteprima').replace('{codice}', codice);
}
function _doppioneCommessa(nome, escludiId) {
  return (dati.commesse || []).find(c =>
    String(c.id) !== String(escludiId == null ? '' : escludiId) &&
    chiaveNomeCommessa(c.nome) === chiaveNomeCommessa(nome)) || null;
}

function aggiungiCommessa() {
  const primoEl = document.getElementById('commessa-primo');
  const secondoEl = document.getElementById('commessa-secondo');
  const azienda_id = parseInt(document.getElementById('commessa-azienda').value);
  const msg = document.getElementById('msg-commessa');
  const valida = validaPartiCommessa(primoEl && primoEl.value, secondoEl && secondoEl.value);
  if (!valida.ok) { msg.innerHTML = '<div class="error">❌ ' + nmEscapaHtml(valida.errore) + '</div>'; return; }
  if (!azienda_id || azienda_id === 0) { msg.innerHTML = '<div class="error">Seleziona un\'azienda</div>'; return; }
  const nome = valida.codice;
  const esistente = _doppioneCommessa(nome);
  if (esistente) { msg.innerHTML = '<div class="error">❌ ' + nmEscapaHtml(t('com_errore_doppione').replace('{nome}', nomeCommessaDisplay(esistente))) + '</div>'; return; }
  const maxId = dati.commesse.reduce((max, c) => c.id > max ? c.id : max, 0);
  dati.commesse.push({
    id: maxId + 1, nome, azienda_id, attivo: true,
    data_creazione: new Date().toISOString()
  });
  salvaDati();
  if (primoEl) primoEl.value = '';
  if (secondoEl) secondoEl.value = '';
  aggiornaAnteprimaCommessa();
  document.getElementById('commessa-azienda').value = '0';
  msg.innerHTML = '<div class="success">✅ Commessa aggiunta: ' + nmEscapaHtml(nome) + '</div>';
  caricaSelectCommesse();
  caricaListaCommesse();
  caricaSelectRecuperoCommesse();
}

function caricaListaCommesse() {
  const div = document.getElementById('lista-commesse');
  if (!div) return;
  if (!dati.commesse || dati.commesse.length === 0) {
    div.innerHTML = '<p class="text-muted">📭 Nessuna commessa creata</p>';
    return;
  }
  let html = '<div class="table-wrapper"><table><thead><tr>';
  html += `<th>${t('com_nome').replace(' *', '')}</th><th>${t('com_azienda').replace(' *', '')}</th><th>Azioni</th>`;
  html += '</tr></thead><tbody>';
  dati.commesse.forEach(c => {
    const azienda = dati.aziende.find(a => a.id === c.azienda_id);
    html += '<tr>';
    html += '<td><strong>' + nmEscapaHtml(nomeCommessaDisplay(c)) + '</strong></td>';
    html += '<td>' + (azienda ? azienda.nome : '-') + '</td>';
    html += '<td>';
    html += '<button class="btn-warning" onclick="apriModificaCommessa(' + c.id + ')" style="margin-right:5px;" title="Modifica"><i class="fas fa-edit"></i></button>';
    html += '<button class="btn-danger" onclick="eliminaCommessa(' + c.id + ')" title="Elimina"><i class="fas fa-trash"></i></button>';
    html += '</td></tr>';
  });
  html += '</tbody></table></div>';
  div.innerHTML = html;
}

function apriModificaCommessa(id) {
  const commessa = dati.commesse.find(c => String(c.id) === String(id));
  if (!commessa) { mostraAvviso('❌ Commessa non trovata'); return; }
  _modificaCommessaId = commessa.id;
  const parti = dividiNomeCommessa(commessa.nome);
  _modificaCommessaLegacy = !parti.formatoStandard;
  document.getElementById('modcomm-primo').value = parti.primo;
  document.getElementById('modcomm-secondo').value = parti.secondo;
  document.getElementById('modcomm-msg').innerHTML = '';
  const nota = document.getElementById('modcomm-nota');
  if (nota) { nota.textContent = _modificaCommessaLegacy ? t('com_formato_diverso') : ''; nota.style.display = _modificaCommessaLegacy ? 'block' : 'none'; }
  aggiornaAnteprimaModificaCommessa();
  document.getElementById('modal-modifica-commessa')?.classList.add('active');
  setTimeout(() => document.getElementById('modcomm-primo')?.focus(), 50);
}
function chiudiModificaCommessa() {
  document.getElementById('modal-modifica-commessa')?.classList.remove('active');
  _modificaCommessaId = null;
}
function salvaModificaCommessa() {
  const commessa = dati.commesse.find(c => String(c.id) === String(_modificaCommessaId));
  const msg = document.getElementById('modcomm-msg');
  if (!commessa) { if (msg) msg.innerHTML = '<div class="error">❌ Commessa non trovata</div>'; return; }
  const primo = document.getElementById('modcomm-primo').value;
  const secondo = document.getElementById('modcomm-secondo').value;
  let nome;
  if (_modificaCommessaLegacy && !secondo.trim()) {
    // Formato diverso (es. Union14 srls): non forzare -A-, salva solo
    // maiuscolo e mantieni il nome. Ore collegate via commessa_id.
    nome = chiaveNomeCommessa(primo);
    if (!nome) { msg.innerHTML = '<div class="error">❌ ' + nmEscapaHtml(t('com_errore_parti')) + '</div>'; return; }
  } else {
    const valida = validaPartiCommessa(primo, secondo);
    if (!valida.ok) { msg.innerHTML = '<div class="error">❌ ' + nmEscapaHtml(valida.errore) + '</div>'; return; }
    nome = valida.codice;
  }
  const doppione = _doppioneCommessa(nome, commessa.id);
  if (doppione) { msg.innerHTML = '<div class="error">❌ ' + nmEscapaHtml(t('com_errore_doppione').replace('{nome}', nomeCommessaDisplay(doppione))) + '</div>'; return; }
  commessa.nome = nome;
  salvaDati();
  chiudiModificaCommessa();
  caricaListaCommesse();
  caricaSelectCommesse();
  caricaSelectRecuperoCommesse();
  mostraAvviso('✅ ' + t('com_modificata').replace('{nome}', nome));
}

async function eliminaCommessa(id) {
  if (!(await confermaInApp('Eliminare questa commessa? Verranno eliminate anche tutte le ore registrate su di essa.'))) return;
  dati.commesse = dati.commesse.filter(c => c.id !== id);
  dati.registrazioni = dati.registrazioni.filter(r => r.commessa_id !== id);
  salvaDati();
  caricaListaCommesse();
  caricaSelectCommesse();
  caricaSelectRecuperoCommesse();
  mostraAvviso('🗑️ Commessa eliminata');
}

// ============================================
// CODA OFFLINE REGISTRAZIONI / RECUPERO (2026-fix13)
// Memoria locale durevole per username (localStorage: disponibile e
// sincrono su iPhone Safari/PWA e Android Chrome; niente password
// o token). Id client deterministico = id documento Firestore:
// un retry dopo timeout non crea doppioni.
// ============================================
const CODA_OFFLINE_KEY = 'mecroy_coda_offline_v1';
let _flushCodaInCorso = false;
let _timerCodaOffline = null;

function _codaLeggiTutte() {
  try {
    const raw = localStorage.getItem(CODA_OFFLINE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (e) { return {}; }
}
function _codaSalvaTutte(tutte) {
  try { localStorage.setItem(CODA_OFFLINE_KEY, JSON.stringify(tutte)); return true; }
  catch (e) { return false; }
}
function codaOfflineUtente(username) {
  const tutte = _codaLeggiTutte();
  const lista = tutte[chiaveUtente(username)] || [];
  return Array.isArray(lista) ? lista.filter(x => x && x.client_id && x.payload) : [];
}
function _codaScriviUtente(username, lista) {
  const tutte = _codaLeggiTutte();
  const chiave = chiaveUtente(username);
  if (lista.length) tutte[chiave] = lista; else delete tutte[chiave];
  return _codaSalvaTutte(tutte);
}
function nuovoClientIdOffline() {
  const rand = (window.crypto && crypto.getRandomValues)
    ? Array.from(crypto.getRandomValues(new Uint32Array(2))).map(n => n.toString(36)).join('')
    : Math.random().toString(36).slice(2, 12);
  return 'off-' + Date.now().toString(36) + '-' + rand;
}
function _erroreReteOffline(err) {
  const codice = String((err && err.code) || '').toLowerCase();
  const msg = String((err && err.message) || err || '').toLowerCase();
  return navigator.onLine === false
    || codice.includes('unavailable') || codice.includes('network')
    || codice.includes('deadline-exceeded') || codice === 'mecroy/timeout-rete'
    || msg.includes('network') || msg.includes('offline')
    || msg.includes('failed to fetch') || msg.includes('timeout');
}
function _conTimeoutRete(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(
      Object.assign(new Error('timeout rete'), { code: 'mecroy/timeout-rete' })), ms || 8000))
  ]);
}
function _sovrapponeOrari(aInizio, aFine, bInizio, bFine) {
  return !!(aInizio && aFine && bInizio && bFine && !(aFine <= bInizio || aInizio >= bFine));
}
function trovaSovrapposizioneCoda(username, data, oraInizio, oraFine) {
  const item = codaOfflineUtente(username).find(x => {
    const p = x.payload || {};
    const d = x.tipo === 'recupero' ? p.data : p.data;
    return dataISO(d) === dataISO(data)
      && _sovrapponeOrari(oraInizio, oraFine, p.ora_inizio, p.ora_fine);
  });
  return item ? item.payload : null;
}
function accodaOffline(tipo, payload) {
  const username = payload.utente_id;
  const lista = codaOfflineUtente(username);
  const clientId = String(payload.id || nuovoClientIdOffline());
  payload.id = clientId;
  payload.client_id = clientId;
  const esistente = lista.find(x => x.client_id === clientId);
  if (!esistente) {
    lista.push({
      client_id: clientId, tipo, username,
      payload: { ...payload },
      created_at: payload.creata_offline_at || new Date().toISOString(),
      attempts: 0, last_error: ''
    });
  }
  if (!_codaScriviUtente(username, lista)) return false;
  renderCodaOffline();
  registraBackgroundSyncCoda();
  return true;
}
async function registraBackgroundSyncCoda() {
  try {
    if (!('serviceWorker' in navigator)) return;
    const reg = await navigator.serviceWorker.ready;
    if (reg && reg.sync && typeof reg.sync.register === 'function') {
      await reg.sync.register('mecroy-coda-offline');
    }
  } catch (e) { /* iPhone/fallback: online + riapertura */ }
}
function renderCodaOffline() {
  const box = document.getElementById('coda-offline');
  if (!box) return;
  if (!utenteCorrente || utenteCorrente.ruolo === 'admin') { box.style.display = 'none'; box.innerHTML = ''; return; }
  const lista = codaOfflineUtente(utenteCorrente.username);
  // Le righe di oggi e il recupero si vedono già evidenziati nelle
  // liste sotto (Registrazioni di oggi / Le Mie Richieste): qui
  // resta il riepilogo con Riprova e il dettaglio solo per le
  // registrazioni di altri giorni, per non duplicare le righe.
  if (typeof caricaRegistrazioniOggi === 'function') caricaRegistrazioniOggi();
  if (typeof caricaRichiesteDipendente === 'function') caricaRichiesteDipendente();
  if (!lista.length) { box.style.display = 'none'; box.innerHTML = ''; return; }
  const esc = typeof nmEscapaHtml === 'function' ? nmEscapaHtml : (x => String(x == null ? '' : x));
  const oggi = dataISO(new Date());
  const dettaglio = lista.filter(item => item.tipo !== 'recupero'
    && dataISO((item.payload || {}).data) !== oggi);
  box.style.display = 'block';
  box.innerHTML =
    '<div class="coda-offline-head"><span>📴 ' + esc(t('coda_titolo').replace('{n}', lista.length)) + '</span>' +
    '<button type="button" class="btn-primary" onclick="flushCodaOffline(true)">' + esc(t('coda_riprova')) + '</button></div>' +
    dettaglio.map(item => {
      const p = item.payload || {};
      const commessa = dati.commesse.find(c => String(c.id) === String(p.commessa_id));
      const nome = commessa ? nomeCommessaDisplay(commessa) : '';
      return '<div class="coda-offline-item"><div><strong>' + esc(t('coda_registrazione')) + '</strong> ' +
        esc(dataISO(p.data)) + ' ' + esc(p.ora_inizio || '') + '–' + esc(p.ora_fine || '') +
        (nome ? '<small>' + esc(nome) + '</small>' : '') +
        '<span class="badge-coda-attesa">📴 ' + esc(t('coda_badge_attesa')) + '</span></div>' +
        '<button type="button" class="coda-offline-del" aria-label="' + esc(t('coda_cancella')) +
        '" onclick="cancellaDaCodaOffline(\'' + esc(item.client_id) + '\')">🗑️</button></div>';
    }).join('');
}
async function cancellaDaCodaOffline(clientId) {
  if (!utenteCorrente) return;
  if (!(await confermaInApp(t('coda_conferma_cancella')))) return;
  const lista = codaOfflineUtente(utenteCorrente.username)
    .filter(x => x.client_id !== clientId);
  _codaScriviUtente(utenteCorrente.username, lista);
  renderCodaOffline();
}
async function _inviaItemCoda(item) {
  const p = { ...item.payload, id: item.client_id, client_id: item.client_id };
  if (item.tipo === 'recupero') {
    const docSnap = await _conTimeoutRete(
      _dbFirestore().collection('richieste').doc(item.client_id).get(), 8000);
    if (docSnap.exists) return 'gia-presente';
    const snap = await _conTimeoutRete(_dbFirestore().collection('richieste')
      .where('utente_id', '==', p.utente_id).where('data', '==', p.data).get(), 8000);
    let conflitto = false;
    snap.forEach(d => {
      const r = d.data();
      if (r.tipo === 'recupero_ore' && ['pending', 'approvata'].includes(String(r.stato || '').toLowerCase())
          && _sovrapponeOrari(p.ora_inizio, p.ora_fine, r.ora_inizio, r.ora_fine)) conflitto = true;
    });
    if (conflitto) return 'conflitto';
    await _conTimeoutRete(richAggiungi(p), 10000);
    upsertPerId(dati.richieste, p);
    try { await inviaTriggerRichiesta(p); } catch (e) { /* richiesta salvata: trigger non blocca */ }
    return 'inviata';
  }
  const docSnap = await _conTimeoutRete(
    _dbFirestore().collection('registrazioni').doc(item.client_id).get(), 8000);
  if (docSnap.exists) return 'gia-presente';
  const snap = await _conTimeoutRete(_dbFirestore().collection('registrazioni')
    .where('utente_id', '==', p.utente_id).where('data', '==', p.data).get(), 8000);
  let conflitto = false;
  snap.forEach(d => {
    const r = d.data();
    if (tipoRegistrazione(r) === 'lavoro'
        && _sovrapponeOrari(p.ora_inizio, p.ora_fine, r.ora_inizio, r.ora_fine)) conflitto = true;
  });
  if (conflitto) return 'conflitto';
  await _conTimeoutRete(regAggiungi(p), 10000);
  upsertPerId(dati.registrazioni, p);
  return 'inviata';
}
async function flushCodaOffline(manuale) {
  if (_flushCodaInCorso || !utenteCorrente || utenteCorrente.ruolo === 'admin') return;
  if (!_sessioneConfermata || !(auth && auth.currentUser)) { renderCodaOffline(); return; }
  const username = utenteCorrente.username;
  let lista = codaOfflineUtente(username);
  renderCodaOffline();
  if (!lista.length) return;
  if (navigator.onLine === false) {
    if (manuale) mostraAvviso(t('coda_errore'));
    return;
  }
  _flushCodaInCorso = true;
  let inviate = 0, giaPresenti = 0, conflitti = 0;
  try {
    for (const item of [...lista]) {
      if (!utenteCorrente || chiaveUtente(utenteCorrente.username) !== chiaveUtente(username)) break;
      try {
        const esito = await _inviaItemCoda(item);
        if (esito === 'conflitto') {
          conflitti++;
          lista = codaOfflineUtente(username).map(x => x.client_id === item.client_id
            ? { ...x, attempts: (x.attempts || 0) + 1, last_error: 'sovrapposizione' } : x);
          _codaScriviUtente(username, lista);
        } else {
          if (esito === 'inviata') inviate++; else giaPresenti++;
          lista = codaOfflineUtente(username).filter(x => x.client_id !== item.client_id);
          _codaScriviUtente(username, lista);
        }
      } catch (err) {
        lista = codaOfflineUtente(username).map(x => x.client_id === item.client_id
          ? { ...x, attempts: (x.attempts || 0) + 1, last_error: String((err && err.code) || 'rete') } : x);
        _codaScriviUtente(username, lista);
        if (_erroreReteOffline(err)) break;
      }
      renderCodaOffline();
    }
  } finally {
    _flushCodaInCorso = false;
    renderCodaOffline();
  }
  if (typeof caricaRegistrazioniOggi === 'function') caricaRegistrazioniOggi();
  if (typeof caricaRichiesteDipendente === 'function') caricaRichiesteDipendente();
  if (inviate) {
    mostraAvviso(t('coda_inviata'));
    if (typeof aggiornaBadgeRichieste === 'function') aggiornaBadgeRichieste();
  }
  if (giaPresenti) mostraAvviso(t('coda_gia_presente'));
  if (conflitti || (manuale && !inviate && !giaPresenti && codaOfflineUtente(username).length)) {
    mostraAvviso(t('coda_errore'));
  }
}
function avviaRetryCodaOffline() {
  renderCodaOffline();
  flushCodaOffline(false);
  if (_timerCodaOffline) return;
  _timerCodaOffline = setInterval(() => {
    if (!document.hidden) flushCodaOffline(false);
  }, 60000);
}
window.addEventListener('online', () => flushCodaOffline(false));
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) flushCodaOffline(false);
});
if ('serviceWorker' in navigator && navigator.serviceWorker.addEventListener) {
  navigator.serviceWorker.addEventListener('message', event => {
    if (event.data && event.data.tipo === 'mecroy-coda-offline-sync') flushCodaOffline(false);
  });
}

// ============================================
// SALVA REGISTRAZIONE
// ✅ FIX #13: ID univoci (Date.now + random)
// ✅ FIX #37: scrittura puntuale su collezione
// ============================================
let _stoSalvandoReg = false;

async function salvaRegistrazione() {
  if (_stoSalvandoReg) return;
  if (utenteCorrente?.ruolo === 'admin') { mostraAvviso('Gli amministratori non possono registrare ore qui'); return; }

  if (isOltre20()) {
    document.getElementById('msg-registra').innerHTML = `
      <div class="error" style="background:#ffebee;border-color:#d32f2f;color:#d32f2f;font-weight:bold;">
        ⛔ <strong>Ore 20:00 superate!</strong> Non è più possibile registrare ore per oggi.
      </div>`;
    return;
  }

  const commessa_id = parseInt(document.getElementById('commessa').value);
  const data = document.getElementById('data-reg').value;
  const ora_inizio = document.getElementById('ora-inizio').value;
  const ora_fine = document.getElementById('ora-fine').value;
  const descrizione = document.getElementById('descrizione').value.trim();
  const straordinario = document.getElementById('straordinario').checked;
  const msg = document.getElementById('msg-registra');

  // Validazioni di base
  if (!commessa_id) { msg.innerHTML = '<div class="error">❌ Seleziona una commessa</div>'; return; }
  if (!data) { msg.innerHTML = '<div class="error">❌ Data non valida</div>'; return; }
  if (!ora_inizio) { msg.innerHTML = '<div class="error">❌ Inserisci l\'ora di inizio</div>'; return; }
  if (!ora_fine) { msg.innerHTML = '<div class="error">❌ Inserisci l\'ora di fine</div>'; return; }
  if (!descrizione) { msg.innerHTML = '<div class="error">❌ Inserisci una descrizione del lavoro svolto</div>'; return; }
  if (ora_inizio >= ora_fine) { msg.innerHTML = '<div class="error">L\'ora fine deve essere dopo l\'ora inizio</div>'; return; }

  // Validazione orario nel futuro (regola Adem 16/12/2026): per OGGI
  // l'ora di FINE non puo' superare l'ora attuale del telefono; date
  // future bloccate del tutto; date passate libere. Vale anche per la
  // coda offline: il controllo e' qui, prima dell'accodamento.
  const adesso = new Date();
  const erroreFuturo = erroreOrarioFuturo(data, ora_fine, adesso);
  if (erroreFuturo) {
    msg.innerHTML = '<div class="error">❌ ' + erroreFuturo + '</div>';
    return;
  }

  // Validazione ore mattutine dopo le 13
  if (!straordinario) {
    const isPomeriggio = adesso.getHours() >= 13;
    const oraInizioNum = parseInt(ora_inizio.split(':')[0]);
    if (isPomeriggio && oraInizioNum < 13) {
      msg.innerHTML = `<div class="error">❌ Non puoi segnare ore mattutine dopo le 13:00.<br><small>Se hai dimenticato di segnare le ore, usa <strong>"Richiedi Recupero Ore"</strong>.</small></div>`;
      return;
    }
  }

  // Controllo anti-sovrapposizione locale
  const esistente = trovaSovrapposizione(utenteCorrente.username, data, ora_inizio, ora_fine)
    || trovaSovrapposizioneCoda(utenteCorrente.username, data, ora_inizio, ora_fine);
  if (esistente) {
    msg.innerHTML = '<div class="error">❌ ' + messaggioSovrapposizione(data, esistente) + '</div>';
    return;
  }

  // Calcolo ore lavorate e straordinario (regola fix40)
  const oreNormali = calcolaOreLavoro(ora_inizio, ora_fine, false);
  const oreLavorate = calcolaOreLavoro(ora_inizio, ora_fine, straordinario);
  const isStraordinario = straordinario && oreLavorate > oreNormali;
  if (oreLavorate <= 0) {
    msg.innerHTML = '<div class="error">❌ Le ore si contano solo a mezz\'ore: servono almeno 27 minuti.</div>';
    return;
  }
  const minutiTotali = minutiOrario(ora_fine) - minutiOrario(ora_inizio);
  if (!straordinario && minutiTotali > 8 * 60) {
    msg.innerHTML = `
      <div class="success">✅ Registrazione salvata!</div>
      <div class="info-msg" style="background:#fff3cd;border-color:#ffc107;color:#856404;margin-top:10px;">
        ⚠️ Senza flag Straordinario contano solo le ore normali, massimo 8h.<br>
        <small>Per segnare straordinario, attiva il flag "Straordinario" prima di salvare.</small>
      </div>`;
  }

  const descrizioneFinale = descrizione + (isStraordinario ? ' (STRAORDINARIO)' : '');

  const nuovaReg = {
    id: nuovoClientIdOffline(),
    client_id: null,
    creata_offline_at: new Date().toISOString(),
    utente_id: utenteCorrente.username,
    commessa_id: commessa_id,
    data: data,
    ora_inizio: ora_inizio,
    ora_fine: ora_fine,
    descrizione: descrizioneFinale,
    tipo: 'lavoro',
    straordinario: isStraordinario,
    ore: oreLavorate
  };
  nuovaReg.client_id = nuovaReg.id;

  _stoSalvandoReg = true;
  try {
    if (navigator.onLine === false) {
      occhioEventoLocale('ore_in_coda', { data: data, inizio: ora_inizio, fine: ora_fine });
      if (!accodaOffline('registrazione', nuovaReg)) throw new Error('memoria locale non disponibile');
      msg.innerHTML = '<div class="info-msg">' + nmEscapaHtml(t('coda_salvata')) + '</div>';
      document.getElementById('ora-fine').value = '';
      document.getElementById('descrizione').value = '';
      document.getElementById('straordinario').checked = false;
      return;
    }
    // ✅ CONTROLLO ANTI-DOPPIONE SUL DATABASE
    const verificaSnap = await _conTimeoutRete(_dbFirestore().collection('registrazioni')
      .where('utente_id', '==', utenteCorrente.username)
      .where('data', '==', data)
      .where('ora_inizio', '==', ora_inizio)
      .where('ora_fine', '==', ora_fine)
      .where('commessa_id', '==', commessa_id)
      .where('descrizione', '==', descrizioneFinale)
      .get(), 8000);
      
    if (!verificaSnap.empty) {
      msg.innerHTML = '<div class="error">❌ ' + messaggioSovrapposizione(data, nuovaReg) + '</div>';
      _stoSalvandoReg = false;
      return;
    }

    await _conTimeoutRete(regAggiungi(nuovaReg), 10000);
    occhioEvento('ore_salvate', { data: data, inizio: ora_inizio, fine: ora_fine });
    upsertPerId(dati.registrazioni, nuovaReg);
    if (!msg.innerHTML.includes('arrotondate')) {
      msg.innerHTML = '<div class="success">✅ Registrazione salvata!</div>';
    }
    document.getElementById('ora-fine').value = '';
    document.getElementById('descrizione').value = '';
    document.getElementById('straordinario').checked = false;
    caricaUltimaRegistrazione();
    caricaRegistrazioniOggi();

  } catch (err) {
    console.error('❌ Errore salvataggio:', err);
    if (_erroreReteOffline(err) && (occhioEventoLocale('ore_in_coda', { data: data, inizio: ora_inizio, fine: ora_fine }), accodaOffline('registrazione', nuovaReg))) {
      msg.innerHTML = '<div class="info-msg">' + nmEscapaHtml(t('coda_salvata')) + '</div>';
      document.getElementById('ora-fine').value = '';
      document.getElementById('descrizione').value = '';
      document.getElementById('straordinario').checked = false;
    } else {
      msg.innerHTML = '<div class="error">❌ Errore: ' + nmEscapaHtml(err.message) + '</div>';
    }
  } finally {
    _stoSalvandoReg = false;
  }
}

// ============================================
// INVIA RICHIESTA
// ✅ FIX #13: ID univoci
// ✅ FIX #37: scrittura puntuale
// ============================================
async function inviaRichiesta() {
  if (utenteCorrente?.ruolo === 'admin') { mostraAvviso('Gli amministratori non possono fare richieste'); return; }

  const tipo = document.getElementById('tipo-richiesta').value;
  const msg = document.getElementById('msg-richiesta');

  try {
    if (tipo === 'recupero_ore') {
      const data = document.getElementById('recupero-data').value;
      const ora_inizio = document.getElementById('recupero-ora-inizio').value;
      const ora_fine = document.getElementById('recupero-ora-fine').value;
      const commessa_id = parseInt(document.getElementById('recupero-commessa').value) || null;
      const descrizione_lavoro = document.getElementById('recupero-motivo').value.trim();
      const motivazione = document.getElementById('recupero-motivazione').value.trim();

      if (!data || !ora_inizio || !ora_fine || !descrizione_lavoro || !motivazione) {
        msg.innerHTML = '<div class="error">Compila tutti i campi obbligatori</div>'; return;
      }
      // fix107 (ordine Adem 23/12/2026): la motivazione e' un testo libero
      // scritto dal dipendente; punti, caratteri a caso o testi troppo
      // corti NON sono accettati (niente bypass del campo obbligatorio).
      const lettereMotivazione = motivazione.replace(/[^a-zA-ZàèéìòùÀÈÉÌÒÙáéíóúÁÉÍÓÚ]/g, '');
      const compattaMotivazione = motivazione.replace(/\s+/g, '');
      const soloCarattereRipetuto = compattaMotivazione.length > 0 && /^(.)\1*$/.test(compattaMotivazione);
      if (motivazione.length < 10 || lettereMotivazione.length < 8 || soloCarattereRipetuto) {
        msg.innerHTML = '<div class="error">Scrivi la motivazione per intero: deve spiegare cosa è successo (punti o caratteri a caso non sono accettati)</div>'; return;
      }
      if (ora_inizio >= ora_fine) {
        msg.innerHTML = '<div class="error">L\'ora fine deve essere dopo l\'ora inizio</div>'; return;
      }
      const oggi = new Date().toISOString().split('T')[0];
      if (data > oggi) { msg.innerHTML = '<div class="error">Non puoi richiedere recupero per date future</div>'; return; }
      // Regola Adem 16/12/2026: anche nel Recupero, se la data e' OGGI
      // l'ora di fine non puo' superare l'ora attuale (controllo prima
      // dell'eventuale accodamento offline).
      const erroreFuturoRec = erroreOrarioFuturo(data, ora_fine, new Date());
      if (erroreFuturoRec) { msg.innerHTML = '<div class="error">❌ ' + erroreFuturoRec + '</div>'; return; }

      const sovrapposizione = controllaSovrapposizioni(utenteCorrente.username, data, ora_inizio, ora_fine, 'recupero_ore');
      if (sovrapposizione) { msg.innerHTML = '<div class="error">❌ ' + sovrapposizione.messaggio + '</div>'; return; }
      const inCoda = trovaSovrapposizioneCoda(utenteCorrente.username, data, ora_inizio, ora_fine);
      if (inCoda) { msg.innerHTML = '<div class="error">❌ ' + messaggioSovrapposizione(data, inCoda) + '</div>'; return; }

      const richiesta = {
        id: nuovoClientIdOffline(),
        client_id: null,
        creata_offline_at: new Date().toISOString(),
        utente_id: utenteCorrente.username,
        tipo, data, ora_inizio, ora_fine, commessa_id, descrizione_lavoro, motivazione,
        stato: 'pending',
        data_richiesta: new Date().toISOString()
      };
      richiesta.client_id = richiesta.id;

      if (navigator.onLine === false) {
        if (!accodaOffline('recupero', richiesta)) throw new Error('memoria locale non disponibile');
        msg.innerHTML = '<div class="info-msg">' + nmEscapaHtml(t('coda_salvata')) + '</div>';
        document.getElementById('recupero-data').value = '';
        document.getElementById('recupero-ora-inizio').value = '';
        document.getElementById('recupero-ora-fine').value = '';
        document.getElementById('recupero-motivo').value = '';
        document.getElementById('recupero-motivazione').value = '';
        return;
      }
      try {
        await _conTimeoutRete(richAggiungi(richiesta), 10000);
      } catch (err) {
        if (_erroreReteOffline(err) && accodaOffline('recupero', richiesta)) {
          msg.innerHTML = '<div class="info-msg">' + nmEscapaHtml(t('coda_salvata')) + '</div>';
          document.getElementById('recupero-data').value = '';
          document.getElementById('recupero-ora-inizio').value = '';
          document.getElementById('recupero-ora-fine').value = '';
          document.getElementById('recupero-motivo').value = '';
          document.getElementById('recupero-motivazione').value = '';
          return;
        }
        throw err;
      }
      upsertPerId(dati.richieste, richiesta);
      occhioEvento('richiesta_creata', { tipo_richiesta: tipo, data: data });
      await inviaTriggerRichiesta(richiesta);

      msg.innerHTML = '<div class="success">✅ Richiesta di recupero ore inviata! Attendi l\'approvazione.</div>';
      document.getElementById('recupero-data').value = '';
      document.getElementById('recupero-ora-inizio').value = '';
      document.getElementById('recupero-ora-fine').value = '';
      document.getElementById('recupero-motivo').value = '';
      document.getElementById('recupero-motivazione').value = '';
      aggiornaBadgeRichieste();
      caricaRichiesteDipendente();
      return;
    }

    // Ferie / permesso / malattia
    const data_inizio = document.getElementById('richiesta-data-inizio').value;
    const data_fine = document.getElementById('richiesta-data-fine').value;
    const note = document.getElementById('richiesta-note').value.trim();

    if (!data_inizio || !data_fine) { msg.innerHTML = '<div class="error">Inserisci le date</div>'; return; }
    if (data_inizio > data_fine) { msg.innerHTML = '<div class="error">La data inizio deve essere prima della data fine</div>'; return; }

    const ora_inizio_richiesta = document.getElementById('richiesta-ora-inizio').value.trim();
    const ora_fine_richiesta = document.getElementById('richiesta-ora-fine').value.trim();
    const oraInizioCheck = (ora_inizio_richiesta && ora_fine_richiesta) ? ora_inizio_richiesta : null;
    const oraFineCheck = (ora_inizio_richiesta && ora_fine_richiesta) ? ora_fine_richiesta : null;

    let dataCorrente = new Date(data_inizio);
    const dataFine = new Date(data_fine);
    const giorniDaControllare = [];
    while (dataCorrente <= dataFine) {
      giorniDaControllare.push(dataCorrente.toISOString().split('T')[0]);
      dataCorrente.setDate(dataCorrente.getDate() + 1);
    }

    for (const giorno of giorniDaControllare) {
      const sovr = controllaSovrapposizioni(utenteCorrente.username, giorno, oraInizioCheck, oraFineCheck, tipo);
      if (sovr) { msg.innerHTML = '<div class="error">❌ ' + sovr.messaggio + '</div>'; return; }
    }

    let protocollo = '';
    if (tipo === 'malattia') {
      protocollo = nmLeggiProtocollo();
      if (protocollo.length !== 9 || !/^\d{9}$/.test(protocollo)) {
        msg.innerHTML = '<div class="error">❌ Inserisci tutte e 9 le cifre del protocollo</div>'; return;
      }
    }

    const richiesta = {
      id: Date.now() * 1000 + Math.floor(Math.random() * 1000),
      utente_id: utenteCorrente.username,
      tipo, data_inizio, data_fine, note,
      stato: 'pending',
      data_richiesta: new Date().toISOString()
    };
    if (tipo === 'malattia') richiesta.protocollo = protocollo;

    await richAggiungi(richiesta);
    upsertPerId(dati.richieste, richiesta);
    occhioEvento('richiesta_creata', { tipo_richiesta: tipo, data: data_inizio });
    await inviaTriggerRichiesta(richiesta);

    msg.innerHTML = '<div class="success">✅ Richiesta inviata! Attendi la risposta.</div>';
    document.getElementById('richiesta-note').value = '';
    if (tipo === 'malattia') nmSvuotaProtocollo();
    caricaRichiesteDipendente();
    aggiornaBadgeRichieste();
  } catch (err) {
    console.error('❌ Errore invio richiesta:', err);
    msg.innerHTML = '<div class="error">❌ Errore: ' + nmEscapaHtml(err.message) + '</div>';
  }
}

async function inviaTriggerRichiesta(richiesta) {
  if (isWeekendOggi()) { console.log('📵 Weekend: notifica push NON inviata'); return; }
  try {
    await _dbFirestore().collection('richieste_trigger').add({
      richiesta_id: richiesta.id,
      utente_id: richiesta.utente_id,
      tipo: richiesta.tipo,
      data: richiesta.data || null,
      ora_inizio: richiesta.ora_inizio || null,
      ora_fine: richiesta.ora_fine || null,
      data_inizio: richiesta.data_inizio || null,
      data_fine: richiesta.data_fine || null,
      commessa_id: richiesta.commessa_id || null,
      descrizione_lavoro: richiesta.descrizione_lavoro || null,
      motivazione: richiesta.motivazione || null,
      note: richiesta.note || null,
      creato_il: new Date().toISOString()
    });
    console.log('✅ Trigger richiesta inviato');
  } catch (err) {
    console.warn('⚠️ Errore trigger:', err);
  }
}

// ============================================
// LISTE RICHIESTE
// ============================================
function caricaRichiesteDipendente() {
  const div = document.getElementById('lista-richieste-dipendente');
  if (!div || !utenteCorrente) return;
  const richieste = (dati.richieste || []).filter(r =>
    chiaveUtente(r.utente_id || r.username || '') === chiaveUtente(utenteCorrente.username));
  // Recupero Ore ancora in coda offline: visibile qui, evidenziato
  // giallo, finché non viene inviato in rete. Se è già arrivato sul
  // server (stesso id) non si duplica.
  const idServer = new Set(richieste.map(r => String(r.id)));
  const inCoda = codaOfflineUtente(utenteCorrente.username)
    .filter(item => item.tipo === 'recupero' && !idServer.has(String(item.client_id)));
  if (richieste.length === 0 && inCoda.length === 0) {
    div.innerHTML = '<p class="text-muted">' + t('rich_mie') + ': 0</p>';
    return;
  }
  const esc = typeof nmEscapaHtml === 'function' ? nmEscapaHtml : (x => String(x == null ? '' : x));
  const emoji = { ferie: '🏖️', permesso: '📋', malattia: '🤒', recupero_ore: '⏰' };
  const statoMap = { pending: '⏳ In attesa', approvata: '✅ APPROVATA', rifiutata: '❌ RIFIUTATA', annullata: '⛔ ANNULLATA' };
  const statoColor = { pending: '#ffc107', approvata: '#28a745', rifiutata: '#dc3545', annullata: '#999' };

  let html = '<div class="table-wrapper"><table><thead><tr>';
  html += `<th>${t('rich_tipo')}</th><th>${t('mod_data')}</th><th>${t('rich_note')}</th><th>${esc(t('reg_stato'))}</th><th></th>`;
  html += '</tr></thead><tbody>';

  inCoda.forEach(item => {
    const p = item.payload || {};
    const commessa = (dati.commesse || []).find(c => String(c.id) === String(p.commessa_id));
    const nome = commessa ? nomeCommessaDisplay(commessa) : '';
    html += '<tr class="riga-coda-offline">';
    html += '<td>⏰ ' + esc(t('coda_recupero')) + '</td>';
    html += '<td>' + esc(dataISO(p.data)) + ' (' + esc(p.ora_inizio || '') + ' - ' + esc(p.ora_fine || '') + ')' +
      (nome ? '<br><small>' + esc(nome) + '</small>' : '') + '</td>';
    html += '<td>' + esc(p.descrizione_lavoro || p.descrizione || '-') + '</td>';
    html += '<td><span class="badge-coda-attesa">📴 ' + esc(t('coda_badge_attesa')) + '</span>' +
      '<button type="button" class="btn-primary btn-piccolo btn-coda-riprova" onclick="flushCodaOffline(true)">' +
      esc(t('coda_riprova')) + '</button></td>';
    html += '<td><button type="button" class="coda-offline-del" aria-label="' + esc(t('coda_cancella')) +
      '" onclick="cancellaDaCodaOffline(\'' + esc(item.client_id) + '\')">🗑️</button></td>';
    html += '</tr>';
  });

  richieste.forEach(r => {
    const colore = statoColor[r.stato] || '#666';
    let periodo = '';
    if (r.tipo === 'recupero_ore') {
      periodo = dataISO(r.data) + ' (' + (r.ora_inizio || '') + ' - ' + (r.ora_fine || '') + ')';
    } else {
      periodo = dataISO(r.data_inizio) + ' → ' + dataISO(r.data_fine);
    }
    if (r.tipo === 'malattia' && r.protocollo) {
      periodo += '<br><small style="color:#00695C;">📄 Protocollo: <strong>' + esc(r.protocollo) + '</strong></small>';
    }
    html += '<tr>';
    html += '<td>' + (emoji[r.tipo] || '📌') + ' ' + esc(String(r.tipo || '').replace('_', ' ')) + '</td>';
    html += '<td>' + periodo + '</td>';
    html += '<td>' + esc(r.tipo === 'recupero_ore' ? (r.descrizione_lavoro || '-') : (r.note || '-')) + (r.tipo === 'recupero_ore' && r.motivazione ? '<br><small>Motivazione: ' + esc(r.motivazione) + '</small>' : '') + '</td>';
    html += '<td style="font-weight:bold;color:' + colore + ';">' + esc(statoMap[r.stato] || r.stato || '') + (r.motivo_rifiuto ? '<br><small>' + esc(r.motivo_rifiuto) + '</small>' : '') + '</td>';
    html += '<td>' + (r.stato === 'pending' ? '<button class="btn-danger btn-piccolo" onclick="cancellaMiaRichiesta(\'' + esc(r.id) + '\')">' + t('rich_cancella') + '</button>' : '') + '</td>';
    html += '</tr>';
  });
  html += '</tbody></table></div>';
  if (div.innerHTML !== html) div.innerHTML = html;
}

function caricaRichiesteAdmin() {
  const div = document.getElementById('lista-richieste-admin');
  if (!div) return;
  const richieste = dati.richieste.filter(r => r.stato === 'pending');
  if (richieste.length === 0) {
    div.innerHTML = '<p class="text-muted">' + t('radm_nessuna') + '</p>';
    return;
  }
  const emoji = { ferie: '🏖️', permesso: '📋', malattia: '🤒', recupero_ore: '⏰' };
  let html = '';
  richieste.forEach(r => {
    const utente = dati.utenti.find(u => u.username === r.utente_id);
    const nome = utente ? utente.nome + ' ' + utente.cognome : r.utente_id;

    let dettagli = '';
    if (r.tipo === 'recupero_ore') {
      dettagli = `
        <small>Data: ${r.data} (${r.ora_inizio} - ${r.ora_fine})</small>
        <br><small>Lavoro svolto: ${r.descrizione_lavoro || 'N/D'}</small>
        <br><small>Motivazione: ${r.motivazione || 'N/D'}</small>
        ${r.commessa_id ? `<br><small>Commessa: ${dati.commesse.find(c => c.id === r.commessa_id)?.nome || '-'}</small>` : ''}`;
    } else {
      dettagli = `
        <small>Dal ${r.data_inizio} al ${r.data_fine}</small>
        ${r.note ? `<br><small>📝 ${r.note}</small>` : ''}
        ${r.tipo === 'malattia' && r.protocollo ? `<br><small style="color:#00695C;font-weight:bold;">📄 Protocollo: ${r.protocollo}</small>` : ''}`;
    }

    const labelApprova = r.tipo === 'malattia' ? 'Malattia' : 'Approva';
    const labelAnnulla = r.tipo === 'malattia' ? 'Annulla malattia' : 'Rifiuta';

    html += `<div class="richiesta-card ${r.stato}">
      <div class="info">
        <strong>${emoji[r.tipo] || '📌'} ${r.tipo.replace('_', ' ')} - ${nome}</strong>
        ${dettagli}
        <small style="display:block;color:#999;">Richiesto il: ${new Date(r.data_richiesta).toLocaleDateString('it-IT')}</small>
      </div>
      <div class="azioni">
        <div class="dropdown-richiesta">
          <button class="btn-azioni-richiesta" onclick="toggleTendinaRichiesta(event, '${r.id}')">
            <i class="fas fa-ellipsis-v"></i> Azioni <i class="fas fa-chevron-down" style="font-size:0.7em;"></i>
          </button>
          <div class="dropdown-richiesta-menu" id="dropdown-richiesta-${r.id}">
            <button class="dropdown-richiesta-item approva" onclick="approvaRichiesta('${r.id}')">✅ ${labelApprova}</button>
            <button class="dropdown-richiesta-item annulla" onclick="annullaRichiesta('${r.id}')">❌ ${labelAnnulla}</button>
          </div>
        </div>
      </div>
    </div>`;
  });
  div.innerHTML = html;
}

function aggiornaRichiesteManuale() {
  // Forza il ricaricamento della lista delle richieste per l'admin
  caricaRichiesteAdmin();
  aggiornaBadgeRichieste();
  mostraAvviso('✅ Richieste aggiornate!');
}

function toggleTendinaRichiesta(event, idRichiesta) {
  if (event) event.stopPropagation();
  const menu = document.getElementById('dropdown-richiesta-' + idRichiesta);
  if (!menu) return;
  document.querySelectorAll('.dropdown-richiesta-menu').forEach(m => {
    if (m.id !== 'dropdown-richiesta-' + idRichiesta) m.classList.remove('aperto');
  });
  menu.classList.toggle('aperto');
}

document.addEventListener('click', function (e) {
  if (!e.target.closest('.dropdown-richiesta')) {
    document.querySelectorAll('.dropdown-richiesta-menu').forEach(m => m.classList.remove('aperto'));
  }
});

// ============================================
// APPROVA RICHIESTA — CON TRANSAZIONE (FIX #5)
// ============================================
async function approvaRichiesta(id) {
  const richiesta = dati.richieste.find(r => String(r.id) === String(id));
  if (!richiesta) { mostraAvviso('❌ Richiesta non trovata'); return; }
  if (richiesta.stato !== 'pending') { mostraAvviso('⚠️ Questa richiesta è già stata processata.'); return; }

  // Controllo sovrapposizioni (FIX #9)
  if (richiesta.tipo === 'recupero_ore') {
    const sovr = controllaSovrapposizioni(
      richiesta.utente_id, richiesta.data,
      richiesta.ora_inizio, richiesta.ora_fine, 'recupero_ore'
    );
    // Escludi la richiesta stessa dal controllo
    if (sovr && sovr.tipo === 'richiesta') {
      // verifica se è proprio questa richiesta
      const conflitto = dati.richieste.find(r =>
        r.id !== richiesta.id &&
        r.utente_id === richiesta.utente_id &&
        r.tipo === 'recupero_ore' &&
        r.data === richiesta.data &&
        r.ora_inizio === richiesta.ora_inizio &&
        r.ora_fine === richiesta.ora_fine &&
        (r.stato === 'pending' || r.stato === 'approvata')
      );
      if (conflitto) { mostraAvviso('❌ ' + sovr.messaggio); return; }
    } else if (sovr) {
      mostraAvviso('❌ ' + sovr.messaggio);
      return;
    }
  }

  // Prepara nuove registrazioni
  const nuoveRegs = [];
  if (richiesta.tipo === 'recupero_ore') {
    const minutiRecupero = minutiOrario(richiesta.ora_fine) - minutiOrario(richiesta.ora_inizio);
    const oreLav = calcolaOreLavoro(richiesta.ora_inizio, richiesta.ora_fine, false);
    if (minutiRecupero <= 0 || minutiRecupero > 12 * 60 || oreLav <= 0) {
      mostraAvviso('❌ ERRORE DATI: Orario non valido.');
      return;
    }
    nuoveRegs.push({
      id: Date.now() * 1000 + Math.floor(Math.random() * 1000),
      utente_id: richiesta.utente_id,
      commessa_id: richiesta.commessa_id || null,
      data: richiesta.data,
      ora_inizio: richiesta.ora_inizio,
      ora_fine: richiesta.ora_fine,
      descrizione: richiesta.descrizione_lavoro || 'Recupero ore',
      tipo: 'lavoro',
      recupero: true,
      ore: oreLav
    });
  } else {
    nuoveRegs.push({
      id: Date.now() * 1000 + Math.floor(Math.random() * 1000),
      utente_id: richiesta.utente_id,
      commessa_id: null,
      data: richiesta.data_inizio,
      ora_inizio: '00:00',
      ora_fine: '00:00',
      descrizione: richiesta.tipo + ' (approvata)',
      tipo: richiesta.tipo,
      richiesta_id: richiesta.id
    });
    if (richiesta.data_inizio !== richiesta.data_fine) {
      let dc = new Date(richiesta.data_inizio);
      const df = new Date(richiesta.data_fine);
      while (dc < df) {
        dc.setDate(dc.getDate() + 1);
        nuoveRegs.push({
          id: Date.now() * 1000 + Math.floor(Math.random() * 1000) + nuoveRegs.length,
          utente_id: richiesta.utente_id,
          commessa_id: null,
          data: dc.toISOString().split('T')[0],
          ora_inizio: '00:00',
          ora_fine: '00:00',
          descrizione: richiesta.tipo + ' (approvata)',
          tipo: richiesta.tipo,
          richiesta_id: richiesta.id
        });
      }
    }
  }

  // ✅ TRANSAZIONE ATOMICA
  try {
    await _dbFirestore().runTransaction(async (transaction) => {
      const richRef = _dbFirestore().collection('richieste').doc(String(id));
      const richSnap = await transaction.get(richRef);
      if (!richSnap.exists) throw new Error('Richiesta non trovata nel DB');
      if (richSnap.data().stato !== 'pending') throw new Error('Richiesta già processata');

      transaction.update(richRef, { stato: 'approvata' });
      for (const reg of nuoveRegs) {
        const ref = _dbFirestore().collection('registrazioni').doc(String(reg.id));
        transaction.set(ref, reg);
      }
    });

    // Commit OK → aggiorna locale
    richiesta.stato = 'approvata';
    nuoveRegs.forEach(r => upsertPerId(dati.registrazioni, r));

    // Trigger push
    if (!isWeekendOggi()) {
      try {
        await _dbFirestore().collection('richieste_trigger').add({
          richiesta_id: richiesta.id,
          utente_id: richiesta.utente_id,
          tipo: richiesta.tipo,
          azione: 'approvata',
          data_inizio: richiesta.data_inizio || null,
          data_fine: richiesta.data_fine || null,
          data: richiesta.data || null,
          ora_inizio: richiesta.ora_inizio || null,
          ora_fine: richiesta.ora_fine || null,
          creato_il: new Date().toISOString()
        });
      } catch (err) { console.warn('Trigger:', err); }
    }

    // Notifica
    const emoji = { ferie: '🏖️', permesso: '📋', malattia: '🤒', recupero_ore: '⏰' };
    const msgNot = richiesta.tipo === 'recupero_ore'
      ? `✅ Le tue ore del ${richiesta.data} sono state APPROVATE!`
      : `${emoji[richiesta.tipo] || '📌'} Richiesta APPROVATA ✅`;
    await aggiungiNotifica(richiesta.utente_id, 'approvazione', msgNot, '#');

    caricaRichiesteAdmin();
    aggiornaBadgeRichieste();
    caricaRichiesteDipendente();
    aggiornaBadgeNotifiche();
    mostraAvviso('✅ Richiesta approvata!');
  } catch (err) {
    console.error('❌ Errore approvazione:', err);
    mostraAvviso('❌ Errore: ' + err.message);
  }
}

// ============================================
// ANNULLA RICHIESTA
// ============================================
async function cancellaMiaRichiesta(id) {
  const richiesta = dati.richieste.find(r => String(r.id) === String(id));
  if (!richiesta || richiesta.utente_id !== utenteCorrente.username || richiesta.stato !== 'pending') {
    mostraAvviso('❌ ' + t('rich_cancella_solo_attesa')); return;
  }
  if (!(await confermaInApp(t('rich_cancella_conferma')))) return;
  try {
    await _dbFirestore().collection('richieste').doc(String(id)).delete();
    dati.richieste = dati.richieste.filter(r => String(r.id) !== String(id));
    caricaRichiesteDipendente(); aggiornaBadgeRichieste();
    mostraAvviso('✅ ' + t('rich_cancellata'));
  } catch (err) { mostraAvviso('❌ Errore: ' + err.message); }
}

async function annullaRichiesta(id) {
  const richiesta = dati.richieste.find(r => String(r.id) === String(id));
  if (!richiesta) { mostraAvviso('❌ Richiesta non trovata'); return; }

  const eraApprovata = richiesta.stato === 'approvata';
  let motivoRifiuto = '';
  if (eraApprovata) {
    if (!(await confermaInApp('⚠️ Questa richiesta è GIÀ APPROVATA.\nAnnullandola verranno eliminate anche le registrazioni collegate.\nProcedere?'))) return;
  } else {
    const motivo = await inputInApp(t('rich_motivo_rifiuto'), '', t('rich_rifiuta'), { placeholder: t('rich_motivo_rifiuto_ph') });
    if (motivo === null) return;
    motivoRifiuto = motivo.trim();
  }

  try {
    // Se era approvata, cancella registrazioni collegate
    if (eraApprovata) {
      const daCancellare = [];
      if (richiesta.tipo !== 'recupero_ore') {
        dati.registrazioni.forEach(r => {
          if (r.richiesta_id === richiesta.id) daCancellare.push(r.id);
        });
      } else {
        dati.registrazioni.forEach(r => {
          if (r.utente_id === richiesta.utente_id &&
            r.data === richiesta.data &&
            r.tipo === 'lavoro' &&
            r.recupero === true &&
            r.ora_inizio === richiesta.ora_inizio &&
            r.ora_fine === richiesta.ora_fine) {
            daCancellare.push(r.id);
          }
        });
      }
      const BATCH = 500;
      for (let i = 0; i < daCancellare.length; i += BATCH) {
        const batch = _dbFirestore().batch();
        daCancellare.slice(i, i + BATCH).forEach(idReg =>
          batch.delete(_dbFirestore().collection('registrazioni').doc(String(idReg)))
        );
        await batch.commit();
      }
      dati.registrazioni = dati.registrazioni.filter(r => !daCancellare.includes(r.id));
    }

    // Stato → annullata
    const dataAnnullamento = new Date().toISOString();
    const nuovoStato = eraApprovata || richiesta.tipo === 'malattia' ? 'annullata' : 'rifiutata';
    const aggiornamento = { stato: nuovoStato, data_annullamento: dataAnnullamento };
    if (motivoRifiuto) aggiornamento.motivo_rifiuto = motivoRifiuto;
    await richAggiorna(id, aggiornamento);
    richiesta.stato = nuovoStato;
    richiesta.data_annullamento = dataAnnullamento;
    if (motivoRifiuto) richiesta.motivo_rifiuto = motivoRifiuto;

    // Notifica
    const emoji = { ferie: '🏖️', permesso: '📋', malattia: '🤒', recupero_ore: '⏰' };
    const tipoLabel = richiesta.tipo === 'recupero_ore' ? 'recupero ore' : richiesta.tipo;
    await aggiungiNotifica(
      richiesta.utente_id, 'annullamento',
      `${emoji[richiesta.tipo] || '📌'} La tua richiesta di ${tipoLabel} è stata ${nuovoStato === 'rifiutata' ? 'RIFIUTATA' : 'ANNULLATA'} ❌${motivoRifiuto ? ': ' + motivoRifiuto : ''}`, '#'
    );

    // Trigger push
    if (!isWeekendOggi()) {
      try {
        await _dbFirestore().collection('richieste_trigger').add({
          richiesta_id: richiesta.id, utente_id: richiesta.utente_id,
          tipo: richiesta.tipo, azione: 'annullata',
          data_inizio: richiesta.data_inizio || null, data_fine: richiesta.data_fine || null,
          data: richiesta.data || null, ora_inizio: richiesta.ora_inizio || null,
          ora_fine: richiesta.ora_fine || null,
          creato_il: new Date().toISOString()
        });
      } catch (err) { console.warn('Trigger:', err); }
    }

    caricaRichiesteAdmin();
    aggiornaBadgeRichieste();
    caricaRichiesteDipendente();
    aggiornaBadgeNotifiche();
    mostraAvviso(nuovoStato === 'rifiutata' ? '✅ Richiesta rifiutata!' : '✅ Richiesta annullata!');
  } catch (err) {
    console.error('❌ Errore annullamento:', err);
    mostraAvviso('❌ Errore: ' + err.message);
  }
}

function aggiornaBadgeRichieste() {
  const pending = dati.richieste.filter(r => r.stato === 'pending').length;
  if (_ultimoBadgeRichieste === pending) return;
  _ultimoBadgeRichieste = pending;
  const badge = document.getElementById('badge-richieste');
  if (!badge) return;
  if (pending > 0) {
    badge.style.display = 'inline-flex';
    if (badge.textContent !== String(pending)) badge.textContent = pending;
  } else { badge.style.display = 'none'; }
}

function mostraRichieste() { showTab('richieste'); }

// ============================================
// NOTIFICHE
// ============================================
async function aggiungiNotifica(utente_id, tipo, messaggio, link) {
  const not = {
    id: Date.now() * 1000 + Math.floor(Math.random() * 1000),
    utente_id, tipo, messaggio,
    link: link || '#', letto: false,
    data: new Date().toISOString()
  };
  try {
    await notAggiungi(not);
    aggiornaBadgeNotifiche();
  } catch (err) { console.error('❌ Errore notifica:', err); }
}

function aggiornaBadgeNotifiche() {
  if (!utenteCorrente) return;
  const nonLette = dati.notifiche.filter(n => n.utente_id === utenteCorrente.username && !n.letto).length;
  if (_ultimoBadgeNotifiche === nonLette) return;
  _ultimoBadgeNotifiche = nonLette;
  const badge = document.getElementById('badge-notifiche');
  const btn = document.getElementById('btn-notifica');
  const container = document.getElementById('notifiche-container');
  if (!badge) return;
  if (nonLette > 0) {
    badge.style.display = 'inline-flex';
    if (badge.textContent !== String(nonLette)) badge.textContent = nonLette;
    if (btn) btn.style.color = '#dc3545';
    if (container) container.style.display = 'inline-block';
  } else {
    badge.style.display = 'none';
    if (btn) btn.style.color = '#555';
  }
}

async function mostraNotifiche() {
  const modal = document.getElementById('modal-notifiche');
  if (modal) modal.classList.add('active');
  
  const div = document.getElementById('notifiche-lista');
  if (!div) return;

  // ⭐ Prendiamo le notifiche dell'utente
  const notifiche = dati.notifiche
    .filter(n => n.utente_id === utenteCorrente.username)
    .sort((a, b) => new Date(b.data) - new Date(a.data));

  if (notifiche.length === 0) { 
    div.innerHTML = '<p class="text-muted">' + t('mod_nessuna_notifica') + '</p>'; 
    return; 
  }

  let html = '';
  let notificheDaSegnare = [];

  notifiche.forEach(n => {
    const data = new Date(n.data).toLocaleDateString('it-IT') + ' ' + new Date(n.data).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    const classe = n.letto ? 'notifica-item letto' : 'notifica-item non letto';
    
    // Se la notifica non è letta, la aggiungiamo alla lista da segnare come letta
    if (!n.letto) notificheDaSegnare.push(n.id);

    html += `<div class="${classe}" onclick="segnaLetta(${n.id})">
      <span class="notifica-testo">${n.messaggio}</span>
      <span class="notifica-data">${data}</span>
    </div>`;
  });
  
  div.innerHTML = html;

  // ⭐ FIX: Segnamo tutte le notifiche come lette non appena apri la finestra
  if (notificheDaSegnare.length > 0) {
    try {
      const batch = _dbFirestore().batch();
      notificheDaSegnare.forEach(idNotifica => {
        const ref = _dbFirestore().collection('notifiche').doc(String(idNotifica));
        batch.update(ref, { letto: true });
      });
      await batch.commit();
      
      // Aggiorniamo l'array locale e il badge
      notificheDaSegnare.forEach(id => {
        const not = dati.notifiche.find(n => String(n.id) === String(id));
        if (not) not.letto = true;
      });
      
      // Aspettiamo un secondo per far vedere all'utente che c'era il badge, poi lo togliamo
      setTimeout(() => {
        aggiornaBadgeNotifiche();
      }, 1000);
      
    } catch (err) {
      console.warn("Errore segnando le notifiche come lette:", err);
    }
  }
}

async function segnaLetta(id) {
  const notifica = dati.notifiche.find(n => n.id === id);
  if (!notifica) return;
  try {
    await notAggiorna(id, { letto: true });
    notifica.letto = true;
    aggiornaBadgeNotifiche();
    mostraNotifiche();
  } catch (err) { console.error('❌ Errore segna letta:', err); }
}

function chiudiNotifiche() {
  document.getElementById('modal-notifiche')?.classList.remove('active');
}

// ============================================
// CAMBIO PASSWORD (Firebase Authentication)
// ============================================
function apriModificaPassword() {
  if (!utenteCorrente) { mostraAvviso(t('auth_errore_rilogin')); return; }
  document.getElementById('modal-password').classList.add('active');
  document.getElementById('password-attuale').value = '';
  document.getElementById('nuova-password').value = '';
  document.getElementById('conferma-password').value = '';
  document.getElementById('msg-password').innerHTML = '';
}
function chiudiModificaPassword() {
  document.getElementById('modal-password')?.classList.remove('active');
}
async function salvaNuovaPassword() {
  const attuale = document.getElementById('password-attuale').value;
  const nuova = document.getElementById('nuova-password').value;
  const conferma = document.getElementById('conferma-password').value;
  const msg = document.getElementById('msg-password');
  if (!attuale) { msg.innerHTML = '<div class="error">' + t('auth_errore_password_attuale') + '</div>'; return; }
  if (!nuova || nuova.length < 6) { msg.innerHTML = '<div class="error">' + t('auth_errore_password_debole') + '</div>'; return; }
  if (nuova !== conferma) { msg.innerHTML = '<div class="error">' + t('auth_errore_password_diverse') + '</div>'; return; }
  const user = auth && auth.currentUser;
  if (!user) { msg.innerHTML = '<div class="error">' + t('auth_errore_non_abilitato') + '</div>'; return; }
  try {
    // Firebase richiede una riautenticazione recente per cambiare password.
    const credenziale = firebase.auth.EmailAuthProvider.credential(user.email, attuale);
    await user.reauthenticateWithCredential(credenziale);
    await user.updatePassword(nuova);
    // Rimuovi eventuali residui della vecchia password in Firestore.
    const profilo = await leggiProfilo(utenteCorrente.username);
    if (profilo) await sincronizzaProfiloAuth(profilo, user);
    document.getElementById('password-attuale').value = '';
    document.getElementById('nuova-password').value = '';
    document.getElementById('conferma-password').value = '';
    msg.innerHTML = '<div class="success">✅ Password cambiata con successo!</div>';
    setTimeout(() => chiudiModificaPassword(), 1500);
  } catch (err) {
    msg.innerHTML = '<div class="error">❌ ' + messaggioErroreAuth(err) + '</div>';
  }
}

// ============================================
// EXPORT ORE MESE (CSV)
// ✅ FIX #30: opzione formato Excel EN
// ============================================
async function esportaOreMese() {
  if (utenteCorrente?.ruolo !== 'admin') { mostraAvviso('Solo gli amministratori possono esportare'); return; }
  try {
  const mese = await inputInApp('Inserisci il mese (1-12):', new Date().getMonth() + 1, t('conferma_salva'), { tipoInput: 'number', inputMode: 'numeric' });
  if (mese === null) return;
  const meseNum = parseInt(mese, 10);
  if (meseNum < 1 || meseNum > 12) { mostraAvviso('❌ Mese non valido'); return; }
  const anno = await inputInApp("Inserisci l'anno (es. 2026):", new Date().getFullYear(), t('conferma_salva'), { tipoInput: 'number', inputMode: 'numeric' });
  if (anno === null) return;
  const annoNum = parseInt(anno, 10);
  if (annoNum < 2000 || annoNum > 2100) { mostraAvviso('❌ Anno non valido'); return; }
  const formato = (await confermaInApp('Formato Excel italiano (virgola decimale)?', 'Italiano', { pericolo: false, etichettaAnnulla: 'Excel EN' })) ? 'it' : 'en';
  const decSep = formato === 'it' ? ',' : '.';

  const giorniMese = new Date(annoNum, meseNum, 0).getDate();
  const dipendenti = dati.utenti.filter(u => u.ruolo === 'dipendente');
  if (dipendenti.length === 0) { mostraAvviso('❌ Nessun dipendente trovato'); return; }

  let header = 'DIPENDENTE';
  for (let g = 1; g <= giorniMese; g++) {
    const giornoSett = new Date(annoNum, meseNum - 1, g).getDay();
    const giornoNome = ['DOM', 'LUN', 'MAR', 'MER', 'GIO', 'VEN', 'SAB'][giornoSett];
    header += `;${g} (${giornoNome})`;
  }
  header += ';TOTALE ORE';

  let csv = `MESE: ${mese}/${annoNum}\nDATA ESPORTAZIONE: ${new Date().toLocaleDateString('it-IT')}\n\n${header}\n`;

  dipendenti.forEach(dip => {
    let riga = dip.nome + ' ' + dip.cognome;
    let totaleOre = 0;
    for (let g = 1; g <= giorniMese; g++) {
      const data = `${annoNum}-${String(meseNum).padStart(2, '0')}-${String(g).padStart(2, '0')}`;
      const giornoSett = new Date(annoNum, meseNum - 1, g).getDay();
      const isWeekend = giornoSett === 0 || giornoSett === 6;
      const registrazioni = dati.registrazioni.filter(r => r.utente_id === dip.username && r.data === data);
      let simbolo = '';
      let oreGiorno = 0;
      if (registrazioni.length > 0) {
        const haFerie = registrazioni.some(r => tipoRegistrazione(r) === 'ferie');
        const haPermesso = registrazioni.some(r => tipoRegistrazione(r) === 'permesso');
        const haMalattia = registrazioni.some(r => tipoRegistrazione(r) === 'malattia');
        const haLavoro = registrazioni.some(r => tipoRegistrazione(r) === 'lavoro');
        if (haFerie) simbolo = 'F';
        else if (haPermesso) simbolo = 'P';
        else if (haMalattia) simbolo = 'M';
        else if (haLavoro) {
          registrazioni.forEach(r => {
            if (tipoRegistrazione(r) === 'lavoro' && r.ora_inizio && r.ora_fine) {
              const [h1, m1] = r.ora_inizio.split(':').map(Number);
              const [h2, m2] = r.ora_fine.split(':').map(Number);
              oreGiorno += oreRegistrazione(r);
            }
          });
          simbolo = oreGiorno.toFixed(2).replace('.', decSep);
        }
      } else {
        if (isWeekend) simbolo = '/';
        else {
          const haRichiestaApprovata = dati.richieste.some(r =>
            richiestaDiDipendente(r, dip) && r.stato === 'approvata' &&
            r.data_inizio <= data && r.data_fine >= data
          );
          if (haRichiestaApprovata) {
            const richiesta = dati.richieste.find(r =>
              richiestaDiDipendente(r, dip) && r.stato === 'approvata' &&
              r.data_inizio <= data && r.data_fine >= data
            );
            if (richiesta) {
              if (richiesta.tipo === 'ferie') simbolo = 'F';
              else if (richiesta.tipo === 'permesso') simbolo = 'P';
              else if (richiesta.tipo === 'malattia') simbolo = 'M';
            }
          } else simbolo = 'A';
        }
      }
      totaleOre += oreGiorno;
      riga += ';' + simbolo;
    }
    riga += ';' + totaleOre.toFixed(2).replace('.', decSep);
    csv += riga + '\n';
  });

  const meseNome = t('mese_' + meseNum);
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `ORE_${meseNome}_${annoNum}.csv`;
  document.body.appendChild(link);
  link.click();
  setTimeout(() => { URL.revokeObjectURL(link.href); link.remove(); }, 1000);
  mostraAvviso('✅ File Excel/CSV esportato con successo!');
  } catch (err) { mostraAvviso('❌ Errore export: ' + err.message); }
}

// ============================================
// ✅ FIX #6: PDF MULTIPAGINA CORRETTO
// (sostituisce il vecchio metodo con rotation)
// ============================================
async function generaPDFMultipagina(pdf, container, pageW, pageH, margin, orientation = 'landscape') {
  await caricaLibreriaLazy('html2canvas');
  // Lascia dipingere il contenitore fuori schermo prima della cattura
  // (sostituisce la vecchia attesa fissa di 300ms negli export).
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const canvas = await html2canvas(container, {
    scale: 2, useCORS: true, allowTaint: true,
    backgroundColor: '#ffffff', logging: false
  });

  const imgW = pageW - margin * 2;
  const altezzaPaginaMm = pageH - margin * 2;
  // Quanti pixel canvas stanno in una pagina (in mm)
  const altezzaPaginaPx = (altezzaPaginaMm * canvas.width) / imgW;

  const numPagine = Math.ceil(canvas.height / altezzaPaginaPx);

  for (let p = 0; p < numPagine; p++) {
    if (p > 0) pdf.addPage();

    const yInizioPx = p * altezzaPaginaPx;
    const altezzaPx = Math.min(altezzaPaginaPx, canvas.height - yInizioPx);

    const pageCanvas = document.createElement('canvas');
    pageCanvas.width = canvas.width;
    pageCanvas.height = Math.round(altezzaPx);
    const ctx = pageCanvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
    ctx.drawImage(
      canvas,
      0, yInizioPx, canvas.width, altezzaPx,
      0, 0, canvas.width, altezzaPx
    );

    const pageImg = pageCanvas.toDataURL('image/jpeg', 0.92);
    const altezzaMm = (altezzaPx * imgW) / canvas.width;
    pdf.addImage(pageImg, 'JPEG', margin, margin, imgW, altezzaMm, undefined, 'FAST');
  }

  return pdf;
}

async function scaricaOCondividiPDF(pdf, nomeFile) {
  const pdfBlob = pdf.output('blob');
  const file = new File([pdfBlob], nomeFile, { type: 'application/pdf' });
  if (navigator.canShare && navigator.share && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: nomeFile.replace('.pdf', ''), text: 'MEC-ROY' });
      return;
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(pdfBlob);
  const a = document.createElement('a');
  a.href = url; a.download = nomeFile;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ============================================
// EXPORT PDF CALENDARIO
// ============================================
async function esportaPDF() {
  const output = document.getElementById('calendario-output');
  if (!output) return;
  const mese = parseInt(document.getElementById('cal-mese').value);
  const anno = parseInt(document.getElementById('cal-anno').value);
  const clone = output.cloneNode(true);

  // Esporta tabella ore:
  // nomi visibili, legenda in alto, niente colonna/riga totale ore.
  clone.querySelector('.box-totale-mese')?.remove();
  const tabella = clone.querySelector('table.cal-tabella') || clone.querySelector('table');
  if (tabella) {
    // Rimuove davvero l'ultima colonna Totale da intestazioni e righe.
    tabella.querySelectorAll('thead tr:first-child th:last-child').forEach(th => th.remove());
    tabella.querySelectorAll('tbody tr').forEach(tr => tr.querySelector('td:last-child')?.remove());
    const thDipendente = tabella.querySelector('thead tr:first-child th:first-child');
    if (thDipendente) {
      thDipendente.style.width = '150px';
      thDipendente.style.minWidth = '150px';
    }
    tabella.querySelectorAll('tbody tr').forEach(tr => {
      const tdDipendente = tr.querySelector('td:first-child');
      if (tdDipendente) {
        tdDipendente.style.width = '150px';
        tdDipendente.style.whiteSpace = 'normal';
        tdDipendente.style.fontWeight = '700';
      }
    });
  }
  // Mantiene colori celle: F ferie, P permessi, M malattia, stella straordinari.
  clone.querySelectorAll('td').forEach(td => {
    if (td.style.border.includes('dashed')) td.style.border = '1px solid #999';
    if (td.style.backgroundColor === 'rgb(255, 243, 205)') td.style.background = '#E8F5E9';
  });
  // fix108 (ordine Adem 31/12/2026): nel PDF le giornate di assenza si
  // segnano con "/" invece che con la lettera A (solo export: a schermo
  // il calendario resta com'e').
  clone.querySelectorAll('td').forEach(td => {
    if (td.textContent.trim() === 'A') td.textContent = '/';
  });
  // fix109: nel PDF il contenitore a scorrimento del calendario a schermo
  // non deve tagliare nulla in orizzontale.
  clone.querySelectorAll('.cal-tabella-scroll').forEach(d => { d.style.overflow = 'visible'; });
  // Riga vuota per appunti a mano sotto ogni dipendente (solo nell'export):
  // stesse colonne della riga sopra, tutte le celle vuote, altezza comoda per scriverci.
  if (tabella) {
    tabella.querySelectorAll('tbody tr').forEach(tr => {
      const numCelle = tr.querySelectorAll('td').length;
      if (!numCelle) return;
      const rigaVuota = document.createElement('tr');
      rigaVuota.className = 'riga-vuota-note';
      for (let i = 0; i < numCelle; i++) {
        const tdVuota = document.createElement('td');
        tdVuota.style.cssText = 'height:34px;border:1px solid #ddd;background:white;';
        rigaVuota.appendChild(tdVuota);
      }
      tr.after(rigaVuota);
    });
  }
  // Caselle tutte uguali (solo export): ogni colonna giorno ha la stessa
  // larghezza esplicita — prima, nel render, lo spazio in piu' finiva
  // sull'ultima colonna (es. il giorno 31 veniva molto piu' largo delle
  // altre) — e tutte le righe hanno la stessa altezza (intestazione,
  // righe dipendenti e righe vuote per le note).
  if (tabella) {
    const numGiorni = tabella.querySelectorAll('thead tr:first-child th').length - 1;
    if (numGiorni > 0) {
      const larghezzaNome = 150;
      // fix109 (segnalazione Adem 31/12/2026): la base e' 1560 e non 1600:
      // il contenitore export e' largo 1600px ma con 20px di padding per
      // lato (box-sizing: border-box), quindi l'area utile e' 1560px.
      // Con 1600 la tabella sforava di 40px e l'ultima colonna (il giorno
      // 31 nei mesi lunghi) restava fuori dal PDF.
      const larghezzaGiorno = ((1560 - larghezzaNome) / numGiorni).toFixed(2);
      const colgroup = document.createElement('colgroup');
      let colHTML = `<col style="width:${larghezzaNome}px">`;
      for (let i = 0; i < numGiorni; i++) colHTML += `<col style="width:${larghezzaGiorno}px">`;
      colgroup.innerHTML = colHTML;
      tabella.insertBefore(colgroup, tabella.firstChild);
      const impostaCella = (cella, indiceColonna) => {
        cella.style.width = (indiceColonna === 0 ? larghezzaNome : larghezzaGiorno) + 'px';
        cella.style.padding = indiceColonna === 0 ? '3px 5px' : '3px 2px';
        if (!cella.hasAttribute('rowspan')) cella.style.height = '34px';
      };
      tabella.querySelectorAll('thead tr').forEach((tr, riga) => {
        // Riga 0: prima cella = nome (rowspan 2); riga 1: solo giorni,
        // quindi l'indice colonna parte da 1.
        tr.querySelectorAll('th').forEach((cella, idx) => impostaCella(cella, riga === 0 ? idx : idx + 1));
      });
      tabella.querySelectorAll('tbody tr').forEach(tr => {
        tr.querySelectorAll('td').forEach((cella, idx) => impostaCella(cella, idx));
      });
    }
  }
  const h4Titolo = clone.querySelector('h4');
  if (h4Titolo && /^\s*\w+\s+\d{4}\s*$/.test(h4Titolo.textContent)) h4Titolo.remove();
  const legendaEsistente = clone.querySelector('.legenda-calendario-compatta');
  if (legendaEsistente) legendaEsistente.remove();
  const legenda = document.createElement('div');
  legenda.className = 'legenda-tabella-ore';
  legenda.innerHTML = `
    <span><i style="background:#E8F5E9;border-color:#4CAF50"></i>${t('cal_legend_lavorato')}</span>
    <span><i style="background:#E3F2FD;border-color:#2196F3"></i><strong>F</strong> ${t('cal_legend_ferie')}</span>
    <span><i style="background:#FFF3E0;border-color:#FF9800"></i><strong>P</strong> ${t('cal_legend_permesso')}</span>
    <span><i style="background:#FFEBEE;border-color:#f44336"></i><strong>M</strong> ${t('cal_legend_malattia')}</span>
    <span><i style="background:#ffebee;border-color:#d32f2f"></i><strong>⭐</strong> ${t('cal_legend_straordinario')}</span>
    <span><i style="background:#f5f5f5;border-color:#999"></i><strong>/</strong> ${t('cal_legend_assente')}</span>`;
  clone.insertBefore(legenda, clone.firstChild);

  const content = clone.innerHTML;
  const sezioneMalattieHTML = costruisciSezioneMalattie(mese, anno);
  if (!content || content.trim() === '') { mostraAvviso('⚠️ Prima genera il report nel calendario'); return; }

  const logoHTML = '<img src="images/logo-glossy.svg" alt="MEC-ROY" class="logo-tabella-ore" width="140" height="124"><div class="nome-azienda-tabella-ore" aria-label="MEC-ROY srls"><span>M</span><span>E</span><span>C</span><span>-</span><span>R</span><span>O</span><span>Y</span><span>&nbsp;</span><span>s</span><span>r</span><span>l</span><span>s</span></div>';
  const meseAnnoLabel = `${t('mese_' + mese).toUpperCase()} ${anno}`;

  const btnEsporta = document.querySelector('#panel-calendario button.btn-primary');
  const testoOriginale = btnEsporta ? btnEsporta.innerHTML : '';
  if (btnEsporta) { btnEsporta.disabled = true; btnEsporta.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Generazione PDF...'; }

  const container = document.createElement('div');
  container.style.cssText = 'position:fixed;left:-99999px;top:0;width:1600px;background:white;padding:20px;font-family:Arial,sans-serif;';
  container.innerHTML = `
    <style>
      .intestazione-report { display:flex; align-items:stretch; justify-content:space-between; gap:20px; padding-bottom:10px; margin-bottom:14px; border-bottom:3px solid #00695C; }
      .intestazione-sinistra { display:flex; flex-direction:column; align-items:center; justify-content:center; gap:0; flex:0 0 220px; width:220px; min-height:128px; text-align:center; }
      .intestazione-sinistra .logo-tabella-ore { width:160px !important; height:auto !important; max-width:160px !important; max-height:118px !important; object-fit:contain; display:block; }
      .intestazione-sinistra .nome-azienda-tabella-ore { color:#186438; margin-top:-11px; margin-left:9px; font-size:17px; font-weight:700; line-height:1.1; width:150px; display:flex; justify-content:space-between; }
      .intestazione-centro { flex:1; text-align:center; align-self:center; }
      .intestazione-centro .mese-grande { font-size:20px; font-weight:700; color:#00695C; letter-spacing:1px; }
      .intestazione-destra { display:flex; flex-direction:column; align-items:flex-end; justify-content:center; flex:0 0 220px; width:220px; min-height:128px; text-align:right; font-size:10px; color:#333; line-height:1.5; }
      .intestazione-destra .commercialista-nome { font-weight:700; font-size:11px; color:#00695C; }
      table { width:100%; border-collapse:collapse; font-size:10px; margin-bottom:10px; table-layout:fixed; }
      th, td { border:1px solid #ddd; padding:3px 2px; text-align:center; word-wrap:break-word; }
      th { background:#00695C; color:white; font-weight:bold; }
      table th:first-child, table td:first-child { width:110px; text-align:left; padding-left:5px; }
      .legenda-tabella-ore { display:flex; flex-wrap:wrap; gap:8px 18px; align-items:center; margin:0 0 12px; padding:9px 12px; border:1px solid #cfe3dc; border-radius:8px; background:#f4faf7; font-size:12px; color:#24443b; }
      .legenda-tabella-ore span { display:inline-flex; align-items:center; gap:6px; white-space:nowrap; }
      .legenda-tabella-ore i { width:14px; height:14px; display:inline-block; border:1px solid; border-radius:3px; }
      .sezione-malattie { margin-top:25px; }
      .sezione-malattie h3 { color:#00695C; font-size:13px; margin:0 0 10px 0; border-bottom:2px solid #00695C; padding-bottom:4px; }
      .sezione-malattie table { font-size:11px; table-layout:auto; }
      .sezione-malattie th { background:#b71c1c; color:white; padding:8px 12px; text-align:left; }
      .sezione-malattie td { padding:8px 12px; text-align:left; }
      .sezione-malattie tr:nth-child(even) td { background:#fce8eb; }
      .sezione-malattie .col-dip { width:35%; font-weight:600; }
      .sezione-malattie .col-prot { width:65%; font-family:'Courier New',monospace; }
    </style>
    <div class="intestazione-report">
      <div class="intestazione-sinistra">${logoHTML}</div>
      <div class="intestazione-centro"><div class="mese-grande">${meseAnnoLabel}</div></div>
      <div class="intestazione-destra">
        <div class="commercialista-nome">Dott.ssa ELENA ROBERTI</div>
        <div>Studio Elaborazione Paghe</div>
        <div>Piazza I.Alpi, 1 42019 Scandiano (RE)</div>
        <div>Tel 0522 856515</div>
        <div>elenaroberti@studiocostetti.com</div>
      </div>
    </div>
    <div>${content}</div>
    ${sezioneMalattieHTML}
    <div style="text-align:center;padding:8px;font-size:10px;color:#888;margin-top:15px;border-top:1px solid #ddd;">
      MEC-ROY srls - Generato il ${new Date().toLocaleDateString('it-IT')}
    </div>`;
  document.body.appendChild(container);

  try {
    await caricaLibrerieLazy(['jspdf', 'html2canvas']);
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    await generaPDFMultipagina(pdf, container, 297, 210, 8, 'landscape');
    document.body.removeChild(container);

    const nomeFile = `Report_${meseAnnoLabel.replace(/\s+/g, '_')}_MEC-ROY.pdf`;
    await scaricaOCondividiPDF(pdf, nomeFile);
  } catch (err) {
    console.error('❌ Errore PDF:', err);
    if (document.body.contains(container)) document.body.removeChild(container);
    mostraAvviso('❌ Errore: ' + err.message);
  } finally {
    if (btnEsporta) { btnEsporta.disabled = false; btnEsporta.innerHTML = testoOriginale; }
  }
}

// ✅ FIX #31: costruisciSezioneMalattie considera anche data_fine
function costruisciSezioneMalattie(mese, anno) {
  const mesePadded = String(mese).padStart(2, '0');
  const inizioMese = `${anno}-${mesePadded}-01`;
  const fineMese = `${anno}-${mesePadded}-${String(new Date(anno, mese, 0).getDate()).padStart(2, '0')}`;

  const richiesteMalattia = (dati.richieste || []).filter(r =>
    r.tipo === 'malattia' &&
    r.stato === 'approvata' &&
    r.data_inizio && r.data_fine &&
    !(r.data_fine < inizioMese || r.data_inizio > fineMese)  // ✅ overlap mese
  );
  if (richiesteMalattia.length === 0) return '';

  const perDipendente = {};
  richiesteMalattia.forEach(r => {
    if (!perDipendente[r.utente_id]) perDipendente[r.utente_id] = [];
    if (r.protocollo) perDipendente[r.utente_id].push(r.protocollo);
  });

  const dipendentiConProtocollo = Object.keys(perDipendente).filter(u => perDipendente[u].length > 0);
  if (dipendentiConProtocollo.length === 0) return '';

  let righe = '';
  dipendentiConProtocollo.forEach(username => {
    const utente = (dati.utenti || []).find(u => u.username === username);
    const nomeCompleto = utente ? `${utente.nome} ${utente.cognome}` : username;
    const protocolli = perDipendente[username].join(', ');
    righe += `<tr><td class="col-dip">${nomeCompleto}</td><td class="col-prot">MALATTIA - PROTOCOLLO ${protocolli}</td></tr>`;
  });

  return `<div class="sezione-malattie">
    <h3>📄 Certificati di Malattia del mese</h3>
    <table><thead><tr><th class="col-dip">DIPENDENTE</th><th class="col-prot">MALATTIA - PROTOCOLLO</th></tr></thead>
    <tbody>${righe}</tbody></table></div>`;
}

// ============================================
// DIPENDENTI CRUD
// ✅ FIX #21: usa window._fotoNuovoDipendenteBase64
// ============================================
// Crea un account Firebase Auth per un altro utente usando un'istanza
// secondaria dell'app, così l'admin resta loggato con il suo account.
// Salva in Firestore solo il profilo (mai la password). Se il salvataggio
// del profilo fallisce, elimina l'account Auth appena creato.
async function creaAccountAuthConProfilo(profilo, password) {
  const email = emailSintetica(profilo.username);
  if (!email) {
    const err = new Error(t('auth_errore_username'));
    err.code = 'auth/invalid-email';
    throw err;
  }
  const nomeApp = 'creazione-utenti-' + Date.now() + '-' + Math.floor(Math.random() * 100000);
  const appSecondaria = firebase.initializeApp(firebaseConfig, nomeApp);
  const authSecondaria = appSecondaria.auth();
  let userSecondario = null;
  try {
    await authSecondaria.setPersistence(firebase.auth.Auth.Persistence.NONE);
    const credenziale = await authSecondaria.createUserWithEmailAndPassword(email, password);
    userSecondario = credenziale.user;
    try {
      await userSecondario.updateProfile({ displayName: profilo.username });
    } catch (e) { console.warn('⚠️ displayName non impostato:', e); }
    const profiloCompleto = {
      ...profiloSenzaPassword(profilo),
      authUid: userSecondario.uid,
      authEmail: userSecondario.email,
      authMigrato: true
    };
    await utenteSalva(profiloCompleto);
    return profiloCompleto;
  } catch (err) {
    if (userSecondario) {
      try { await userSecondario.delete(); } catch (e) { /* account orfano: da rimuovere in console */ }
    }
    throw err;
  } finally {
    try { await authSecondaria.signOut(); } catch (e) {}
    try { await appSecondaria.delete(); } catch (e) {}
  }
}

async function aggiungiDipendente() {
  const nome = document.getElementById('dip-nome').value.trim();
  const cognome = document.getElementById('dip-cognome').value.trim();
  const username = document.getElementById('dip-username').value.trim();
  const password = document.getElementById('dip-password').value;
  const ruolo = document.getElementById('dip-ruolo').value;
  const msg = document.getElementById('msg-dipendente');

  if (!nome || !cognome || !username || !password) { msg.innerHTML = '<div class="error">Compila tutti i campi obbligatori</div>'; return; }
  if (!/^[A-Za-z0-9._-]{2,40}$/.test(username) || !emailSintetica(username)) {
    msg.innerHTML = '<div class="error">❌ ' + t('auth_errore_username') + '</div>';
    return;
  }
  if (password.length < 6) { msg.innerHTML = '<div class="error">❌ ' + t('auth_errore_password_debole') + '</div>'; return; }
  if (dati.utenti.some(u => u.username === username)) { msg.innerHTML = '<div class="error">❌ Username già esistente</div>'; return; }
  const emailNuovo = emailSintetica(username);
  if (dati.utenti.some(u => emailSintetica(u.username) === emailNuovo)) {
    msg.innerHTML = '<div class="error">❌ Username troppo simile a uno esistente (stesso accesso)</div>';
    return;
  }

  const nuovoProfilo = { username, nome, cognome, ruolo };
  if (window._fotoNuovoDipendenteBase64) nuovoProfilo.foto = window._fotoNuovoDipendenteBase64;

  try {
    msg.innerHTML = '<div class="info-msg">⏳ Creazione account...</div>';
    const profiloCreato = await creaAccountAuthConProfilo(nuovoProfilo, password);
    if (!dati.utenti.some(u => u.username === username)) dati.utenti.push(profiloCreato);
    document.getElementById('dip-nome').value = '';
    document.getElementById('dip-cognome').value = '';
    document.getElementById('dip-username').value = '';
    document.getElementById('dip-password').value = '';
    if (typeof rimuoviFotoNuovoDipendente === 'function') rimuoviFotoNuovoDipendente();
    msg.innerHTML = '<div class="success">✅ Dipendente aggiunto con successo!</div>';
    caricaListaDipendenti();
    caricaSelectDipendentiModifica();
    caricaSelectDipendentiCalendario();
  } catch (err) {
    msg.innerHTML = '<div class="error">❌ ' + messaggioErroreAuth(err) + '</div>';
  }
}

function caricaListaDipendenti() {
  const div = document.getElementById('lista-dipendenti');
  if (!div) return;
  if (dati.utenti.length === 0) { div.innerHTML = '<p class="text-muted">📭 Nessun dipendente</p>'; return; }
  let html = '<div class="table-wrapper"><table><thead><tr>';
  html += '<th style="width:60px;text-align:center;">📷</th>';
  html += `<th>${t('dip_username')}</th><th>${t('dip_nome')}</th><th>${t('dip_cognome')}</th><th>${t('dip_password')}</th><th>${t('dip_ruolo')}</th><th>Azioni</th>`;
  html += '</tr></thead><tbody>';
  dati.utenti.forEach(u => {
    const isSelf = u.username === utenteCorrente.username;
    html += `<tr id="row-${u.username}" style="cursor:pointer;" onclick="apriDettaglioDipendente('${u.username}')">`;
    html += '<td class="lista-dip-foto-cell">' + htmlAvatar(u, 'sm') + '</td>';
    html += '<td><strong>' + nmEscapaHtml(u.username) + '</strong></td>';
    html += '<td>' + nmEscapaHtml(u.nome) + '</td>';
    html += '<td>' + nmEscapaHtml(u.cognome) + '</td>';
    html += '<td>' + ((u.authUid || u.authMigrato) ? '🔐 Firebase' : '⚠️ Da migrare') + '</td>';
    html += '<td><span class="badge ' + u.ruolo + '">' + (u.ruolo === 'admin' ? t('dip_admin') : t('dip_dipendente')) + '</span></td>';
    html += '<td>';
    html += '<button class="btn-foto-dip" onclick="event.stopPropagation(); apriModaleFoto(\'' + u.username + '\')" title="Foto"><i class="fas fa-camera"></i></button>';
    if (!isSelf) {
      html += '<button class="btn-warning" onclick="event.stopPropagation(); apriModificaDipendente(\'' + u.username + '\')" style="margin-right:5px;"><i class="fas fa-edit"></i></button>';
      html += '<button class="btn-danger" onclick="event.stopPropagation(); eliminaDipendente(\'' + u.username + '\')"><i class="fas fa-trash"></i></button>';
    } else {
      html += '<span style="color:#999;font-size:0.8em;">(tu)</span>';
    }
    html += '</td></tr>';
  });
  html += '</tbody></table></div>';
  div.innerHTML = html;
}

function apriModificaDipendente(username) {
  const utente = dati.utenti.find(u => u.username === username);
  if (!utente) return;
  const row = document.getElementById('row-' + username);
  if (!row) return;
  row.onclick = null;
  row.style.cursor = 'default';
  const giaMigrato = !!(utente.authUid || utente.authMigrato);
  row.innerHTML = `
    <td><input type="text" id="edit-username-${username}" value="${nmEscapaHtml(utente.username)}" class="edit-input" disabled title="Il nome utente non si può cambiare: è collegato all'account di accesso" /></td>
    <td><input type="text" id="edit-nome-${username}" value="${nmEscapaHtml(utente.nome)}" class="edit-input" /></td>
    <td><input type="text" id="edit-cognome-${username}" value="${nmEscapaHtml(utente.cognome)}" class="edit-input" /></td>
    <td><input type="password" id="edit-password-${username}" value="" autocomplete="new-password" placeholder="${giaMigrato ? 'Già migrato: non modificabile qui' : 'Nuova password (min 6) o vuoto'}" class="edit-input" /></td>
    <td><select id="edit-ruolo-${username}" class="edit-input">
      <option value="dipendente" ${utente.ruolo === 'dipendente' ? 'selected' : ''}>Dipendente</option>
      <option value="admin" ${utente.ruolo === 'admin' ? 'selected' : ''}>Admin</option>
    </select></td>
    <td>
      <button class="btn-success" onclick="salvaModificaDipendente('${username}')" style="margin-right:5px;"><i class="fas fa-save"></i></button>
      <button class="btn-danger" onclick="annullaModificaDipendente('${username}')"><i class="fas fa-times"></i></button>
    </td>`;
}

async function salvaModificaDipendente(oldUsername) {
  const nome = document.getElementById('edit-nome-' + oldUsername).value.trim();
  const cognome = document.getElementById('edit-cognome-' + oldUsername).value.trim();
  const password = document.getElementById('edit-password-' + oldUsername).value;
  const ruolo = document.getElementById('edit-ruolo-' + oldUsername).value;

  if (!nome || !cognome) { mostraAvviso('Compila tutti i campi obbligatori'); return; }
  if (password && password.length < 6) { mostraAvviso('❌ ' + t('auth_errore_password_debole')); return; }

  const utente = dati.utenti.find(u => u.username === oldUsername);
  if (!utente) return;
  const giaMigrato = !!(utente.authUid || utente.authMigrato);

  // Un admin non può cambiare la password Auth di un altro utente dal
  // browser (serve la console Firebase o il cambio password dell'utente).
  if (password && giaMigrato) {
    mostraAvviso('❌ Questo utente è già migrato a Firebase Authentication: la sua password non si può cambiare da qui.\n\nPuò cambiarla lui stesso dall\'app (icona chiave), oppure va reimpostata dalla console Firebase.');
    return;
  }

  try {
    let utenteAggiornato;
    if (password) {
      // Utente non ancora migrato: imposta la nuova password creando
      // subito il suo account Firebase Auth (profilo senza password).
      utenteAggiornato = await creaAccountAuthConProfilo(
        { ...profiloSenzaPassword(utente), nome, cognome, ruolo }, password);
    } else {
      // Aggiornamento parziale: non tocca password legacy né authUid.
      await utenteAggiorna(oldUsername, { nome, cognome, ruolo });
      utenteAggiornato = { ...utente, nome, cognome, ruolo };
    }
    const idx = dati.utenti.findIndex(u => u.username === oldUsername);
    if (idx !== -1) dati.utenti[idx] = utenteAggiornato;
    caricaListaDipendenti();
    caricaSelectDipendentiModifica();
    caricaSelectDipendentiCalendario();
    mostraAvviso('✅ Dipendente modificato con successo!');
  } catch (err) {
    mostraAvviso('❌ ' + messaggioErroreAuth(err));
  }
}

function annullaModificaDipendente(username) { caricaListaDipendenti(); }

async function eliminaDipendente(username) {
  const regCount = dati.registrazioni.filter(r => r.utente_id === username).length;
  const richCount = dati.richieste.filter(r => r.utente_id === username).length;
  let msg = '⚠️ Eliminare il dipendente "' + username + '"?\n\n';
  if (regCount > 0 || richCount > 0) {
    msg += `⚠️ Ha ${regCount} registrazioni e ${richCount} richieste.\nVerranno eliminate.\n\n`;
  }
  msg += 'Procedere?';
  if (!(await confermaInApp(msg))) return;
  const utenteDaEliminare = dati.utenti.find(u => u.username === username);

  try {
    await utenteCancella(username);

    const regs = dati.registrazioni.filter(r => r.utente_id === username);
    const rich = dati.richieste.filter(r => r.utente_id === username);
    const nots = dati.notifiche.filter(n => n.utente_id === username);

    const BATCH = 500;
    for (let i = 0; i < regs.length; i += BATCH) {
      const batch = _dbFirestore().batch();
      regs.slice(i, i + BATCH).forEach(r => batch.delete(_dbFirestore().collection('registrazioni').doc(String(r.id))));
      await batch.commit();
    }
    for (let i = 0; i < rich.length; i += BATCH) {
      const batch = _dbFirestore().batch();
      rich.slice(i, i + BATCH).forEach(r => batch.delete(_dbFirestore().collection('richieste').doc(String(r.id))));
      await batch.commit();
    }
    for (let i = 0; i < nots.length; i += BATCH) {
      const batch = _dbFirestore().batch();
      nots.slice(i, i + BATCH).forEach(n => batch.delete(_dbFirestore().collection('notifiche').doc(String(n.id))));
      await batch.commit();
    }

    dati.utenti = dati.utenti.filter(u => u.username !== username);
    dati.registrazioni = dati.registrazioni.filter(r => r.utente_id !== username);
    dati.richieste = dati.richieste.filter(r => r.utente_id !== username);
    dati.notifiche = dati.notifiche.filter(n => n.utente_id !== username);
    caricaListaDipendenti();
    caricaSelectDipendentiModifica();
    caricaSelectDipendentiCalendario();
    mostraEsitoAzione(t('eliminato_dipendente'));
    if (utenteDaEliminare && (utenteDaEliminare.authUid || utenteDaEliminare.authMigrato)) {
      mostraAvviso('🗑️ Dipendente eliminato.\n\nNota: il suo account di accesso Firebase va eliminato anche dalla console Firebase (Authentication → Utenti), perché dall\'app non si può cancellare l\'account di un altro utente.');
    }
  } catch (err) {
    mostraAvviso('❌ Errore: ' + err.message);
  }
}

function caricaSelectDipendentiModifica() {
  const select = document.getElementById('modifica-dipendente');
  if (!select) return;
  if (!dati || !Array.isArray(dati.utenti)) { setTimeout(caricaSelectDipendentiModifica, 300); return; }
  const val = select.value;
  select.innerHTML = `<option value="">${t('mod_dipendente')}</option>`;
  dati.utenti.filter(u => u.ruolo === 'dipendente').forEach(u => {
    select.innerHTML += '<option value="' + u.username + '">' + u.nome + ' ' + u.cognome + '</option>';
  });
  if (val) select.value = val;
}

function caricaSelectDipendentiCalendario() {
  const select = document.getElementById('cal-dipendente');
  if (!select) return;
  if (!dati || !dati.utenti || !Array.isArray(dati.utenti)) { setTimeout(caricaSelectDipendentiCalendario, 300); return; }
  const val = select.value;
  select.innerHTML = `<option value="">${t('cal_tutti')}</option>`;
  dati.utenti.filter(u => u.ruolo === 'dipendente').forEach(u => {
    select.innerHTML += '<option value="' + u.username + '">' + u.nome + ' ' + u.cognome + '</option>';
  });
  if (val) select.value = val;
}

// ============================================
// MODIFICA REGISTRAZIONI (admin)
// ✅ FIX #13: ID univoci
// ============================================
function caricaRegistrazioniModifica() {
  const username = document.getElementById('modifica-dipendente').value;
  const data = document.getElementById('modifica-data').value;
  const div = document.getElementById('modifica-lista');
  if (!div) return;
  if (!username || !data) { div.innerHTML = '<p class="text-muted">Seleziona dipendente e data</p>'; return; }

  dati.registrazioni = dedupPerId(dati.registrazioni);
  const registrazioni = dati.registrazioni.filter(r =>
    chiaveUtente(r.utente_id || r.username || '') === chiaveUtente(username) &&
    dataISO(r.data) === dataISO(data));
  if (registrazioni.length === 0) { div.innerHTML = '<p class="text-muted">Nessuna registrazione per questo dipendente in questa data</p>'; return; }

  const totaleGiornata = registrazioni.filter(r => tipoRegistrazione(r) === 'lavoro').reduce((s, r) => s + oreRegistrazione(r), 0);
  const isOltre8 = totaleGiornata > 8;

  const opzioniCommesse = (dati.commesse || []).map(c => `<option value="${c.id}">${nmEscapaHtml(nomeCommessaDisplay(c))}</option>`).join('');

  let html = '<div class="table-wrapper"><table><thead><tr>';
  html += `<th>${t('com_nome').replace(' *', '')}</th><th>${t('reg_ora_inizio').replace(' *', '')}</th><th>${t('reg_ora_fine').replace(' *', '')}</th><th>${t('cal_ore_lavorate')}</th><th>${t('rich_tipo').replace(' *', '')}</th><th>${t('reg_desc').replace(' *', '')}</th><th>Azioni</th>`;
  html += '</tr></thead><tbody>';

  registrazioni.forEach(r => {
    const commessa = dati.commesse.find(c => c.id === r.commessa_id);
    const tipoCorrente = r.tipo || 'lavoro';
    const ore = oreRegistrazione(r);
    const isStraordinario = isStraordinarioRegistrazione(r);
    html += '<tr' + (isOltre8 ? ' class="ore-straordinario"' : '') + '>';
    html += `<td><select id="mod-commessa-${r.id}" class="edit-input"><option value="">-- Nessuna --</option>${opzioniCommesse}</select></td>`;
    html += `<td><input type="time" id="mod-inizio-${r.id}" value="${r.ora_inizio || ''}" class="edit-input" /></td>`;
    html += `<td><input type="time" id="mod-fine-${r.id}" value="${r.ora_fine || ''}" class="edit-input" /></td>`;
    html += '<td>' + ore.toFixed(2) + 'h' + (isStraordinario ? ' ⭐' : '') + '</td>';
    html += `<td><select id="mod-tipo-${r.id}" class="edit-input">
      <option value="lavoro"${tipoCorrente === 'lavoro' ? ' selected' : ''}>Lavoro</option>
      <option value="ferie"${tipoCorrente === 'ferie' ? ' selected' : ''}>Ferie</option>
      <option value="permesso"${tipoCorrente === 'permesso' ? ' selected' : ''}>Permesso</option>
      <option value="malattia"${tipoCorrente === 'malattia' ? ' selected' : ''}>Malattia</option>
      <option value="recupero_ore"${tipoCorrente === 'recupero_ore' ? ' selected' : ''}>Recupero ore</option>
    </select></td>`;
    html += `<td><input type="text" id="mod-desc-${r.id}" value="${(r.descrizione || '').replace(/"/g, '&quot;')}" class="edit-input" /></td>`;
    html += `<td><button class="btn-success" onclick="salvaModifica(\'${r.id}\')" style="margin-right:5px;"><i class="fas fa-save"></i></button>`;
    html += `<button class="btn-danger" onclick="eliminaRegistrazione(\'${r.id}\')"><i class="fas fa-trash"></i></button></td>`;
    html += '</tr>';

    if (commessa) {
      setTimeout(() => {
        const sel = document.getElementById('mod-commessa-' + r.id);
        if (sel) sel.value = commessa.id;
      }, 0);
    }
  });

  const bg = isOltre8 ? '#ffebee' : '#e8f5e9';
  const txt = isOltre8 ? '#d32f2f' : '#2e7d32';
  html += `<tr style="font-weight:bold;">
    <td colspan="3" style="text-align:right;background:${bg};color:${txt};">TOTALE GIORNATA (lavoro):</td>
    <td colspan="4" style="background:${bg};color:${txt};">${totaleGiornata.toFixed(2)}h ${isOltre8 ? '⚠️ > 8h' : ''}</td>
  </tr>`;
  html += '</tbody></table></div>';
  div.innerHTML = html;
}

async function salvaModifica(id) {
  // FIX: convertiamo l'ID in stringa per il confronto
  const registro = dati.registrazioni.find(r => String(r.id) === String(id));
  if (!registro) { mostraAvviso('❌ Registrazione non trovata'); return; }
  
  const nuovoTipo = document.getElementById('mod-tipo-' + id).value;
  const nuovaCommessa = document.getElementById('mod-commessa-' + id).value;
  const nuovaInizio = document.getElementById('mod-inizio-' + id).value;
  const nuovaFine = document.getElementById('mod-fine-' + id).value;
  const nuovaDesc = document.getElementById('mod-desc-' + id).value.trim();

  if (nuovoTipo === 'lavoro' || nuovoTipo === 'recupero_ore') {
    if (!nuovaCommessa) { mostraAvviso('❌ ' + t('commessa_obbligatoria')); return; }
    if (!nuovaInizio || !nuovaFine) { mostraAvviso('❌ Inserisci ora inizio e ora fine'); return; }
    if (nuovaInizio >= nuovaFine) { mostraAvviso('❌ L\'ora fine deve essere dopo l\'ora inizio'); return; }
    // Regola Adem 16/12/2026, applicata anche alla modifica admin:
    // se la registrazione e' di OGGI, l'ora di fine non puo' superare
    // l'ora attuale; date passate restano correggibili senza blocchi.
    const erroreFuturoMod = erroreOrarioFuturo(registro.data, nuovaFine, new Date());
    if (erroreFuturoMod) { mostraAvviso('❌ ' + erroreFuturoMod); return; }
    const sovrapposta = trovaSovrapposizione(registro.utente_id, registro.data, nuovaInizio, nuovaFine, registro.id);
    if (sovrapposta) { mostraAvviso('❌ ' + messaggioSovrapposizione(registro.data, sovrapposta)); return; }
  }

  const datiNuovi = {
    commessa_id: nuovaCommessa ? parseInt(nuovaCommessa) : null,
    tipo: nuovoTipo, ora_inizio: nuovaInizio, ora_fine: nuovaFine, descrizione: nuovaDesc
  };
  if ((nuovoTipo === 'lavoro' || nuovoTipo === 'recupero_ore')
      && nuovaInizio && nuovaFine && nuovaInizio !== '00:00') {
    const flagStraordinario = isStraordinarioRegistrazione(registro);
    datiNuovi.ore = calcolaOreLavoro(nuovaInizio, nuovaFine, flagStraordinario);
    datiNuovi.straordinario = flagStraordinario
      && datiNuovi.ore > calcolaOreLavoro(nuovaInizio, nuovaFine, false);
    if (datiNuovi.ore <= 0) {
      mostraAvviso('❌ Le ore si contano solo a mezz\'ore: servono almeno 27 minuti.');
      return;
    }
  } else {
    datiNuovi.ore = 0;
    datiNuovi.straordinario = false;
  }

  try {
    await regAggiorna(registro.id, datiNuovi);
    Object.assign(registro, datiNuovi);
    caricaRegistrazioniModifica();
    caricaCalendario();
    mostraAvviso('✅ Registrazione modificata!');
  } catch (err) {
    console.error('Errore modifica:', err);
    mostraAvviso('❌ Errore: ' + err.message);
  }
}

async function eliminaRegistrazione(id) {
  const reg = dati.registrazioni.find(r => String(r.id) === String(id));
  const dettaglio = reg ? ` ${reg.data || ''} ${reg.ora_inizio || ''}-${reg.ora_fine || ''}` : '';
  if (!(await confermaInApp(t('conferma_elimina_registrazione') + dettaglio))) return;
  try {
    await regCancella(id);
    dati.registrazioni = dati.registrazioni.filter(r => String(r.id) !== String(id));
    caricaRegistrazioniModifica();
    caricaCalendario();
    mostraEsitoAzione(t('eliminata_registrazione'));
  } catch (err) {
    mostraAvviso('❌ ' + t('errore_eliminazione') + ': ' + err.message);
  }
}

console.log('✅ script.js — PARTE 1/2 caricata');

function caricaCalendario() {
  const mese = parseInt(document.getElementById('cal-mese').value);
  const anno = parseInt(document.getElementById('cal-anno').value);
  const output = document.getElementById('calendario-output');
  if (!output) return;
  if (!anno) { output.innerHTML = '<p class="text-muted">Inserisci un anno valido</p>'; return; }

  const vistaScelta = document.querySelector('input[name="cal-vista"]:checked');
  if (vistaScelta && vistaScelta.value === 'dettagliato') { caricaCalendarioDettagliato(); return; }

  const isAdmin = utenteCorrente.ruolo === 'admin';
  const utenteFilter = isAdmin ? document.getElementById('cal-dipendente').value : utenteCorrente.username;
  const giorniMese = new Date(anno, mese, 0).getDate();

  let dipendentiDaMostrare = [];
  if (isAdmin) {
    dipendentiDaMostrare = utenteFilter
      ? dati.utenti.filter(u => u.username === utenteFilter)
      : dati.utenti.filter(u => u.ruolo === 'dipendente');
  } else {
    dipendentiDaMostrare = dati.utenti.filter(u => u.username === utenteCorrente.username);
  }

  const meseNome = t('mese_' + mese);
  // Totale mese calcolato e inserito subito nello stesso disegno:
  // prima arrivava dopo 50ms e spingeva giù tutta la tabella.
  let totaleGenerale = 0;
  const prefissoMese = `${anno}-${String(mese).padStart(2, '0')}`;
  registrazioniPerCalendario().forEach(r => {
    if (tipoRegistrazione(r) !== 'lavoro') return;
    if (!dataISO(r.data).startsWith(prefissoMese)) return;
    if (utenteCorrente.ruolo !== 'admin' && !registrazioneDiDipendente(r, utenteCorrente)) return;
    if (utenteCorrente.ruolo === 'admin' && utenteFilter && !registrazioneDiDipendente(r, dipendentiDaMostrare[0] || { username: utenteFilter })) return;
    totaleGenerale += oreRegistrazione(r);
  });
  let html = `<div class="box-totale-mese" style="background:#e8f5e9;border:2px solid #4CAF50;border-radius:10px;padding:8px 15px;margin-bottom:15px;text-align:center;"><h4 style="color:#2e7d32;margin:0;font-size:0.95em;">${t('cal_totale_mese')}${utenteFilter && dipendentiDaMostrare[0] ? ' — ' + dipendentiDaMostrare[0].nome + ' ' + dipendentiDaMostrare[0].cognome : ''}: ${meseNome} ${anno}</h4><p style="margin:2px 0;font-size:1.1em;"><strong>${totaleGenerale.toFixed(2)} ${t('cal_ore_lavorate')}</strong></p></div>`;
  html += `<h4 style="margin-bottom:15px;color:#333;">${meseNome} ${anno}</h4>`;

  html += `
    <div class="legenda-calendario-compatta">
      <span><span class="quadratino" style="background:#E8F5E9;border:1px solid #4CAF50;"></span> ${t('cal_legend_lavorato')}</span>
      <span><span class="quadratino" style="background:#E3F2FD;border:1px solid #2196F3;"></span> ${t('cal_legend_ferie')}</span>
      <span><span class="quadratino" style="background:#FFF3E0;border:1px solid #FF9800;"></span> ${t('cal_legend_permesso')}</span>
      <span><span class="quadratino" style="background:#FFEBEE;border:1px solid #f44336;"></span> ${t('cal_legend_malattia')}</span>
      <span><span class="quadratino" style="background:#fff3cd;border:1px solid #ffc107;"></span> ${t('cal_legend_recupero')}</span>
      <span><span class="quadratino" style="background:#ffebee;border:1px solid #d32f2f;"></span> ${t('cal_legend_straordinario')}</span>
      <span><span class="quadratino" style="background:#f5f5f5;border:1px dashed #999;"></span> ${t('cal_legend_assente')}</span>
    </div>`;

  if (dipendentiDaMostrare.length === 0) {
    html += '<p class="text-muted">Nessun dipendente trovato</p>';
    if (_ultimoHtmlCalendario !== html) {
      _ultimoHtmlCalendario = html;
      output.innerHTML = html;
    }
    return;
  }

  html += '<div class="cal-tabella-scroll" style="overflow-x:auto;"><table class="cal-tabella" style="width:100%;border-collapse:collapse;font-size:0.8em;"><thead><tr>';
  html += `<th rowspan="2" class="cal-nome-sticky" style="padding:5px;border:1px solid #ddd;background:#00695C;color:white;min-width:92px;max-width:110px;vertical-align:middle;">${t('cal_dipendente')}</th>`;
  
  const giorniSett = tGiorniSettimana();
  
  // 1. CICLO DEI GIORNI
  for (let g = 1; g <= giorniMese; g++) {
    const gs = new Date(anno, mese - 1, g).getDay();
    const wk = gs === 0 || gs === 6;
    html += `<th style="padding:4px;border:1px solid #ddd;text-align:center;background:${wk ? '#f5f5f5' : 'white'};min-width:31px;font-size:0.8em;font-weight:bold;color:#00695C;">${g}</th>`;
  }
  
  // ⭐ 2. INTESTAZIONE TOTALE (MESSA ALLA FINE)
  html += `<th rowspan="2" style="padding:8px;border:1px solid #ddd;background:#00695C;color:white;min-width:60px;vertical-align:middle;">Totale</th>`;
  
  html += '</tr><tr>';
  
  // 3. SECONDA RIGA (GIORNI SETTIMANA)
  for (let g = 1; g <= giorniMese; g++) {
    const gs = new Date(anno, mese - 1, g).getDay();
    const wk = gs === 0 || gs === 6;
    html += `<th style="padding:4px;border:1px solid #ddd;text-align:center;background:${wk ? '#f5f5f5' : 'white'};min-width:31px;font-size:0.65em;font-weight:normal;color:#888;">${giorniSett[gs]}</th>`;
  }
  html += '</tr></thead><tbody>';

  const registrazioniPulite = registrazioniPerCalendario();

  dipendentiDaMostrare.forEach(dip => {
    html += `<tr><td class="cal-nome-sticky" style="padding:4px 6px;border:1px solid #ddd;font-weight:600;background:#f8f9fa;"><strong>${dip.nome} ${dip.cognome}</strong></td>`;
    let totaleOre = 0;

    // 4. CELLE DEI GIORNI
    for (let g = 1; g <= giorniMese; g++) {
      const data = `${anno}-${String(mese).padStart(2, '0')}-${String(g).padStart(2, '0')}`;
      const gs = new Date(anno, mese - 1, g).getDay();
      const wk = gs === 0 || gs === 6;
      const registrazioni = registrazioniPulite.filter(r => registrazioneDiDipendente(r, dip) && dataISO(r.data) === data);

      let cella = '';
      let bg = 'white';

      if (registrazioni.length > 0) {
        const haFerie = registrazioni.some(r => tipoRegistrazione(r) === 'ferie');
        const haPermesso = registrazioni.some(r => tipoRegistrazione(r) === 'permesso');
        const haMalattia = registrazioni.some(r => tipoRegistrazione(r) === 'malattia');
        const haRecupero = registrazioni.some(r => r.recupero === true);
        const haStraordinario = registrazioni.some(r => isStraordinarioRegistrazione(r));
        const haLavoro = registrazioni.some(r => tipoRegistrazione(r) === 'lavoro');

        if (haFerie) { cella = 'F'; bg = '#E3F2FD'; }
        else if (haPermesso) {
          let oreLav = 0;
          registrazioni.forEach(r => {
            if (tipoRegistrazione(r) === 'lavoro' && r.ora_inizio && r.ora_fine) {
              const [h1, m1] = r.ora_inizio.split(':').map(Number);
              const [h2, m2] = r.ora_fine.split(':').map(Number);
              oreLav += oreRegistrazione(r);
            }
          });
          if (oreLav > 0) { cella = 'P/' + oreLav.toFixed(1) + 'h'; totaleOre += oreLav; }
          else cella = 'P';
          bg = '#FFF3E0';
        }
        else if (haMalattia) { cella = 'M'; bg = '#FFEBEE'; }
        else if (haRecupero) {
          let oreG = 0;
          registrazioni.forEach(r => {
            if (tipoRegistrazione(r) === 'lavoro' && r.ora_inizio && r.ora_fine) {
              const [h1, m1] = r.ora_inizio.split(':').map(Number);
              const [h2, m2] = r.ora_fine.split(':').map(Number);
              oreG += oreRegistrazione(r);
            }
          });
          cella = oreG.toFixed(1) + 'h'; bg = '#fff3cd'; totaleOre += oreG;
        }
        else if (haLavoro) {
          let oreG = 0;
          registrazioni.forEach(r => {
            if (tipoRegistrazione(r) === 'lavoro' && r.ora_inizio && r.ora_fine) {
              const [h1, m1] = r.ora_inizio.split(':').map(Number);
              const [h2, m2] = r.ora_fine.split(':').map(Number);
              oreG += oreRegistrazione(r);
            }
          });
          if (haStraordinario) { cella = oreG.toFixed(1) + 'h ⭐'; bg = '#ffebee'; }
          else { cella = oreG.toFixed(1) + 'h'; bg = '#E8F5E9'; }
          totaleOre += oreG;
        }
      } else {
        if (wk) { cella = '/'; bg = '#f5f5f5'; }
        else {
          const haRichiestaApprovata = dati.richieste.some(r =>
            richiestaDiDipendente(r, dip) && r.stato === 'approvata' &&
            r.data_inizio <= data && r.data_fine >= data
          );
          if (haRichiestaApprovata) {
            const richiesta = dati.richieste.find(r =>
              richiestaDiDipendente(r, dip) && r.stato === 'approvata' &&
              r.data_inizio <= data && r.data_fine >= data
            );
            if (richiesta) {
              if (richiesta.tipo === 'ferie') { cella = 'F'; bg = '#E3F2FD'; }
              else if (richiesta.tipo === 'permesso') { cella = 'P'; bg = '#FFF3E0'; }
              else if (richiesta.tipo === 'malattia') { cella = 'M'; bg = '#FFEBEE'; }
              else if (richiesta.tipo === 'recupero_ore') {
                const oreRec = calcolaOreLavoro(richiesta.ora_inizio, richiesta.ora_fine, false);
                cella = oreRec.toFixed(1) + 'h'; bg = '#fff3cd';
              }
            }
          } else {
            const oggi = new Date(); oggi.setHours(0, 0, 0, 0);
            const dataGiorno = new Date(data + 'T00:00:00');
            if (dataGiorno > oggi) { cella = ''; bg = 'white'; }
            else { cella = 'A'; bg = '#f5f5f5'; }
          }
        }
      }

      if (wk && cella === '') { cella = '/'; bg = '#f5f5f5'; }
      const border = cella === 'A' ? '2px dashed #999' : '1px solid #ddd';
      html += `<td style="padding:6px;border:${border};text-align:center;background:${bg};font-weight:${cella === 'A' ? 'bold' : 'normal'};color:${cella === 'A' ? '#d32f2f' : '#333'};">${cella}</td>`;
    }

    // ⭐ 5. CELLA DEL TOTALE (MESSA ALLA FINE)
    const isOltre8 = totaleOre > 8;
    html += `<td style="padding:6px 10px;border:1px solid #ddd;text-align:center;font-weight:bold;background:${isOltre8 ? '#ffebee' : '#e8f5e9'};color:${isOltre8 ? '#d32f2f' : '#2e7d32'};">${totaleOre.toFixed(1)}h${isOltre8 ? ' ⚠️' : ''}</td></tr>`;
  });

  html += '</tbody></table></div>';
  // Stesso HTML già a schermo: non toccare il DOM. È il caso del
  // refresh con dati freschi identici alla cache.
  if (_ultimoHtmlCalendario === html && output.querySelector('.cal-tabella')) return;
  const scrollPrima = output.querySelector('.cal-tabella-scroll');
  const scrollLeftPrima = scrollPrima ? scrollPrima.scrollLeft : null;
  _ultimoHtmlCalendario = html;
  _ultimoHtmlCalendarioDettagliato = null;
  output.innerHTML = html;
  const scrollBox = output.querySelector('.cal-tabella-scroll');
  if (scrollBox) {
    const chiaveScroll = [mese, anno, utenteFilter || '', utenteCorrente.username].join('|');
    if (scrollLeftPrima !== null && _chiaveScrollCalendario === chiaveScroll) {
      // Re-render con dati cambiati: stessa posizione, niente salto.
      scrollBox.scrollLeft = scrollLeftPrima;
    } else {
      // Prima apertura su questo mese/filtro: settimana corrente,
      // impostata subito (niente requestAnimationFrame tardivo).
      const oggi = new Date();
      if (mese === oggi.getMonth() + 1 && anno === oggi.getFullYear()) {
        const colonnaGiorno = 31;
        const nomeLarghezza = 98;
        scrollBox.scrollLeft = Math.max(0, nomeLarghezza + (oggi.getDate() - 4) * colonnaGiorno - scrollBox.clientWidth / 2);
      }
      _chiaveScrollCalendario = chiaveScroll;
    }
  }
}

function mostraTotaliMese() {
  if (!utenteCorrente) return;
  const mese = parseInt(document.getElementById('cal-mese').value);
  const anno = parseInt(document.getElementById('cal-anno').value);
  if (!mese || !anno) return;

  const meseNome = t('mese_' + mese);
  let totaleGenerale = 0;
  const utenteFilter = utenteCorrente.ruolo === 'admin' ? (document.getElementById('cal-dipendente')?.value || '') : utenteCorrente.username;
  const dipFiltrato = utenteFilter ? dati.utenti.find(u => u.username === utenteFilter) : null;
  const prefissoMese = `${anno}-${String(mese).padStart(2, '0')}`;
  registrazioniPerCalendario().forEach(r => {
    if (tipoRegistrazione(r) !== 'lavoro') return;
    if (!dataISO(r.data).startsWith(prefissoMese)) return;
    if (utenteCorrente.ruolo !== 'admin' && !registrazioneDiDipendente(r, utenteCorrente)) return;
    if (utenteCorrente.ruolo === 'admin' && utenteFilter && !registrazioneDiDipendente(r, dipFiltrato || { username: utenteFilter })) return;
    totaleGenerale += oreRegistrazione(r);
  });

  const container = document.getElementById('calendario-output');
  if (container) {
    const titolo = `${t('cal_totale_mese')}${dipFiltrato ? ' — ' + dipFiltrato.nome + ' ' + dipFiltrato.cognome : ''}: ${meseNome} ${anno}`;
    const valore = `${totaleGenerale.toFixed(2)} ${t('cal_ore_lavorate')}`;
    const box = container.querySelector('.box-totale-mese');
    if (box) {
      // Già presente (disegnato insieme alla tabella): aggiorna
      // solo i testi se cambiati, mai reinserirlo spostando tutto.
      const h4 = box.querySelector('h4');
      const strong = box.querySelector('strong');
      if (h4 && h4.textContent !== titolo) h4.textContent = titolo;
      if (strong && strong.textContent !== valore) strong.textContent = valore;
      return;
    }
    const totaliHTML = `<div class="box-totale-mese" style="background:#e8f5e9;border:2px solid #4CAF50;border-radius:10px;padding:8px 15px;margin-bottom:15px;text-align:center;"><h4 style="color:#2e7d32;margin:0;font-size:0.95em;">${titolo}</h4><p style="margin:2px 0;font-size:1.1em;"><strong>${valore}</strong></p></div>`;
    container.insertAdjacentHTML('afterbegin', totaliHTML);
    _ultimoHtmlCalendario = null;
  }
}

function cambiaVistaCalendario() { caricaCalendario(); }

// ============================================
// CALENDARIO DETTAGLIATO
// ============================================
function caricaCalendarioDettagliato() {
  const mese = parseInt(document.getElementById('cal-mese').value);
  const anno = parseInt(document.getElementById('cal-anno').value);
  const output = document.getElementById('calendario-output');
  if (!mese || !anno) { output.innerHTML = '<p class="text-muted">Seleziona mese e anno</p>'; return; }

  const isAdmin = utenteCorrente.ruolo === 'admin';
  let dipendentiDaMostrare = [];
  if (isAdmin) {
    const filtroDip = document.getElementById('cal-dipendente').value;
    dipendentiDaMostrare = filtroDip
      ? dati.utenti.filter(u => u.username === filtroDip)
      : dati.utenti.filter(u => u.ruolo === 'dipendente');
  } else {
    dipendentiDaMostrare = dati.utenti.filter(u => u.username === utenteCorrente.username);
  }

  if (dipendentiDaMostrare.length === 0) { output.innerHTML = '<p class="text-muted">Nessun dipendente trovato</p>'; return; }

  const giorniMese = new Date(anno, mese, 0).getDate();
  const mesePadded = String(mese).padStart(2, '0');
  const meseNome = t('mese_' + mese);
  const giorniSett = tGiorniSettimana();

  let html = '';
  let totaleMese = 0, registrazioniTotali = 0, giorniLavorati = 0;
  const registrazioniPulite = registrazioniPerCalendario();

  dipendentiDaMostrare.forEach((dip, idxDip) => {
    let htmlDip = '';
    let totaleMeseDip = 0, registrazioniDip = 0, giorniLavoratiDip = 0;

    for (let g = 1; g <= giorniMese; g++) {
      const data = `${anno}-${mesePadded}-${String(g).padStart(2, '0')}`;
      const dataObj = new Date(data + 'T00:00:00');
      const gs = dataObj.getDay();
      const wk = gs === 0 || gs === 6;

      const registrazioni = registrazioniPulite.filter(r => registrazioneDiDipendente(r, dip) && dataISO(r.data) === data);
      const richiesta = dati.richieste.find(r =>
        richiestaDiDipendente(r, dip) && r.stato === 'approvata' &&
        r.data_inizio <= data && r.data_fine >= data
      );

      if (wk && registrazioni.length === 0 && !richiesta) continue;

      if (!wk && registrazioni.length === 0 && !richiesta) {
        const oggi = new Date(); oggi.setHours(0, 0, 0, 0);
        if (dataObj < oggi) {
          htmlDip += `<div class="giorno-dettaglio"><div class="giorno-dettaglio-header"><h4><i class="fas fa-calendar-day"></i> ${g} ${meseNome} ${anno} <span class="giorno-nome">(${giorniSett[gs]})</span></h4><span class="giorno-totale">⬜ ASSENTE</span></div></div>`;
        }
        continue;
      }

      // ✅ FIX: Mostra il permesso SOLO se non ci sono già ore registrate per quel giorno
      const haLavoro = registrazioni.some(r => tipoRegistrazione(r) === 'lavoro');
      
      if (richiesta && richiesta.tipo !== 'permesso' && !haLavoro) {
        const emoji = { ferie: '🏖️', permesso: '📋', malattia: '🤒', recupero_ore: '⏰' };
        const tipo = richiesta.tipo === 'recupero_ore' ? 'RECUPERO ORE' : richiesta.tipo.toUpperCase();
        const emojiChar = emoji[richiesta.tipo] || '📌';
        const protocolloHTML = (richiesta.tipo === 'malattia' && richiesta.protocollo)
          ? `<br><span style="font-size:0.85em;color:#00695C;font-weight:bold;">📄 Protocollo: ${richiesta.protocollo}</span>` : '';
        htmlDip += `<div class="giorno-dettaglio"><div class="giorno-dettaglio-header"><h4><i class="fas fa-calendar-day"></i> ${g} ${meseNome} ${anno} <span class="giorno-nome">(${giorniSett[gs]})</span></h4><span class="giorno-totale">${emojiChar} ${tipo}</span></div><div class="table-wrapper" style="margin-top:0;border:none;"><table><tbody><tr class="riga-speciale-giorno ${richiesta.tipo}"><td>${emojiChar} <strong>${tipo}</strong>${richiesta.note ? ' - ' + richiesta.note : ''}${protocolloHTML}</td></tr></tbody></table></div></div>`;
        continue;
      }

      // ⭐ FIX: Se c'è un permesso/ferie/malattia ma non ci sono ore di lavoro, mostra solo la riga speciale
      const regSpeciale = registrazioni.find(r => 
        ['malattia','ferie','permesso'].includes(tipoRegistrazione(r))
      );

      if (regSpeciale && !haLavoro) {
        const emoji = { ferie: '🏖️', permesso: '📋', malattia: '🤒' };
        const tipo = regSpeciale.tipo.toUpperCase();
        const emojiChar = emoji[regSpeciale.tipo] || '📌';
        
        const richiestaCollegata = dati.richieste.find(r =>
          r.utente_id === dip.username &&
          r.stato === 'approvata' &&
          r.tipo === regSpeciale.tipo &&
          r.data_inizio <= data && r.data_fine >= data
        );
        
        const protocolloHTML = (regSpeciale.tipo === 'malattia' && richiestaCollegata && richiestaCollegata.protocollo) 
          ? `<br><span style="font-size:0.9em;color:#00695C;font-weight:bold;">📄 Protocollo: ${richiestaCollegata.protocollo}</span>` 
          : '';
        
        htmlDip += `<div class="giorno-dettaglio">`;
        htmlDip += `<div class="giorno-dettaglio-header">`;
        htmlDip += `<h4><i class="fas fa-calendar-day"></i> ${g} ${meseNome} ${anno} <span class="giorno-nome">(${giorniSett[gs]})</span></h4>`;
        htmlDip += `<span class="giorno-totale">${emojiChar} ${tipo}</span>`;
        htmlDip += `</div>`;
        htmlDip += `<div class="table-wrapper" style="margin-top:0;border:none;">`;
        htmlDip += `<table><tbody>`;
        htmlDip += `<tr class="riga-speciale-giorno ${regSpeciale.tipo}">`;
        htmlDip += `<td><span class="icona-tipo">${emojiChar}</span> <strong>${tipo}</strong>`;
        if (regSpeciale.descrizione) htmlDip += ` - ${regSpeciale.descrizione}`;
        htmlDip += `${protocolloHTML}`;
        htmlDip += `</td></tr>`;
        htmlDip += `</tbody></table></div>`;
        htmlDip += `</div>`;
        continue;
      }

      let totaleGiorno = 0;
      registrazioni.sort((a, b) => (a.ora_inizio || '').localeCompare(b.ora_inizio || ''));
      registrazioni.forEach(r => {
        if (tipoRegistrazione(r) === 'lavoro' && r.ora_inizio && r.ora_fine) {
          const [h1, m1] = r.ora_inizio.split(':').map(Number);
          const [h2, m2] = r.ora_fine.split(':').map(Number);
          totaleGiorno += oreRegistrazione(r);
        }
      });

      registrazioniDip += registrazioni.length;
      totaleMeseDip += totaleGiorno;
      if (totaleGiorno > 0) giorniLavoratiDip++;

      const isOltre8 = totaleGiorno > 8;
      const bgHeader = isOltre8 ? '#b71c1c' : '#00695C';
      htmlDip += `<div class="giorno-dettaglio"><div class="giorno-dettaglio-header" style="background:${bgHeader};"><h4><i class="fas fa-calendar-day"></i> ${g} ${meseNome} ${anno} <span class="giorno-nome">(${giorniSett[gs]})</span></h4><span class="giorno-totale">${totaleGiorno.toFixed(2)}h${isOltre8 ? ' ⚠️' : ''}</span></div>`;
      htmlDip += `<div class="table-wrapper" style="margin-top:0;border:none;"><table><thead><tr><th>Commessa</th><th>Inizio</th><th>Fine</th><th>Ore</th><th>Descrizione</th></tr></thead><tbody>`;
      registrazioni.forEach(r => {
        const commessa = dati.commesse.find(c => c.id === r.commessa_id);
        const [h1, m1] = r.ora_inizio.split(':').map(Number);
        const [h2, m2] = r.ora_fine.split(':').map(Number);
        const ore = oreRegistrazione(r);
        const isStr = isStraordinarioRegistrazione(r) ? ' ⭐' : '';
        const isRec = r.recupero ? ' ⏰' : '';
        htmlDip += `<tr><td><strong>${commessa?.nome || 'N/A'}</strong></td><td>${r.ora_inizio || '-'}</td><td>${r.ora_fine || '-'}</td><td><strong>${ore.toFixed(2)}h${isStr}${isRec}</strong></td><td>${r.descrizione || '-'}</td></tr>`;
      });
      htmlDip += `</tbody></table></div></div>`;
    }

    if (isAdmin) {
      html += `<div class="calendario-dettagliato-info" style="margin-top:${idxDip > 0 ? '30px' : '0'};">
        <h3><i class="fas fa-user"></i> ${dip.nome} ${dip.cognome}</h3>
        <div class="info-totali">
          <span>📊 ${registrazioniDip} registrazioni</span>
          <span>📅 ${giorniLavoratiDip} giorni lavorati</span>
          <span>⏱️ Totale: ${totaleMeseDip.toFixed(2)}h</span>
        </div>
      </div>`;
    }

    if (htmlDip === '') {
      html += `<p class="text-muted" style="margin-bottom:20px;">Nessuna registrazione per ${dip.nome} ${dip.cognome} in questo mese.</p>`;
    } else html += htmlDip;

    totaleMese += totaleMeseDip;
    registrazioniTotali += registrazioniDip;
    giorniLavorati += giorniLavoratiDip;
  });

  let headerHTML = '';
  if (!isAdmin) {
    headerHTML = `<div class="calendario-dettagliato-info"><h3><i class="fas fa-chart-bar"></i> Riepilogo ${meseNome} ${anno}</h3><div class="info-totali"><span>📊 ${registrazioniTotali} registrazioni</span><span>📅 ${giorniLavorati} giorni lavorati</span><span>⏱️ Totale: ${totaleMese.toFixed(2)}h</span></div></div>`;
  } else {
    headerHTML = `<div class="calendario-dettagliato-info"><h3><i class="fas fa-chart-bar"></i> Riepilogo ${meseNome} ${anno} — ${dipendentiDaMostrare.length} dipendenti</h3><div class="info-totali"><span>📊 ${registrazioniTotali} registrazioni totali</span><span>⏱️ Totale: ${totaleMese.toFixed(2)}h</span></div></div>`;
  }
  const htmlCompleto = headerHTML + html;
  if (_ultimoHtmlCalendarioDettagliato === htmlCompleto && output.innerHTML) return;
  _ultimoHtmlCalendarioDettagliato = htmlCompleto;
  _ultimoHtmlCalendario = null;
  output.innerHTML = htmlCompleto;
}

// ============================================
// COMMESSE — analisi dettaglio
// ============================================
function mostraAggiungiCommessa() {
  document.getElementById('commesse-menu').style.display = 'none';
  document.getElementById('commesse-aggiungi').style.display = 'block';
  document.getElementById('commesse-analizza').style.display = 'none';
  caricaListaCommesse(); aggiornaAnteprimaCommessa();
}
function mostraAnalizzaCommessa() {
  document.getElementById('commesse-menu').style.display = 'none';
  document.getElementById('commesse-aggiungi').style.display = 'none';
  document.getElementById('commesse-analizza').style.display = 'block';
  const select = document.getElementById('analizza-commessa-select');
  select.innerHTML = '<option value="">-- Seleziona --</option>';
  dati.commesse.forEach(c => { select.innerHTML += '<option value="' + c.id + '">' + nmEscapaHtml(nomeCommessaDisplay(c)) + '</option>'; });
}
function tornaMenuCommesse() {
  document.getElementById('commesse-menu').style.display = 'block';
  document.getElementById('commesse-aggiungi').style.display = 'none';
  document.getElementById('commesse-analizza').style.display = 'none';
}
function caricaAnalisiCommessa() {
  const id = parseInt(document.getElementById('analizza-commessa-select').value);
  if (!id) return;
  apriDettaglioCommessa(id);
}
function apriDettaglioCommessa(id) {
  const commessa = dati.commesse.find(c => c.id === id);
  if (!commessa) { mostraAvviso('❌ Commessa non trovata'); return; }
  commessaCorrenteDettaglio = id;
  filtriCommessa = { dataInizio: '', dataFine: '', ricerca: '', dipendenti: [] };
  document.getElementById('dettaglio-commessa-nome').textContent = nomeCommessaDisplay(commessa);
  const dataCreazione = commessa.data_creazione ? new Date(commessa.data_creazione).toLocaleDateString('it-IT') : 'N/D';
  document.getElementById('dettaglio-commessa-data').textContent = 'Creata il ' + dataCreazione;
  document.getElementById('filtro-data-inizio').value = '';
  document.getElementById('filtro-data-fine').value = '';
  document.getElementById('filtro-ricerca').value = '';
  popolaFiltroDipendenti();
  document.getElementById('modal-dettaglio-commessa').classList.add('active');
  applicaFiltriCommessa();
}
function popolaFiltroDipendenti() {
  const container = document.getElementById('filtro-dipendenti');
  container.innerHTML = '';
  const utentiConReg = [...new Set(dati.registrazioni.filter(r => r.commessa_id === commessaCorrenteDettaglio).map(r => r.utente_id))];
  if (utentiConReg.length === 0) { container.innerHTML = '<p class="text-muted" style="margin:0;">Nessun dipendente con registrazioni</p>'; return; }
  utentiConReg.forEach(username => {
    const utente = dati.utenti.find(u => u.username === username);
    if (!utente) return;
    const item = document.createElement('div');
    item.className = 'filtro-dipendente-item';
    item.dataset.username = username;
    item.innerHTML = `<i class="fas fa-user"></i> <span>${utente.nome} ${utente.cognome}</span>`;
    item.onclick = function () {
      const idx = filtriCommessa.dipendenti.indexOf(username);
      if (idx > -1) { filtriCommessa.dipendenti.splice(idx, 1); this.classList.remove('attivo'); }
      else { filtriCommessa.dipendenti.push(username); this.classList.add('attivo'); }
      applicaFiltriCommessa();
    };
    container.appendChild(item);
  });
}
function applicaFiltriCommessa() {
  if (!commessaCorrenteDettaglio) return;
  filtriCommessa.dataInizio = document.getElementById('filtro-data-inizio').value;
  filtriCommessa.dataFine = document.getElementById('filtro-data-fine').value;
  filtriCommessa.ricerca = document.getElementById('filtro-ricerca').value.toLowerCase().trim();

  let registrazioni = dati.registrazioni.filter(r => r.commessa_id === commessaCorrenteDettaglio && r.tipo === 'lavoro');
  if (filtriCommessa.dataInizio) registrazioni = registrazioni.filter(r => r.data >= filtriCommessa.dataInizio);
  if (filtriCommessa.dataFine) registrazioni = registrazioni.filter(r => r.data <= filtriCommessa.dataFine);
  if (filtriCommessa.dipendenti.length > 0) registrazioni = registrazioni.filter(r => filtriCommessa.dipendenti.includes(r.utente_id));
  if (filtriCommessa.ricerca) {
    registrazioni = registrazioni.filter(r => {
      const utente = dati.utenti.find(u => u.username === r.utente_id);
      const nome = utente ? (utente.nome + ' ' + utente.cognome).toLowerCase() : '';
      return nome.includes(filtriCommessa.ricerca) ||
             (r.descrizione || '').toLowerCase().includes(filtriCommessa.ricerca) ||
             (r.data || '').includes(filtriCommessa.ricerca);
    });
  }
  registrazioni.sort((a, b) => b.data.localeCompare(a.data));

  document.getElementById('dettaglio-contatore').textContent = `📊 ${registrazioni.length} registrazioni visualizzate`;
  const perDipendente = {};
  registrazioni.forEach(r => { if (!perDipendente[r.utente_id]) perDipendente[r.utente_id] = []; perDipendente[r.utente_id].push(r); });
  const output = document.getElementById('dettaglio-commessa-output');
  if (registrazioni.length === 0) { output.innerHTML = '<p class="text-muted">Nessuna registrazione trovata con i filtri applicati.</p>'; return; }

  let html = '';
  let totaleGenerale = 0;
  Object.keys(perDipendente).forEach(username => {
    const utente = dati.utenti.find(u => u.username === username);
    const nome = utente ? utente.nome + ' ' + utente.cognome : username;
    let tot = 0;
    html += `<div class="gruppo-dipendente"><div class="gruppo-dipendente-header"><h4><i class="fas fa-user"></i> ${nome}</h4>`;
    perDipendente[username].forEach(r => { tot += oreRegistrazione(r); });
    html += `<span class="subtotale">${tot.toFixed(2)}h</span></div>`;
    html += `<div class="table-wrapper" style="margin-top:0;border:none;"><table><thead><tr><th>Data</th><th>Commessa</th><th>Inizio</th><th>Fine</th><th>Ore</th><th>Descrizione</th></tr></thead><tbody>`;
    perDipendente[username].forEach(r => {
      const c = dati.commesse.find(c => c.id === r.commessa_id);
      const [h1, m1] = r.ora_inizio.split(':').map(Number);
      const [h2, m2] = r.ora_fine.split(':').map(Number);
      const ore = oreRegistrazione(r);
      const isStr = isStraordinarioRegistrazione(r) ? ' ⭐' : '';
      const isRec = r.recupero ? ' ⏰' : '';
      html += `<tr><td>${r.data}</td><td><strong>${c?.nome || 'N/A'}</strong></td><td>${r.ora_inizio}</td><td>${r.ora_fine}</td><td><strong>${ore.toFixed(2)}h${isStr}${isRec}</strong></td><td>${r.descrizione || '-'}</td></tr>`;
    });
    html += `</tbody></table></div></div>`;
    totaleGenerale += tot;
  });
  html += `<div class="totale-generale"><i class="fas fa-calculator"></i> TOTALE GENERALE: ${totaleGenerale.toFixed(2)}h</div>`;
  output.innerHTML = html;
}
function resetFiltriCommessa() {
  filtriCommessa = { dataInizio: '', dataFine: '', ricerca: '', dipendenti: [] };
  document.getElementById('filtro-data-inizio').value = '';
  document.getElementById('filtro-data-fine').value = '';
  document.getElementById('filtro-ricerca').value = '';
  document.querySelectorAll('.filtro-dipendente-item').forEach(item => item.classList.remove('attivo'));
  applicaFiltriCommessa();
}
function chiudiDettaglioCommessa() {
  document.getElementById('modal-dettaglio-commessa').classList.remove('active');
  commessaCorrenteDettaglio = null;
}

// ============================================
// EXPORT PDF COMMESSA — FIX #6
// ============================================
async function esportaPDFCommessa() {
  if (!commessaCorrenteDettaglio) { mostraAvviso('❌ Nessuna commessa selezionata'); return; }
  const commessa = dati.commesse.find(c => c.id === commessaCorrenteDettaglio);
  if (!commessa) return;
  const content = document.getElementById('dettaglio-commessa-output').innerHTML;
  if (!content || content.includes('Nessuna registrazione')) { mostraAvviso('⚠️ Nessuna registrazione da esportare'); return; }

  let infoFiltri = '';
  if (filtriCommessa.dataInizio || filtriCommessa.dataFine) {
    infoFiltri += `Periodo: `;
    if (filtriCommessa.dataInizio) infoFiltri += `dal ${filtriCommessa.dataInizio} `;
    if (filtriCommessa.dataFine) infoFiltri += `al ${filtriCommessa.dataFine}`;
    infoFiltri += ' · ';
  }
  if (filtriCommessa.dipendenti.length > 0) {
    infoFiltri += `Dipendenti: ${filtriCommessa.dipendenti.map(u => {
      const ut = dati.utenti.find(x => x.username === u);
      return ut ? ut.nome + ' ' + ut.cognome : u;
    }).join(', ')} · `;
  }
  if (filtriCommessa.ricerca) infoFiltri += `Ricerca: "${filtriCommessa.ricerca}"`;
  infoFiltri = infoFiltri.replace(/·\s*$/, '').trim();

  const dataCreazione = commessa.data_creazione ? new Date(commessa.data_creazione).toLocaleDateString('it-IT') : 'N/D';
  const logoHTML = document.querySelector('.logo-small')?.outerHTML || '<h2 style="color:#00695C;">MEC-ROY srls</h2>';
  const btnEsporta = event?.target?.closest('button');
  const testoOrig = btnEsporta ? btnEsporta.innerHTML : '';
  if (btnEsporta) { btnEsporta.disabled = true; btnEsporta.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Generazione...'; }

  const container = document.createElement('div');
  container.style.cssText = 'position:fixed;left:-99999px;top:0;width:1200px;background:white;padding:25px;font-family:Arial,sans-serif;';
  container.innerHTML = `
    <style>
      table { width:100%; border-collapse:collapse; font-size:11px; margin-bottom:15px; }
      th, td { border:1px solid #ddd; padding:6px 8px; text-align:left; }
      th { background:#00695C; color:white; font-weight:bold; }
      tr:nth-child(even) td { background:#f9f9f9; }
      .header { display:flex; align-items:center; justify-content:space-between; padding-bottom:12px; border-bottom:3px solid #00695C; margin-bottom:18px; }
      .header-left { display:flex; align-items:center; gap:10px; }
      .header-left h2 { color:#00695C; margin:0; font-size:20px; }
      .header-right { text-align:right; font-size:10px; line-height:1.5; color:#333; }
      .header-right .commercialista-nome { font-weight:700; font-size:11px; color:#00695C; }
      .titolo-report { text-align:center; margin:15px 0; }
      .titolo-report h2 { color:#00695C; margin:0; font-size:18px; }
      .titolo-report h3 { color:#333; margin:5px 0 0 0; font-size:14px; }
      .titolo-report p { color:#888; font-size:11px; margin:5px 0; }
      .info-filtri { background:#f8f9fa; padding:10px; border-radius:6px; margin-bottom:15px; font-size:11px; color:#555; }
      .footer { text-align:center; padding:10px 0; border-top:2px solid #ddd; margin-top:20px; color:#888; font-size:10px; }
      .gruppo-dipendente { margin-bottom:20px; }
      .gruppo-dipendente-header { background:#00695C; color:white; padding:8px 12px; border-radius:6px 6px 0 0; display:flex; justify-content:space-between; }
      .gruppo-dipendente-header h4 { margin:0; color:white; font-size:13px; }
      .subtotale { background:rgba(255,255,255,0.2); padding:2px 10px; border-radius:10px; font-weight:bold; font-size:12px; }
      .totale-generale { background:#fff3cd; border:2px solid #ffc107; padding:12px; text-align:center; font-weight:bold; border-radius:8px; color:#856404; font-size:14px; }
    </style>
    <div class="header">
      <div class="header-left">${logoHTML}</div>
      <div class="header-right">
        <div class="commercialista-nome">Dott.ssa ELENA ROBERTI</div>
        <div>Studio Elaborazione Paghe</div>
        <div>Piazza I.Alpi, 1 42019 Scandiano (RE)</div>
        <div>Tel 0522 856515</div>
        <div>elenaroberti@studiocostetti.com</div>
      </div>
    </div>
    <div class="titolo-report">
      <h2>REPORT COMMESSA</h2>
      <h3>${commessa.nome}</h3>
      <p>Data creazione: ${dataCreazione} · Generato il ${new Date().toLocaleDateString('it-IT')}</p>
    </div>
    ${infoFiltri ? `<div class="info-filtri"><strong>🔍 Filtri applicati:</strong> ${infoFiltri}</div>` : ''}
    <div>${content}</div>
    <div class="footer">MEC-ROY srls - Documento generato automaticamente</div>`;
  document.body.appendChild(container);

  try {
    await caricaLibrerieLazy(['jspdf', 'html2canvas']);
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    await generaPDFMultipagina(pdf, container, 210, 297, 8, 'portrait');
    document.body.removeChild(container);
    await scaricaOCondividiPDF(pdf, `Report_Commessa_${commessa.nome.replace(/\s+/g, '_')}.pdf`);
  } catch (err) {
    console.error('❌ Errore PDF Commessa:', err);
    if (document.body.contains(container)) document.body.removeChild(container);
    mostraAvviso('❌ Errore: ' + err.message);
  } finally {
    if (btnEsporta) { btnEsporta.disabled = false; btnEsporta.innerHTML = testoOrig; }
  }
}

// ============================================
// DETTAGLIO DIPENDENTE (admin)
// ============================================
function apriDettaglioDipendente(username) {
  const utente = dati.utenti.find(u => u.username === username);
  if (!utente) { mostraAvviso('❌ Dipendente non trovato'); return; }
  dipendenteCorrenteDettaglio = username;
  const oggi = new Date();
  filtriDipendente = { vista: 'mese', giorno: oggi.toISOString().split('T')[0], mese: oggi.getMonth() + 1, anno: oggi.getFullYear() };
  document.getElementById('dettaglio-dipendente-nome').textContent = utente.nome + ' ' + utente.cognome;
  document.getElementById('dettaglio-dipendente-ruolo').textContent = 'Ruolo: ' + utente.ruolo + ' | Username: ' + utente.username;
  document.getElementById('filtro-vista-dipendente').value = 'mese';
  document.getElementById('filtro-giorno').value = filtriDipendente.giorno;
  document.getElementById('filtro-mese').value = filtriDipendente.mese;
  document.getElementById('filtro-anno').value = filtriDipendente.anno;
  cambiaVistaDipendente();
  document.getElementById('modal-dettaglio-dipendente').classList.add('active');
  applicaFiltriDipendente();
}
function cambiaVistaDipendente() {
  const vista = document.getElementById('filtro-vista-dipendente').value;
  filtriDipendente.vista = vista;
  if (vista === 'giorno') {
    document.getElementById('gruppo-filtro-giorno').style.display = 'block';
    document.getElementById('gruppo-filtro-mese').style.display = 'none';
    document.getElementById('gruppo-filtro-anno').style.display = 'none';
  } else {
    document.getElementById('gruppo-filtro-giorno').style.display = 'none';
    document.getElementById('gruppo-filtro-mese').style.display = 'block';
    document.getElementById('gruppo-filtro-anno').style.display = 'block';
  }
  applicaFiltriDipendente();
}
function applicaFiltriDipendente() {
  if (!dipendenteCorrenteDettaglio) return;
  const vista = document.getElementById('filtro-vista-dipendente').value;
  filtriDipendente.vista = vista;
  const output = document.getElementById('dettaglio-dipendente-output');
  const giorniSett = tGiorniSettimana();

  if (vista === 'giorno') {
    const giorno = document.getElementById('filtro-giorno').value;
    filtriDipendente.giorno = giorno;
    if (!giorno) { output.innerHTML = '<p class="text-muted">Seleziona un giorno</p>'; return; }
    const registrazioni = dati.registrazioni.filter(r => r.utente_id === dipendenteCorrenteDettaglio && r.data === giorno);
    const richiesta = dati.richieste.find(r =>
      r.utente_id === dipendenteCorrenteDettaglio && r.stato === 'approvata' &&
      r.data_inizio <= giorno && r.data_fine >= giorno
    );
    document.getElementById('dettaglio-dipendente-contatore').textContent = `📊 ${registrazioni.length} registrazioni`;
    if (registrazioni.length === 0 && !richiesta) { output.innerHTML = '<p class="text-muted">Nessuna registrazione per questo giorno.</p>'; return; }

    const dataFormattata = new Date(giorno + 'T00:00:00').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    let html = '<div class="gruppo-giorno"><div class="gruppo-giorno-header"><h4><i class="fas fa-calendar-day"></i> ' + dataFormattata + '</h4>';
    if (richiesta) {
      const emoji = { ferie: '🏖️', permesso: '📋', malattia: '🤒', recupero_ore: '⏰' };
      const tipo = richiesta.tipo === 'recupero_ore' ? 'RECUPERO ORE' : richiesta.tipo.toUpperCase();
      const emojiChar = emoji[richiesta.tipo] || '📌';
      const prot = (richiesta.tipo === 'malattia' && richiesta.protocollo) ? `<br><span style="font-size:0.9em;color:#00695C;font-weight:bold;">📄 Protocollo: ${richiesta.protocollo}</span>` : '';
      html += `<span class="subtotale-giorno">${emojiChar} ${tipo}</span></div>`;
      html += `<div class="table-wrapper" style="margin-top:0;border:none;"><table><tbody><tr class="riga-speciale ${richiesta.tipo}"><td><span class="icona-tipo">${emojiChar}</span> <strong>${tipo}</strong>${richiesta.note ? ' - ' + richiesta.note : ''}${prot}</td></tr></tbody></table></div></div>`;
      output.innerHTML = html;
      return;
    }
    let totGiorno = 0;
    registrazioni.forEach(r => {
      if (tipoRegistrazione(r) === 'lavoro' && r.ora_inizio && r.ora_fine) {
        const [h1, m1] = r.ora_inizio.split(':').map(Number);
        const [h2, m2] = r.ora_fine.split(':').map(Number);
        totGiorno += oreRegistrazione(r);
      }
    });
    html += `<span class="subtotale-giorno">${totGiorno.toFixed(2)}h</span></div>`;
    html += `<div class="table-wrapper" style="margin-top:0;border:none;"><table><thead><tr><th>Commessa</th><th>Inizio</th><th>Fine</th><th>Ore</th><th>Descrizione</th></tr></thead><tbody>`;
    registrazioni.sort((a, b) => (a.ora_inizio || '').localeCompare(b.ora_inizio || ''));
    registrazioni.forEach(r => {
      const c = dati.commesse.find(c => c.id === r.commessa_id);
      const [h1, m1] = r.ora_inizio.split(':').map(Number);
      const [h2, m2] = r.ora_fine.split(':').map(Number);
      const ore = oreRegistrazione(r);
      const isStr = isStraordinarioRegistrazione(r) ? ' ⭐' : '';
      const isRec = r.recupero ? ' ⏰' : '';
      html += `<tr><td><strong>${c?.nome || 'N/A'}</strong></td><td>${r.ora_inizio || '-'}</td><td>${r.ora_fine || '-'}</td><td><strong>${ore.toFixed(2)}h${isStr}${isRec}</strong></td><td>${r.descrizione || '-'}</td></tr>`;
    });
    html += `</tbody></table></div></div>`;
    output.innerHTML = html;
  } else {
    const mese = parseInt(document.getElementById('filtro-mese').value);
    const anno = parseInt(document.getElementById('filtro-anno').value);
    filtriDipendente.mese = mese;
    filtriDipendente.anno = anno;
    if (!mese || !anno) { output.innerHTML = '<p class="text-muted">Seleziona mese e anno</p>'; return; }

    const giorniMese = new Date(anno, mese, 0).getDate();
    const mesePadded = String(mese).padStart(2, '0');
    const meseNome = t('mese_' + mese);
    let html = '';
    let totMese = 0, regTotali = 0;

    for (let g = 1; g <= giorniMese; g++) {
      const data = `${anno}-${mesePadded}-${String(g).padStart(2, '0')}`;
      const dataObj = new Date(data + 'T00:00:00');
      const gs = dataObj.getDay();
      const wk = gs === 0 || gs === 6;
      const registrazioni = dati.registrazioni.filter(r => r.utente_id === dipendenteCorrenteDettaglio && r.data === data);
      const richiesta = dati.richieste.find(r =>
        r.utente_id === dipendenteCorrenteDettaglio && r.stato === 'approvata' &&
        r.data_inizio <= data && r.data_fine >= data
      );

      if (wk && registrazioni.length === 0 && !richiesta) continue;

      if (registrazioni.length === 0 && !richiesta && !wk) {
        const oggi = new Date(); oggi.setHours(0, 0, 0, 0);
        if (dataObj < oggi) {
          html += `<div class="gruppo-giorno"><div class="gruppo-giorno-header"><h4><i class="fas fa-calendar-day"></i> ${g} ${meseNome} ${anno} <span class="giorno-settimana">(${giorniSett[gs]})</span></h4><span class="subtotale-giorno">⬜ ASSENTE</span></div></div>`;
        }
        continue;
      }

      if (richiesta && registrazioni.length === 0) {
        const emoji = { ferie: '🏖️', permesso: '📋', malattia: '🤒', recupero_ore: '⏰' };
        const tipo = richiesta.tipo === 'recupero_ore' ? 'RECUPERO ORE' : richiesta.tipo.toUpperCase();
        const emojiChar = emoji[richiesta.tipo] || '📌';
        html += `<div class="gruppo-giorno"><div class="gruppo-giorno-header"><h4><i class="fas fa-calendar-day"></i> ${g} ${meseNome} ${anno} <span class="giorno-settimana">(${giorniSett[gs]})</span></h4><span class="subtotale-giorno">${emojiChar} ${tipo}</span></div>`;
        html += `<div class="table-wrapper" style="margin-top:0;border:none;"><table><tbody><tr class="riga-speciale ${richiesta.tipo}"><td><span class="icona-tipo">${emojiChar}</span> <strong>${tipo}</strong>${richiesta.note ? ' - ' + richiesta.note : ''}`;
        if (richiesta.tipo === 'malattia' && richiesta.protocollo) html += `<br><span style="font-size:0.9em;color:#00695C;font-weight:bold;">📄 Protocollo: ${richiesta.protocollo}</span>`;
        html += `</td></tr></tbody></table></div></div>`;
        continue;
      }

      const regSpeciale = registrazioni.find(r => r.tipo === 'malattia' || r.tipo === 'ferie' || r.tipo === 'permesso');
      if (regSpeciale) {
        const emoji = { ferie: '🏖️', permesso: '📋', malattia: '🤒' };
        const tipo = regSpeciale.tipo.toUpperCase();
        const emojiChar = emoji[regSpeciale.tipo] || '📌';
        const richCollegata = dati.richieste.find(r =>
          r.utente_id === dipendenteCorrenteDettaglio && r.stato === 'approvata' &&
          r.tipo === regSpeciale.tipo && r.data_inizio <= data && r.data_fine >= data
        );
        const prot = (regSpeciale.tipo === 'malattia' && richCollegata && richCollegata.protocollo) ? `<br><span style="font-size:0.9em;color:#00695C;font-weight:bold;">📄 Protocollo: ${richCollegata.protocollo}</span>` : '';
        html += `<div class="gruppo-giorno"><div class="gruppo-giorno-header"><h4><i class="fas fa-calendar-day"></i> ${g} ${meseNome} ${anno} <span class="giorno-settimana">(${giorniSett[gs]})</span></h4><span class="subtotale-giorno">${emojiChar} ${tipo}</span></div>`;
        html += `<div class="table-wrapper" style="margin-top:0;border:none;"><table><tbody><tr class="riga-speciale ${regSpeciale.tipo}"><td><span class="icona-tipo">${emojiChar}</span> <strong>${tipo}</strong>${regSpeciale.descrizione ? ' - ' + regSpeciale.descrizione : ''}${prot}</td></tr></tbody></table></div></div>`;
        continue;
      }

      let totGiorno = 0;
      registrazioni.sort((a, b) => (a.ora_inizio || '').localeCompare(b.ora_inizio || ''));
      registrazioni.forEach(r => {
        if (tipoRegistrazione(r) === 'lavoro' && r.ora_inizio && r.ora_fine) {
          const [h1, m1] = r.ora_inizio.split(':').map(Number);
          const [h2, m2] = r.ora_fine.split(':').map(Number);
          totGiorno += oreRegistrazione(r);
        }
      });
      regTotali += registrazioni.length;
      totMese += totGiorno;

      html += `<div class="gruppo-giorno"><div class="gruppo-giorno-header"><h4><i class="fas fa-calendar-day"></i> ${g} ${meseNome} ${anno} <span class="giorno-settimana">(${giorniSett[gs]})</span></h4><span class="subtotale-giorno">${totGiorno.toFixed(2)}h</span></div>`;
      html += `<div class="table-wrapper" style="margin-top:0;border:none;"><table><thead><tr><th>Commessa</th><th>Inizio</th><th>Fine</th><th>Ore</th><th>Descrizione</th></tr></thead><tbody>`;
      registrazioni.forEach(r => {
        const c = dati.commesse.find(c => c.id === r.commessa_id);
        const [h1, m1] = r.ora_inizio.split(':').map(Number);
        const [h2, m2] = r.ora_fine.split(':').map(Number);
        const ore = oreRegistrazione(r);
        const isStr = isStraordinarioRegistrazione(r) ? ' ⭐' : '';
        const isRec = r.recupero ? ' ⏰' : '';
        html += `<tr><td><strong>${c?.nome || 'N/A'}</strong></td><td>${r.ora_inizio || '-'}</td><td>${r.ora_fine || '-'}</td><td><strong>${ore.toFixed(2)}h${isStr}${isRec}</strong></td><td>${r.descrizione || '-'}</td></tr>`;
      });
      html += `</tbody></table></div></div>`;
    }

    document.getElementById('dettaglio-dipendente-contatore').textContent = `📊 ${regTotali} registrazioni nel mese`;
    if (html === '') { output.innerHTML = '<p class="text-muted">Nessuna registrazione per questo mese.</p>'; return; }
    const headerHTML = `<div class="dipendente-info-box"><h3><i class="fas fa-chart-bar"></i> Riepilogo ${meseNome} ${anno}</h3><div class="info-dettagli"><span>📊 ${regTotali} registrazioni</span><span>⏱️ Totale: ${totMese.toFixed(2)}h</span></div></div>`;
    output.innerHTML = headerHTML + html;
  }
}
function resetFiltriDipendente() {
  const oggi = new Date();
  filtriDipendente = { vista: 'mese', giorno: oggi.toISOString().split('T')[0], mese: oggi.getMonth() + 1, anno: oggi.getFullYear() };
  document.getElementById('filtro-vista-dipendente').value = 'mese';
  document.getElementById('filtro-giorno').value = filtriDipendente.giorno;
  document.getElementById('filtro-mese').value = filtriDipendente.mese;
  document.getElementById('filtro-anno').value = filtriDipendente.anno;
  cambiaVistaDipendente();
}
function chiudiDettaglioDipendente() {
  document.getElementById('modal-dettaglio-dipendente').classList.remove('active');
  dipendenteCorrenteDettaglio = null;
}

// ============================================
// EXPORT PDF DIPENDENTE — FIX #6
// ============================================
async function esportaPDFDipendente() {
  if (!dipendenteCorrenteDettaglio) { mostraAvviso('❌ Nessun dipendente selezionato'); return; }
  const utente = dati.utenti.find(u => u.username === dipendenteCorrenteDettaglio);
  if (!utente) return;
  const content = document.getElementById('dettaglio-dipendente-output').innerHTML;
  if (!content || content.includes('Nessuna registrazione')) { mostraAvviso('⚠️ Nessuna registrazione da esportare'); return; }

  const vista = filtriDipendente.vista;
  let periodo = '';
  const meseNome = t('mese_' + filtriDipendente.mese);
  periodo = vista === 'giorno'
    ? new Date(filtriDipendente.giorno + 'T00:00:00').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    : `${meseNome} ${filtriDipendente.anno}`;

  const logoHTML = document.querySelector('.logo-small')?.outerHTML || '<h2 style="color:#00695C;">MEC-ROY srls</h2>';
  const btnEsporta = event?.target?.closest('button');
  const testoOrig = btnEsporta ? btnEsporta.innerHTML : '';
  if (btnEsporta) { btnEsporta.disabled = true; btnEsporta.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Generazione...'; }

  const container = document.createElement('div');
  container.style.cssText = 'position:fixed;left:-99999px;top:0;width:1200px;background:white;padding:25px;font-family:Arial,sans-serif;';
  container.innerHTML = `
    <style>
      table { width:100%; border-collapse:collapse; font-size:11px; margin-bottom:15px; }
      th, td { border:1px solid #ddd; padding:6px 8px; text-align:left; }
      th { background:#00695C; color:white; font-weight:bold; }
      tr:nth-child(even) td { background:#f9f9f9; }
      .header { display:flex; align-items:center; justify-content:space-between; padding-bottom:12px; border-bottom:3px solid #00695C; margin-bottom:18px; }
      .header-left { display:flex; align-items:center; gap:10px; }
      .header-left h2 { color:#00695C; margin:0; font-size:20px; }
      .header-right { text-align:right; font-size:10px; line-height:1.5; color:#333; }
      .header-right .commercialista-nome { font-weight:700; font-size:11px; color:#00695C; }
      .titolo-report { text-align:center; margin:15px 0; }
      .titolo-report h2 { color:#00695C; margin:0; font-size:18px; }
      .titolo-report h3 { color:#333; margin:5px 0 0 0; font-size:14px; }
      .titolo-report p { color:#888; font-size:11px; margin:5px 0; }
      .footer { text-align:center; padding:10px 0; border-top:2px solid #ddd; margin-top:20px; color:#888; font-size:10px; }
      .dipendente-info-box { background:#00695C; color:white; padding:12px 20px; border-radius:8px; margin-bottom:20px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; }
      .dipendente-info-box h3 { margin:0; font-size:14px; color:white; }
      .dipendente-info-box .info-dettagli { display:flex; gap:15px; font-size:11px; }
      .dipendente-info-box .info-dettagli span { background:rgba(255,255,255,0.22); padding:3px 10px; border-radius:10px; }
      .gruppo-giorno { margin-bottom:15px; border:1px solid #ddd; border-radius:6px; overflow:hidden; page-break-inside:avoid; }
      .gruppo-giorno-header { background:#00695C; color:white; padding:8px 12px; display:flex; justify-content:space-between; }
      .gruppo-giorno-header h4 { margin:0; color:white; font-size:12px; }
      .gruppo-giorno-header .giorno-settimana { font-size:0.85em; opacity:0.9; margin-left:6px; }
      .gruppo-giorno-header .subtotale-giorno { background:rgba(255,255,255,0.22); padding:3px 10px; border-radius:10px; font-weight:bold; font-size:11px; }
      .riga-speciale.ferie td { background:#E3F2FD; color:#0d47a1; text-align:center; font-weight:bold; padding:15px; }
      .riga-speciale.permesso td { background:#FFF3E0; color:#e65100; text-align:center; font-weight:bold; padding:15px; }
      .riga-speciale.malattia td { background:#FFEBEE; color:#b71c1c; text-align:center; font-weight:bold; padding:15px; }
    </style>
    <div class="header">
      <div class="header-left">${logoHTML}</div>
      <div class="header-right">
        <div class="commercialista-nome">Dott.ssa ELENA ROBERTI</div>
        <div>Studio Elaborazione Paghe</div>
        <div>Piazza I.Alpi, 1 42019 Scandiano (RE)</div>
        <div>Tel 0522 856515</div>
        <div>elenaroberti@studiocostetti.com</div>
      </div>
    </div>
    <div class="titolo-report">
      <h2>REPORT DIPENDENTE</h2>
      <h3>${utente.nome} ${utente.cognome}</h3>
      <p>Periodo: ${periodo} · Generato il ${new Date().toLocaleDateString('it-IT')}</p>
    </div>
    <div>${content}</div>
    <div class="footer">MEC-ROY srls - Documento generato automaticamente</div>`;
  document.body.appendChild(container);

  try {
    await caricaLibrerieLazy(['jspdf', 'html2canvas']);
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    await generaPDFMultipagina(pdf, container, 210, 297, 8, 'portrait');
    document.body.removeChild(container);
    await scaricaOCondividiPDF(pdf, `Report_${utente.nome}_${utente.cognome}.pdf`);
  } catch (err) {
    console.error('❌ Errore PDF Dipendente:', err);
    if (document.body.contains(container)) document.body.removeChild(container);
    mostraAvviso('❌ Errore: ' + err.message);
  } finally {
    if (btnEsporta) { btnEsporta.disabled = false; btnEsporta.innerHTML = testoOrig; }
  }
}

// ============================================
// BACKUP ZIP VERO (2026-fix16)
// ============================================
// Opzioni: completo / dipendente scelto / commessa scelta /
// tutte le commesse. JSON ripristinabile + cartelle leggibili.
// Password e token FCM non entrano mai nello ZIP; le foto profilo
// base64 diventano file separati nella cartella del dipendente.
// Nessun ripristino automatico: il JSON è strutturato per un
// futuro ripristino controllato (vedi README.txt nello ZIP).
const BACKUP_SEGRETI = new Set([
  'password', 'token_fcm', 'tokens_fcm', 'fcm_token', 'fcm_tokens',
  'token', 'secret', 'api_key', 'apikey', 'private_key'
]);

function backupNomeFile(testo, fallback = 'senza-nome') {
  const pulito = String(testo ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/_+/g, '_').replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, 80);
  return pulito || fallback;
}
function backupNomeUnico(nome, usati) {
  let candidato = nome, n = 2;
  while (usati.has(candidato.toLowerCase())) candidato = `${nome}-${n++}`;
  usati.add(candidato.toLowerCase());
  return candidato;
}
function backupPulisci(valore) {
  if (valore === null || valore === undefined) return valore;
  if (typeof valore.toDate === 'function') return valore.toDate().toISOString();
  if (valore instanceof Date) return valore.toISOString();
  if (Array.isArray(valore)) return valore.map(backupPulisci);
  if (typeof valore === 'object') {
    const out = {};
    Object.keys(valore).forEach(k => {
      if (BACKUP_SEGRETI.has(k.toLowerCase())) return;
      if (valore[k] !== undefined) out[k] = backupPulisci(valore[k]);
    });
    return out;
  }
  return valore;
}
function backupEsc(testo) {
  return String(testo ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}
function backupCsv(righe) {
  const cella = v => {
    const s = String(v ?? '');
    return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  return '\uFEFF' + righe.map(r => r.map(cella).join(';')).join('\r\n') + '\r\n';
}
function backupJson(valore) {
  return JSON.stringify(backupPulisci(valore), null, 2) + '\n';
}
function backupNomeUtente(u) {
  if (!u) return '';
  return [u.nome, u.cognome].filter(Boolean).join(' ').trim() || u.username || '';
}
function backupOre(r) {
  return oreRegistrazione(r);
}
function backupOrdinaRegistrazioni(arr) {
  return [...(arr || [])].sort((a, b) =>
    String(a.data || '').localeCompare(String(b.data || '')) ||
    String(a.ora_inizio || '').localeCompare(String(b.ora_inizio || '')) ||
    String(a.id || '').localeCompare(String(b.id || ''), 'it', { numeric: true }));
}
function backupHtmlTabella(titolo, intestazioni, righe) {
  const th = intestazioni.map(h => `<th>${backupEsc(h)}</th>`).join('');
  const tr = righe.map(r => '<tr>' + r.map(c => `<td>${backupEsc(c)}</td>`).join('') + '</tr>').join('');
  return `<!DOCTYPE html><html lang="it"><head><meta charset="UTF-8"><title>${backupEsc(titolo)}</title>` +
    `<style>body{font-family:Arial,sans-serif;padding:20px;color:#233}table{width:100%;border-collapse:collapse;font-size:12px}` +
    `th,td{border:1px solid #cfd8d3;padding:6px 8px;text-align:left}th{background:#00695C;color:#fff}h1{color:#00695C;font-size:20px}</style>` +
    `</head><body><h1>${backupEsc(titolo)}</h1><table><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table></body></html>\n`;
}
function backupRigheRegistrazioni(registrazioni, sorgente, conDipendente = true) {
  const intestazioni = conDipendente
    ? ['Data', 'Dipendente', 'Username', 'Commessa', 'Inizio', 'Fine', 'Ore', 'Tipo', 'Straordinario', 'Descrizione']
    : ['Data', 'Commessa', 'Inizio', 'Fine', 'Ore', 'Tipo', 'Straordinario', 'Descrizione'];
  const righe = backupOrdinaRegistrazioni(registrazioni).map(r => {
    const u = (sorgente.utenti || []).find(x => String(x.username) === String(r.utente_id));
    const c = (sorgente.commesse || []).find(x => String(x.id) === String(r.commessa_id));
    const base = [r.data || '', c ? c.nome : (r.commessa || r.commessa_id || ''),
      r.ora_inizio || '', r.ora_fine || '', backupOre(r).toFixed(2), r.tipo || '',
      r.straordinario ? 'SI' : '', r.descrizione || ''];
    return conDipendente
      ? [base[0], backupNomeUtente(u) || r.utente_id || '', r.utente_id || '', ...base.slice(1)]
      : base;
  });
  return { intestazioni, righe };
}
function backupRigheRichieste(richieste) {
  return {
    intestazioni: ['Username', 'Tipo', 'Stato', 'Data inizio', 'Data fine', 'Ora inizio', 'Ora fine', 'Commessa', 'Protocollo', 'Note', 'Motivo rifiuto'],
    righe: [...(richieste || [])]
      .sort((a, b) => String(a.data_inizio || a.data || '').localeCompare(String(b.data_inizio || b.data || '')))
      .map(r => [r.utente_id || '', r.tipo || '', r.stato || '', r.data_inizio || r.data || '',
        r.data_fine || '', r.ora_inizio || '', r.ora_fine || '', r.commessa || r.commessa_id || '',
        r.protocollo || r.numero_protocollo || '', r.note || r.descrizione || '', r.motivo_rifiuto || ''])
  };
}

// Estrae foto base64 dal profilo: file separato + riferimento nel JSON.
function backupProfiloConFoto(utente, cartellaDipendente, nomeCartella) {
  const profilo = backupPulisci(utente || {});
  const foto = profilo.foto;
  if (typeof foto === 'string' && foto.startsWith('data:image/')) {
    const match = foto.match(/^data:image\/([a-zA-Z0-9.+-]+);base64,(.+)$/s);
    if (match) {
      const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase().replace(/[^a-z0-9]/g, '');
      const nomeFoto = `foto.${ext || 'jpg'}`;
      try {
        cartellaDipendente.file(nomeFoto, match[2], { base64: true });
        delete profilo.foto;
        profilo.foto_file = `Dipendenti/${nomeCartella}/${nomeFoto}`;
      } catch (e) { /* foto non decodificabile: resta nel JSON */ }
    }
  }
  return profilo;
}

function backupAggiungiDipendente(root, sorgente, utente, nomeCartella) {
  const cartella = root.folder('Dipendenti').folder(nomeCartella);
  const profilo = backupProfiloConFoto(utente, cartella, nomeCartella);
  const registrazioni = (sorgente.registrazioni || [])
    .filter(r => String(r.utente_id) === String(utente.username));
  const richieste = (sorgente.richieste || [])
    .filter(r => String(r.utente_id) === String(utente.username));
  cartella.file('profilo.json', backupJson(profilo));
  const reg = backupRigheRegistrazioni(registrazioni, sorgente, false);
  cartella.file('registrazioni.csv', backupCsv([reg.intestazioni, ...reg.righe]));
  cartella.file('registrazioni.html',
    backupHtmlTabella(`Registrazioni ${backupNomeUtente(utente)}`, reg.intestazioni, reg.righe));
  const rich = backupRigheRichieste(richieste);
  cartella.file('richieste.csv', backupCsv([rich.intestazioni, ...rich.righe]));
  // Ore divise per mese: Dipendenti/<nome>/ore/2026-12.html|csv
  const perMese = {};
  registrazioni.forEach(r => {
    const mese = /^\d{4}-\d{2}/.test(String(r.data || '')) ? String(r.data).slice(0, 7) : 'senza-data';
    (perMese[mese] = perMese[mese] || []).push(r);
  });
  Object.keys(perMese).sort().forEach(mese => {
    const m = backupRigheRegistrazioni(perMese[mese], sorgente, false);
    cartella.folder('ore').file(`${mese}.csv`, backupCsv([m.intestazioni, ...m.righe]));
    cartella.folder('ore').file(`${mese}.html`,
      backupHtmlTabella(`${backupNomeUtente(utente)} — ${mese}`, m.intestazioni, m.righe));
  });
  return { profilo, registrazioni, richieste };
}

function backupAggiungiCommessa(root, sorgente, commessa, nomeFile) {
  const registrazioni = (sorgente.registrazioni || [])
    .filter(r => String(r.commessa_id) === String(commessa.id));
  const reg = backupRigheRegistrazioni(registrazioni, sorgente, true);
  root.folder('Commesse').file(`${nomeFile}.csv`, backupCsv([reg.intestazioni, ...reg.righe]));
  root.folder('Commesse').file(`${nomeFile}.html`,
    backupHtmlTabella(`Commessa ${commessa.nome || commessa.id}`, reg.intestazioni, reg.righe));
  return registrazioni;
}

// Costruisce lo ZIP. sorgente: collezioni già lette fresche da
// Firestore. Ritorna {zip, nomeZip, conteggi}.
function costruisciBackupZip(tipo, selezione, sorgente, ZipClass, adesso = new Date()) {
  const zip = new ZipClass();
  const data = adesso.toISOString().slice(0, 10);
  const ora = adesso.toTimeString().slice(0, 5).replace(':', '');
  const suffisso = { completo: 'completo', dipendente: 'dipendente', commessa: 'commessa', commesse: 'commesse' }[tipo] || tipo;
  const nomeCartella = `MEC-ROY_Backup_${data}_${ora}_${suffisso}`;
  const root = zip.folder(nomeCartella);
  const conteggi = {};
  const utenti = sorgente.utenti || [], commesse = sorgente.commesse || [];

  const nomiDipendenti = new Map(), usatiDip = new Set();
  utenti.forEach(u => {
    const base = backupNomeFile(`${backupNomeUtente(u)} ${u.username || ''}`, backupNomeFile(u.username, 'dipendente'));
    nomiDipendenti.set(String(u.username), backupNomeUnico(base, usatiDip));
  });
  const nomiCommesse = new Map(), usatiComm = new Set();
  commesse.forEach(c => {
    nomiCommesse.set(String(c.id),
      backupNomeUnico(backupNomeFile(c.nome, `commessa-${c.id}`), usatiComm));
  });

  if (tipo === 'completo') {
    const profili = utenti.map(u =>
      backupAggiungiDipendente(root, sorgente, u, nomiDipendenti.get(String(u.username))).profilo);
    commesse.forEach(c => backupAggiungiCommessa(root, sorgente, c, nomiCommesse.get(String(c.id))));
    const collezioni = {
      utenti: profili,
      registrazioni: sorgente.registrazioni || [],
      richieste: sorgente.richieste || [],
      commesse,
      aziende: sorgente.aziende || [],
      notifiche: sorgente.notifiche || [],
      numeri_mancanti_commesse: sorgente.numeri_mancanti_commesse || [],
      dati_main: sorgente.dati_main || {}
    };
    Object.entries(collezioni).forEach(([nome, valore]) => {
      root.folder('dati').file(`${nome}.json`, backupJson(valore));
      conteggi[nome] = Array.isArray(valore) ? valore.length : 1;
    });
    // Numeri Mancanti leggibili, un file per commessa
    const usatiNm = new Set();
    (sorgente.numeri_mancanti_commesse || []).forEach(c => {
      const nome = backupNomeUnico(backupNomeFile(c.codice || c.nome || c.id, 'numeri-mancanti'), usatiNm);
      root.folder('Numeri Mancanti').file(`${nome}.json`, backupJson(c));
    });
    root.folder('dati').file('backup.json', backupJson({
      formato: 'mec-roy-backup', versione: 1, tipo,
      creato_il: adesso.toISOString(), app: '2026-fix77',
      conteggi, collezioni
    }));
  } else if (tipo === 'dipendente') {
    const utente = utenti.find(u => String(u.username) === String(selezione));
    if (!utente) throw new Error(t('mod_bk_scegli_dip'));
    const nomeCartellaDip = nomiDipendenti.get(String(utente.username));
    const { profilo, registrazioni, richieste } =
      backupAggiungiDipendente(root, sorgente, utente, nomeCartellaDip);
    const commesseUsate = commesse.filter(c =>
      registrazioni.some(r => String(r.commessa_id) === String(c.id)));
    root.folder('dati').file('backup.json', backupJson({
      formato: 'mec-roy-backup', versione: 1, tipo,
      creato_il: adesso.toISOString(), app: '2026-fix77',
      dipendente: profilo, registrazioni, richieste, commesse: commesseUsate
    }));
    conteggi.dipendente = 1;
    conteggi.registrazioni = registrazioni.length;
    conteggi.richieste = richieste.length;
  } else if (tipo === 'commessa' || tipo === 'commesse') {
    const scelte = tipo === 'commessa'
      ? commesse.filter(c => String(c.id) === String(selezione))
      : commesse;
    if (tipo === 'commessa' && scelte.length === 0) throw new Error(t('mod_bk_scegli_comm'));
    const registrazioni = [];
    scelte.forEach(c => {
      registrazioni.push(...backupAggiungiCommessa(root, sorgente, c, nomiCommesse.get(String(c.id))));
    });
    root.folder('dati').file('commesse.json', backupJson(scelte));
    root.folder('dati').file('registrazioni.json', backupJson(registrazioni));
    root.folder('dati').file('backup.json', backupJson({
      formato: 'mec-roy-backup', versione: 1, tipo,
      creato_il: adesso.toISOString(), app: '2026-fix77',
      commesse: scelte, registrazioni
    }));
    conteggi.commesse = scelte.length;
    conteggi.registrazioni = registrazioni.length;
  } else {
    throw new Error('Tipo backup non valido: ' + tipo);
  }

  root.file('README.txt',
    `MEC-ROY srls — Backup ${tipo}\n` +
    `Creato il: ${adesso.toLocaleString('it-IT')}\n` +
    `Versione app: 2026-fix77\n` +
    `Conteggi: ${Object.entries(conteggi).map(([k, v]) => `${k}=${v}`).join(', ')}\n\n` +
    `Contenuto:\n` +
    `- dati/backup.json: dati strutturati per un futuro ripristino controllato.\n` +
    `- Dipendenti/: cartella per dipendente con profilo, ore per mese e richieste (backup completo/dipendente).\n` +
    `- Commesse/: un file HTML e CSV per commessa.\n` +
    `- Numeri Mancanti/: un JSON per commessa (backup completo).\n\n` +
    `Sicurezza: password e token notifiche NON sono inclusi. Le foto profilo, se presenti, sono file separati nelle cartelle dipendenti: lo ZIP contiene dati personali, custodirlo con cura.\n` +
    `Ripristino: non automatico. Non importare a mano in Firebase senza una procedura controllata: contattare chi gestisce l'app.\n`);
  return { zip, nomeZip: `${nomeCartella}.zip`, conteggi };
}

// Lettura fresca e completa da Firestore (mai solo cache locale).
async function leggiSorgenteBackup() {
  const db = _dbFirestore();
  const [mainSnap, regSnap, richSnap, notSnap, utSnap, nmSnap] = await Promise.all([
    db.collection('dati').doc('main').get(),
    db.collection('registrazioni').get(),
    db.collection('richieste').get(),
    db.collection('notifiche').get(),
    db.collection('utenti').get(),
    db.collection('numeri_mancanti_commesse').get()
  ]);
  const mainData = mainSnap.exists ? (mainSnap.data() || {}) : {};
  const sorgente = {
    aziende: mainData.aziende || [{ id: 1, nome: 'MEC-ROY srls' }],
    commesse: mainData.commesse || [],
    registrazioni: [], richieste: [], notifiche: [], utenti: [],
    numeri_mancanti_commesse: [],
    dati_main: backupPulisci({
      migrazione_fatta: mainData.migrazione_fatta === true,
      migrazione_data: mainData.migrazione_data || null,
      migrazione_conteggi: mainData.migrazione_conteggi || null,
      aziende: mainData.aziende || [],
      commesse: mainData.commesse || []
    })
  };
  regSnap.forEach(d => sorgente.registrazioni.push(normalizzaIdDoc(d.data())));
  richSnap.forEach(d => sorgente.richieste.push(normalizzaIdDoc(d.data())));
  notSnap.forEach(d => sorgente.notifiche.push(normalizzaIdDoc(d.data())));
  utSnap.forEach(d => sorgente.utenti.push(profiloDaDocumento(d)));
  nmSnap.forEach(d => sorgente.numeri_mancanti_commesse.push({ id: d.id, ...backupPulisci(d.data()) }));
  // Ore/richieste presenti solo negli array legacy restano nel backup.
  unisciLegacy(mainData, sorgente);
  sorgente.registrazioni = dedupPerId(sorgente.registrazioni);
  sorgente.richieste = dedupPerId(sorgente.richieste);
  sorgente.notifiche = dedupPerId(sorgente.notifiche);
  return sorgente;
}

function aggiornaOpzioniBackup() {
  const tipo = document.querySelector('input[name="backup-tipo"]:checked')?.value || 'completo';
  const selDip = document.getElementById('backup-dipendente');
  const selComm = document.getElementById('backup-commessa');
  if (selDip) selDip.style.display = tipo === 'dipendente' ? 'block' : 'none';
  if (selComm) selComm.style.display = tipo === 'commessa' ? 'block' : 'none';
}
function apriModalBackup() {
  if (utenteCorrente?.ruolo !== 'admin') { mostraAvviso(t('mod_bk_solo_admin')); return; }
  document.getElementById('msg-backup').innerHTML = '';
  const selDip = document.getElementById('backup-dipendente');
  if (selDip) {
    const utenti = [...(dati.utenti || [])]
      .sort((a, b) => backupNomeUtente(a).localeCompare(backupNomeUtente(b), 'it'));
    selDip.innerHTML = `<option value="">${backupEsc(t('mod_bk_scegli_dip'))}</option>` +
      utenti.map(u => `<option value="${backupEsc(u.username)}">${backupEsc(backupNomeUtente(u))} (${backupEsc(u.username)})</option>`).join('');
  }
  const selComm = document.getElementById('backup-commessa');
  if (selComm) {
    const commesse = [...(dati.commesse || [])]
      .sort((a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'it', { numeric: true }));
    selComm.innerHTML = `<option value="">${backupEsc(t('mod_bk_scegli_comm'))}</option>` +
      commesse.map(c => `<option value="${backupEsc(c.id)}">${backupEsc(c.nome || c.id)}</option>`).join('');
  }
  aggiornaOpzioniBackup();
  document.getElementById('modal-backup').classList.add('active');
}
function chiudiModalBackup() { document.getElementById('modal-backup')?.classList.remove('active'); }

async function eseguiBackup() {
  if (utenteCorrente?.ruolo !== 'admin') { mostraAvviso(t('mod_bk_solo_admin')); return; }
  const msg = document.getElementById('msg-backup');
  const btn = document.getElementById('btn-esegui-backup');
  const tipo = document.querySelector('input[name="backup-tipo"]:checked')?.value || 'completo';
  const selezione = tipo === 'dipendente'
    ? document.getElementById('backup-dipendente')?.value
    : tipo === 'commessa' ? document.getElementById('backup-commessa')?.value : '';
  if (tipo === 'dipendente' && !selezione) {
    msg.innerHTML = `<div class="error">❌ ${backupEsc(t('mod_bk_scegli_dip'))}</div>`; return;
  }
  if (tipo === 'commessa' && !selezione) {
    msg.innerHTML = `<div class="error">❌ ${backupEsc(t('mod_bk_scegli_comm'))}</div>`; return;
  }
  if (btn) btn.disabled = true;
  msg.innerHTML = `<div class="info-msg">⏳ ${backupEsc(t('mod_bk_generazione'))}</div>`;
  try {
    await caricaLibreriaLazy('jszip');
    const sorgente = await leggiSorgenteBackup();
    msg.innerHTML = `<div class="info-msg">📦 ${backupEsc(t('mod_bk_creazione'))}</div>`;
    await new Promise(r => requestAnimationFrame(r));
    const { zip, nomeZip } = costruisciBackupZip(tipo, selezione, sorgente, JSZip);
    const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
    const file = new File([blob], nomeZip, { type: 'application/zip' });
    if (navigator.canShare && navigator.share && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: nomeZip, text: 'Backup MEC-ROY' });
        msg.innerHTML = `<div class="success">✅ ${backupEsc(t('mod_bk_condiviso'))}</div>`;
        setTimeout(chiudiModalBackup, 1500);
        return;
      } catch (error) { if (error.name === 'AbortError') { msg.innerHTML = ''; return; } }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = nomeZip;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    msg.innerHTML = `<div class="success">✅ ${backupEsc(t('mod_bk_scaricato'))}</div>`;
    setTimeout(chiudiModalBackup, 1500);
  } catch (err) {
    console.error('❌ Errore backup:', err);
    msg.innerHTML = `<div class="error">❌ ${backupEsc(t('mod_bk_errore') + (err.message || err))}</div>`;
  } finally {
    if (btn) btn.disabled = false;
  }
}

// ============================================
// NUMERI MANCANTI
// ============================================

// ── Numeri Mancanti: azioni pubbliche e admin (2026-fix29) ───────
// Per decisione di Adem, Condividi e Ho stampato (cartella e tutta la
// commessa) sono visibili e funzionanti per tutti, anche senza login:
// la collezione e' gia' pubblica in lettura/aggiornamento nelle regole.
// Restano solo admin: duplica/cancella numero e cancellazione
// commessa (quest'ultima richiede anche autenticazione nelle regole).
// La verifica profilo ricordato resta per riconoscere l'admin dal login
// senza entrare nella main e mostrare solo a lui le azioni protette.
function nmUtenteVerificato() {
  return utenteCorrente || _nmProfiloVerificato;
}
function nmIsAdmin() {
  const utente = nmUtenteVerificato();
  return !!(utente && utente.ruolo === 'admin');
}
function nmAggiornaUIPermessi() {
  nmAggiornaAzioniAdmin();
  if (!_nmApertoSenzaLogin && !document.getElementById('panel-numeri-mancanti')?.classList.contains('active')) return;
  const popup = document.getElementById('nm-modal-popup');
  if (popup && popup.classList.contains('active') && Array.isArray(window._nmNumeriCorrenti)) {
    nmRenderNumeri(window._nmNumeriCorrenti);
  } else if (!nmCommessaCorrente) {
    nmCaricaListaCommesse();
  }
}
async function nmVerificaProfiloRicordato() {
  if (utenteCorrente) {
    _nmProfiloVerificato = utenteCorrente;
    nmAggiornaAzioniAdmin();
    return utenteCorrente;
  }
  if (!auth || !auth.currentUser) return null;
  if (_nmVerificaProfiloInCorso) return _nmVerificaProfiloInCorso;
  const user = auth.currentUser;
  _nmVerificaProfiloInCorso = (async () => {
    try {
      const hint = user.displayName
        || localStorage.getItem('ricordami_username')
        || leggiSessione();
      const bioHint = localStorage.getItem('bio_last_user');
      const improntaDaVerificare = !_bioVerificato && bioHint
        && (!hint || bioHint === hint)
        && localStorage.getItem(BIO_STORAGE_KEY + bioHint);
      if (improntaDaVerificare) {
        _nmProfiloVerificato = null;
        nmAggiornaAzioniAdmin();
        return null;
      }
      const profilo = await _conRetryPermessi(() => leggiProfiloPerAuth(user, hint));
      if (!profilo) return null;
      const profiloPulito = await sincronizzaProfiloAuth(profilo, user);
      if (!auth || !auth.currentUser || auth.currentUser.uid !== user.uid) return null;
      _nmProfiloVerificato = profiloPulito;
      nmAggiornaUIPermessi();
      return profiloPulito;
    } catch (e) {
      console.warn('⚠️ Verifica profilo Numeri Mancanti:', e);
      _nmProfiloVerificato = null;
      nmAggiornaAzioniAdmin();
      return null;
    } finally {
      _nmVerificaProfiloInCorso = null;
    }
  })();
  return _nmVerificaProfiloInCorso;
}
function apriNumeriMancanti() {
  document.documentElement.classList.remove('sessione-probabile');
  if (!utenteCorrente) {
    _nmApertoSenzaLogin = true;
    // Sessione ricordata: riconosci admin/dipendente senza entrare nella main.
    nmVerificaProfiloRicordato();
  } else {
    _nmProfiloVerificato = utenteCorrente;
  }
  document.getElementById('login-page').style.display = 'none';
  document.getElementById('main-page').style.display = 'block';
  document.querySelectorAll('.tab').forEach(t => t.style.display = 'none');
  document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
  const tabNM = document.getElementById('tab-numeri-mancanti');
  if (tabNM) { tabNM.style.display = 'inline-block'; tabNM.classList.add('active'); }
  const panelNM = document.getElementById('panel-numeri-mancanti');
  if (panelNM) panelNM.classList.add('active');
  const btnLogout = document.querySelector('.btn-logout');
  if (btnLogout) {
    btnLogout.innerHTML = '<i class="fas fa-sign-in-alt"></i> Login';
    btnLogout.onclick = function () {
      _nmApertoSenzaLogin = false;
      document.getElementById('login-page').style.display = 'block';
      document.getElementById('login-page').classList.add('pronta');
      document.getElementById('main-page').style.display = 'none';
      btnLogout.innerHTML = '<i class="fas fa-sign-out-alt"></i> Logout';
      btnLogout.onclick = logout;
      document.querySelectorAll('.tab').forEach(t => t.style.display = 'none');
      // Se c'è una sessione ricordata, entra senza password invece di
      // restare fermi sulla schermata di login.
      if (auth && auth.currentUser && !utenteCorrente) {
        ripristinaSessioneAuth(auth.currentUser);
      }
    };
  }
  nmMostraSchermataCommesse();
  nmCommessaCorrente = null;
  nmCartellaCorrente = null;
  nmCaricaListaCommesse();
}
function nmMostraSchermataCommesse() {
  const s1 = document.getElementById('nm-schermata-commesse');
  const s2 = document.getElementById('nm-schermata-cartelle');
  if (s1) s1.style.display = 'block';
  if (s2) s2.style.display = 'none';
}
function nmMostraSchermataCartelle() {
  const s1 = document.getElementById('nm-schermata-commesse');
  const s2 = document.getElementById('nm-schermata-cartelle');
  if (s1) s1.style.display = 'none';
  if (s2) s2.style.display = 'block';
}

// ✅ FIX #14: orderBy con fallback per doc senza data_modifica
async function nmCaricaListaCommesse() {
  const div = document.getElementById('nm-lista-commesse');
  if (!div) return;
  div.innerHTML = '<p class="text-muted">⏳ Caricamento commesse...</p>';
  try {
    // Carica tutto senza orderBy per non escludere doc vecchi
    const snapshot = await nmGetCollection().get();
    if (snapshot.empty) {
      div.innerHTML = '<p class="text-muted">' + t('nm_crea') + '</p>';
      return;
    }
    const docs = [];
    snapshot.forEach(doc => docs.push({ id: doc.id, ...doc.data() }));
    // Ordina in JS per data_modifica (fallback data_creazione)
    docs.sort((a, b) => {
      const da = a.data_modifica || a.data_creazione || '';
      const db = b.data_modifica || b.data_creazione || '';
      return db.localeCompare(da);
    });

    let html = '<div class="nm-commesse-grid">';
    docs.forEach(commessa => {
      const id = commessa.id;
      let totNumeri = 0;
      if (commessa.cartelle) {
        Object.keys(commessa.cartelle).forEach(k => {
          if (Array.isArray(commessa.cartelle[k])) totNumeri += commessa.cartelle[k].length;
        });
      }
      const dataMod = commessa.data_modifica
        ? new Date(commessa.data_modifica).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' })
        : 'N/D';
      const isAdmin = nmIsAdmin();
      // ID e codice arrivano da Firestore (sezione pubblica): vanno
      // sempre escapati e passati via data-id, mai interpolati in
      // attributi onclick (protezione XSS).
      html += `<div class="nm-commessa-card">
        <div class="nm-commessa-header" data-commessa-id="${nmEscapaHtml(id)}">
          <i class="fas fa-folder"></i>
          <div class="nm-commessa-info">
            <div class="nm-commessa-codice">${nmEscapaHtml(commessa.codice || id)}</div>
            <div class="nm-commessa-meta">${totNumeri} · ${nmEscapaHtml(dataMod)}</div>
          </div>
        </div>
        ${isAdmin ? `<button class="nm-btn-cancella-commessa" data-commessa-id="${nmEscapaHtml(id)}" title="Cancella"><i class="fas fa-trash"></i></button>` : ''}
      </div>`;
    });
    html += '</div>';
    div.innerHTML = html;
    div.querySelectorAll('.nm-commessa-header[data-commessa-id]').forEach(el => {
      el.addEventListener('click', () => nmApriCommessa(el.dataset.commessaId));
    });
    div.querySelectorAll('.nm-btn-cancella-commessa[data-commessa-id]').forEach(el => {
      el.addEventListener('click', (event) => {
        event.stopPropagation();
        nmRichiediCancellazione(el.dataset.commessaId);
      });
    });
    docs.forEach(d => { nmCommesseCache[d.id] = d; });
  } catch (err) {
    console.error('❌ Errore:', err);
    div.innerHTML = '<p class="error">Errore: ' + nmEscapaHtml(err.message) + '</p>';
  }
}

function nmApriCreaCommessa() {
  document.getElementById('nm-input-4cifre').value = '';
  document.getElementById('nm-input-6char').value = '';
  document.getElementById('nm-msg-crea-commessa').innerHTML = '';
  nmAggiornaPreview();
  document.getElementById('nm-modal-crea-commessa').classList.add('active');
  setTimeout(() => document.getElementById('nm-input-4cifre').focus(), 200);
}
function nmChiudiCreaCommessa() { document.getElementById('nm-modal-crea-commessa')?.classList.remove('active'); }
function nmAggiornaPreview() {
  const cifre = document.getElementById('nm-input-4cifre').value;
  const chars = document.getElementById('nm-input-6char').value;
  const preview = document.getElementById('nm-preview-commessa');
  if (!preview) return;
  const cifreLabel = cifre.padEnd(4, '0') || '0000';
  const charsLabel = chars.toUpperCase().padEnd(6, 'X') || 'XXXXXX';
  preview.textContent = 'Anteprima: CC' + cifreLabel + '-A-' + charsLabel;
}
async function nmSalvaNuovaCommessa() {
  const cifre = document.getElementById('nm-input-4cifre').value.trim();
  const chars = document.getElementById('nm-input-6char').value.trim().toUpperCase();
  const msg = document.getElementById('nm-msg-crea-commessa');
  if (cifre.length !== 4) { msg.innerHTML = '<div class="error">❌ Inserisci esattamente 4 cifre</div>'; return; }
  if (chars.length !== 6) { msg.innerHTML = '<div class="error">❌ Inserisci esattamente 6 caratteri</div>'; return; }
  const codiceCompleto = 'CC' + cifre + '-A-' + chars;
  msg.innerHTML = '<div class="info-msg">⏳ Verifica...</div>';
  try {
    const doc = await nmGetCollection().doc(codiceCompleto).get();
    if (doc.exists) { msg.innerHTML = '<div class="error">❌ Esiste già una commessa con questo codice</div>'; return; }
    const snap = await nmGetCollection().get();
    const doppione = snap.docs.find(d => String(d.id || '').trim().toLowerCase() === codiceCompleto.toLowerCase());
    if (doppione) { msg.innerHTML = '<div class="error">❌ Esiste già una commessa con questo codice: ' + nmEscapaHtml(doppione.id) + '</div>'; return; }
    await nmGetCollection().doc(codiceCompleto).set({
      id: codiceCompleto, codice: codiceCompleto,
      data_creazione: new Date().toISOString(), data_modifica: new Date().toISOString(),
      cartelle: { filo: [], cavo: [], adesive: [], targhette: [], morsetti: [] }
    });
    msg.innerHTML = '<div class="success">✅ Commessa creata!</div>';
    setTimeout(() => { nmChiudiCreaCommessa(); nmCaricaListaCommesse(); }, 800);
  } catch (err) {
    console.error('❌ Errore:', err);
    msg.innerHTML = '<div class="error">❌ Errore: ' + nmEscapaHtml(err.message) + '</div>';
  }
}
function nmAggiornaAzioniAdmin() {
  const isAdmin = nmIsAdmin();
  document.querySelectorAll('.nm-solo-admin').forEach(el => { el.style.display = isAdmin ? '' : 'none'; });
}
function nmApriCommessa(idCommessa) {
  nmCommessaCorrente = idCommessa;
  nmAggiornaAzioniAdmin();
  if (!utenteCorrente) nmVerificaProfiloRicordato();
  const titolo = document.getElementById('nm-commessa-corrente-titolo');
  if (titolo) titolo.textContent = idCommessa;
  nmAggiornaConteggiCartelle();
  nmMostraSchermataCartelle();
  nmPushHistory('cartelle');
  occhioEvento('nm_apri_commessa', { commessa: idCommessa });
}

async function nmAggiornaConteggiCartelle() {
  if (!nmCommessaCorrente) return;
  try {
    const doc = await nmGetCollection().doc(nmCommessaCorrente).get();
    if (!doc.exists) return;
    const commessa = doc.data();
    const cartelle = commessa.cartelle || {};
    ['filo', 'cavo', 'adesive', 'targhette', 'morsetti'].forEach(tipo => {
      const numeri = cartelle[tipo] || [];
      const totale = numeri.length;
      const stampati = numeri.filter(n => n.stampato === true).length;
      const nuovi = totale - stampati;
      const el = document.getElementById('nm-count-' + tipo);
      if (el) el.textContent = totale;
      const cartellaDiv = el ? el.closest('.nm-cartella') : null;
      if (!cartellaDiv) return;
      let contatore = cartellaDiv.querySelector('.nm-cartella-stampati-nuovi');
      if (!contatore) {
        contatore = document.createElement('div');
        contatore.className = 'nm-cartella-stampati-nuovi';
        el.parentElement.appendChild(contatore);
      }
      if (totale === 0) contatore.innerHTML = '';
      else if (nuovi === 0) contatore.innerHTML = `<span class="nm-badge-stampati">🟢 ${stampati} stampati</span>`;
      else if (stampati === 0) contatore.innerHTML = `<span class="nm-badge-nuovi">⚪ ${nuovi} nuovi</span>`;
      else contatore.innerHTML = `<span class="nm-badge-stampati">🟢 ${stampati}</span><span class="nm-badge-nuovi">⚪ ${nuovi}</span>`;
    });
  } catch (err) { console.error('❌ Errore conteggi:', err); }
}

function nmTornaAlleCommesse() {
  nmCommessaCorrente = null;
  nmCartellaCorrente = null;
  nmMostraSchermataCommesse();
  nmCaricaListaCommesse();
  window._nmHistoryState = 'commesse';
}

async function nmApriCartella(tipo) {
  if (!nmCommessaCorrente) return;
  nmCartellaCorrente = tipo;
  occhioEvento('nm_apri_cartella', { commessa: nmCommessaCorrente, cartella: tipo });
  nmPushHistory('popup');
  document.getElementById('nm-popup-titolo').textContent = NM_CARTELLE_LABEL[tipo];
  const inputSingolo = document.getElementById('nm-input-singolo');
  const inputDoppio = document.getElementById('nm-input-doppio');
  if (tipo === 'cavo') {
    inputSingolo.style.display = 'none';
    inputDoppio.style.display = 'flex';
    document.getElementById('nm-cavo-sinistra').value = '';
    document.getElementById('nm-cavo-destra').value = '';
  } else {
    inputSingolo.style.display = 'flex';
    inputDoppio.style.display = 'none';
    document.getElementById('nm-input-numero').value = '';
  }
  nmAggiornaAzioniAdmin();
  if (!utenteCorrente) nmVerificaProfiloRicordato();
  document.getElementById('nm-modal-popup').classList.add('active');
  await nmCaricaNumeriCartella();
  setTimeout(() => {
    if (tipo === 'cavo') document.getElementById('nm-cavo-sinistra').focus();
    else document.getElementById('nm-input-numero').focus();
  }, 200);
}
function nmChiudiPopup() {
  document.getElementById('nm-modal-popup').classList.remove('active');
  nmCartellaCorrente = null;
  nmAggiornaConteggiCartelle();
  window._nmHistoryState = 'cartelle';
}

async function nmCaricaNumeriCartella() {
  if (!nmCommessaCorrente || !nmCartellaCorrente) return;
  const div = document.getElementById('nm-lista-numeri');
  div.innerHTML = '<p class="text-muted">⏳ Caricamento...</p>';
  try {
    const doc = await nmGetCollection().doc(nmCommessaCorrente).get();
    if (!doc.exists) { div.innerHTML = '<p class="error">Commessa non trovata</p>'; return; }
    const commessa = doc.data();
    const numeri = (commessa.cartelle && commessa.cartelle[nmCartellaCorrente]) || [];

    // Assicuriamoci che all'apertura la ricerca sia NASCOSTA
    const barraRicercaContainer = document.getElementById('nm-barra-ricerca-container');
    if (barraRicercaContainer) barraRicercaContainer.style.display = 'none';
    
    const iconaRicerca = document.getElementById('nm-icona-ricerca');
    if (iconaRicerca) iconaRicerca.style.display = 'inline-block';
    
    const inputRicerca = document.getElementById('nm-input-ricerca');
    if (inputRicerca) inputRicerca.value = '';

    if (numeri.length === 0) { div.innerHTML = '<p class="text-muted">Nessun numero inserito</p>'; return; }
    window._nmNumeriCorrenti = numeri;
    nmRenderNumeri(numeri);
  } catch (err) {
    console.error('❌ Errore:', err);
    div.innerHTML = '<p class="error">Errore: ' + nmEscapaHtml(err.message) + '</p>';
  }
}

// ✅ FIX #18: event delegation per evitare XSS
function nmRenderNumeri(numeri) {
  const div = document.getElementById('nm-lista-numeri');
  if (!div) return;
  if (numeri.length === 0) { div.innerHTML = '<p class="text-muted">Nessun numero trovato</p>'; return; }
  const isAdmin = nmIsAdmin();
  div.innerHTML = numeri.map(n => `
    <div class="nm-numero-item${n.stampato ? ' stampato' : ''}" data-id="${nmEscapaHtml(n.id)}">
      <span class="nm-numero-testo">${nmEscapaHtml(n.testo)}</span>
      <div class="nm-numero-azioni">
        ${isAdmin ? `<button class="nm-btn-azione nm-btn-duplica" data-azione="duplica" title="Duplica"><i class="fas fa-copy"></i></button>` : ''}
        <button class="nm-btn-azione nm-btn-modifica" data-azione="modifica" title="Modifica"><i class="fas fa-edit"></i></button>
        ${isAdmin ? `<button class="nm-btn-azione nm-btn-cancella" data-azione="cancella" title="Cancella"><i class="fas fa-trash"></i></button>` : ''}
      </div>
    </div>`).join('');
}

// Event delegation (una sola volta)
document.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-azione]');
  if (!btn) return;
  const item = btn.closest('.nm-numero-item');
  if (!item) return;
  const id = item.dataset.id;
  const azione = btn.dataset.azione;
  if (azione === 'duplica') nmDuplicaNumero(id);
  else if (azione === 'modifica') nmModificaNumero(id);
  else if (azione === 'cancella') nmCancellaNumero(id);
});

function nmFiltraNumeri() {
  const input = document.getElementById('nm-input-ricerca');
  if (!input) return;
  const query = input.value.trim().toUpperCase();
  const numeri = window._nmNumeriCorrenti || [];
  if (!query) { nmRenderNumeri(numeri); return; }
  nmRenderNumeri(numeri.filter(n => (n.testo || '').toUpperCase().includes(query)));
}
function nmPulisciRicerca() {
  const input = document.getElementById('nm-input-ricerca');
  if (input) { input.value = ''; input.focus(); }
  nmFiltraNumeri();
}

async function nmDuplicaNumero(idNumero) {
  if (!nmIsAdmin()) { mostraAvviso('❌ ' + t('nm_solo_admin')); return; }
  if (!nmCommessaCorrente || !nmCartellaCorrente) return;
  try {
    const docRef = nmGetCollection().doc(nmCommessaCorrente);
    const doc = await docRef.get();
    if (!doc.exists) return;
    const commessa = doc.data();
    const numeri = commessa.cartelle[nmCartellaCorrente] || [];
    const idx = numeri.findIndex(n => n.id === idNumero);
    if (idx === -1) { mostraAvviso('❌ Numero non trovato'); return; }
    const originale = numeri[idx];
    const duplicato = {
      id: 'n_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
      testo: originale.testo, ordine: idx + 1,
      data_aggiunta: new Date().toISOString(), stampato: false
    };
    numeri.splice(idx + 1, 0, duplicato);
    numeri.forEach((n, i) => n.ordine = i);
    commessa.cartelle[nmCartellaCorrente] = numeri;
    commessa.data_modifica = new Date().toISOString();
    await docRef.set(commessa);
    await nmCaricaNumeriCartella();
  } catch (err) { mostraAvviso('❌ Errore: ' + err.message); }
}

// ✅ FIX #28: controllo duplicati in nmAggiungiNumero
async function nmAggiungiNumero() {
  if (!nmCommessaCorrente || !nmCartellaCorrente) return;
  let testo = '';
  if (nmCartellaCorrente === 'cavo') {
    const sinistraInput = document.getElementById('nm-cavo-sinistra');
    const destraInput = document.getElementById('nm-cavo-destra');
    const sinistra = sinistraInput.value.trim().toUpperCase();
    const destra = destraInput.value.trim().toUpperCase();
    if (!sinistra && !destra) { mostraAvviso('⚠️ Compila entrambe le caselle'); sinistraInput.focus(); return; }
    if (!sinistra) { mostraAvviso('⚠️ Compila la casella sinistra'); sinistraInput.focus(); return; }
    if (!destra) { mostraAvviso('⚠️ Compila la casella destra'); destraInput.focus(); return; }
    testo = '-' + sinistra + '/-' + destra;
  } else {
    const input = document.getElementById('nm-input-numero');
    testo = input.value.trim().toUpperCase();
    if (!testo) { mostraAvviso('⚠️ ' + t('nm_numero_vuoto')); input.focus(); return; }
    if (!testo.startsWith('-')) testo = '-' + testo;
  }

  try {
    const docRef = nmGetCollection().doc(nmCommessaCorrente);
    const doc = await docRef.get();
    if (!doc.exists) { mostraAvviso('❌ Commessa non trovata'); return; }
    const commessa = doc.data();
    if (!commessa.cartelle) commessa.cartelle = {};
    if (!Array.isArray(commessa.cartelle[nmCartellaCorrente])) commessa.cartelle[nmCartellaCorrente] = [];

    // ✅ Controllo duplicato
    if (commessa.cartelle[nmCartellaCorrente].some(n => (n.testo || '').toUpperCase() === testo)) {
      mostraAvviso('⚠️ ' + t('nm_numero_doppione'));
      return;
    }

    const nuovo = {
      id: 'n_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
      testo: formattaTestoNumero(testo), ordine: commessa.cartelle[nmCartellaCorrente].length,
      data_aggiunta: new Date().toISOString(), stampato: false
    };
    commessa.cartelle[nmCartellaCorrente].push(nuovo);
    commessa.data_modifica = new Date().toISOString();
    await docRef.set(commessa);

    if (nmCartellaCorrente === 'cavo') {
      document.getElementById('nm-cavo-sinistra').value = '';
      document.getElementById('nm-cavo-destra').value = '';
      document.getElementById('nm-cavo-sinistra').focus();
    } else {
      document.getElementById('nm-input-numero').value = '';
      document.getElementById('nm-input-numero').focus();
    }
    await nmCaricaNumeriCartella();
  } catch (err) { mostraAvviso('❌ Errore: ' + err.message); }
}

async function nmModificaNumero(idNumero) {
  if (!nmCommessaCorrente || !nmCartellaCorrente) return;
  try {
    const docRef = nmGetCollection().doc(nmCommessaCorrente);
    const doc = await docRef.get();
    if (!doc.exists) return;
    const commessa = doc.data();
    const numeri = commessa.cartelle[nmCartellaCorrente] || [];
    const numero = numeri.find(n => n.id === idNumero);
    if (!numero) return;
    let nuovoTesto = '';
    if (nmCartellaCorrente === 'cavo') {
      const parti = numero.testo.replace(/^-/, '').split('/-');
      const sinistraAttuale = parti[0] || '';
      const destraAttuale = parti[1] || '';
      const nuovaSinistra = await inputInApp('Modifica scritta SINISTRA:', sinistraAttuale, t('conferma_salva'));
      if (nuovaSinistra === null) return;
      if (!nuovaSinistra.trim()) { mostraAvviso('❌ La scritta sinistra non può essere vuota'); return; }
      const nuovaDestra = await inputInApp('Modifica scritta DESTRA:', destraAttuale, t('conferma_salva'));
      if (nuovaDestra === null) return;
      if (!nuovaDestra.trim()) { mostraAvviso('❌ La scritta destra non può essere vuota'); return; }
      nuovoTesto = '-' + nuovaSinistra.trim().toUpperCase() + '/-' + nuovaDestra.trim().toUpperCase();
    } else {
      const nuovo = await inputInApp('Modifica il numero:', numero.testo, t('conferma_salva'));
      if (nuovo === null) return;
      if (!nuovo.trim()) { mostraAvviso('❌ Il numero non può essere vuoto'); return; }
      nuovoTesto = nuovo.trim().toUpperCase();
      if (!nuovoTesto.startsWith('-')) nuovoTesto = '-' + nuovoTesto;
    }
    numero.testo = formattaTestoNumero(nuovoTesto);
    commessa.data_modifica = new Date().toISOString();
    await docRef.set(commessa);
    await nmCaricaNumeriCartella();
  } catch (err) { mostraAvviso('❌ Errore: ' + err.message); }
}

async function nmCancellaNumero(idNumero) {
  if (!nmIsAdmin()) { mostraAvviso('❌ ' + t('nm_solo_admin')); return; }
  if (!nmCommessaCorrente || !nmCartellaCorrente) return;
  if (!(await confermaInApp('Cancellare questo numero?'))) return;
  try {
    const docRef = nmGetCollection().doc(nmCommessaCorrente);
    const doc = await docRef.get();
    if (!doc.exists) return;
    const commessa = doc.data();
    commessa.cartelle[nmCartellaCorrente] = (commessa.cartelle[nmCartellaCorrente] || []).filter(n => n.id !== idNumero);
    // ✅ FIX #29: rinumera ordine
    commessa.cartelle[nmCartellaCorrente].forEach((n, i) => n.ordine = i);
    commessa.data_modifica = new Date().toISOString();
    await docRef.set(commessa);
    await nmCaricaNumeriCartella();
  } catch (err) { mostraAvviso('❌ Errore: ' + err.message); }
}

// ✅ FIX #27: transazione per "ho stampato"
async function nmHoStampato() {
  if (!nmCommessaCorrente || !nmCartellaCorrente) return;
  if (!(await confermaInApp('Segnare tutti i numeri di questa cartella come STAMPATI?', 'Stampati', { pericolo: false }))) return;
  try {
    const docRef = nmGetCollection().doc(nmCommessaCorrente);
    await _dbFirestore().runTransaction(async (transaction) => {
      const doc = await transaction.get(docRef);
      if (!doc.exists) throw new Error('Commessa non trovata');
      const commessa = doc.data();
      if (!commessa.cartelle || !Array.isArray(commessa.cartelle[nmCartellaCorrente])) return;
      commessa.cartelle[nmCartellaCorrente].forEach(n => n.stampato = true);
      commessa.data_modifica = new Date().toISOString();
      transaction.set(docRef, commessa);
    });
    occhioEvento('nm_ho_stampato', { commessa: nmCommessaCorrente, cartella: nmCartellaCorrente });
    await nmCaricaNumeriCartella(); mostraAvviso('✅ Numeri segnati come stampati');
  } catch (err) { mostraAvviso('❌ Errore: ' + err.message); }
}

async function nmHoStampatoTutto() {
  if (!nmCommessaCorrente) return;
  if (!(await confermaInApp('Segnare TUTTI i numeri di TUTTE le cartelle come STAMPATI?', 'Stampati', { pericolo: false }))) return;
  try {
    const docRef = nmGetCollection().doc(nmCommessaCorrente);
    let totale = 0;
    await _dbFirestore().runTransaction(async (transaction) => {
      const doc = await transaction.get(docRef);
      if (!doc.exists) throw new Error('Commessa non trovata');
      const commessa = doc.data();
      if (!commessa.cartelle) return;
      ['filo', 'cavo', 'adesive', 'targhette', 'morsetti'].forEach(tipo => {
        (commessa.cartelle[tipo] || []).forEach(n => { n.stampato = true; totale++; });
      });
      commessa.data_modifica = new Date().toISOString();
      transaction.set(docRef, commessa);
    });
    occhioEvento('nm_ho_stampato_tutto', { commessa: nmCommessaCorrente, totale: totale });
    await nmAggiornaConteggiCartelle(); mostraAvviso('✅ Tutti i numeri segnati come stampati');
  } catch (err) { mostraAvviso('❌ Errore: ' + err.message); }
}

// PDF cartella singola / commessa (jsPDF puro)
async function nmCondividiCartella() {
  if (!nmCommessaCorrente || !nmCartellaCorrente) return;
  try {
    const doc = await nmGetCollection().doc(nmCommessaCorrente).get();
    if (!doc.exists) return;
    const commessa = doc.data();
    const numeri = (commessa.cartelle && commessa.cartelle[nmCartellaCorrente]) || [];
    if (numeri.length === 0) { mostraAvviso('⚠️ Nessun numero da condividere'); return; }
    const numColonne = NM_CARTELLE_COLONNE[nmCartellaCorrente] || 3;
    await caricaLibreriaLazy('jspdf');
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageW = 210, pageH = 297, margin = 12;
    const contentW = pageW - margin * 2;
    const colorPrimary = [0, 105, 92];
    const colorText = [34, 34, 34];
    const logo = await caricaLogoPerPDF();
    const dataGen = new Date().toLocaleDateString('it-IT');
    let y = margin + 2;
    const logoMaxH = 12;
    let logoH = 0, logoW = 0;
    if (logo) {
      logoH = logoMaxH; logoW = (logo.naturalWidth / logo.naturalHeight) * logoH;
      try { pdf.addImage(logo, 'PNG', margin, y, logoW, logoH); } catch (err) {}
    }
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(14); pdf.setTextColor(...colorPrimary);
    pdf.text('MEC-ROY SRLS', margin + (logo ? logoW + 4 : 0), y + logoH / 2 + 2);
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(11); pdf.setTextColor(...colorText);
    pdf.text(dataGen, pageW - margin, y + logoH / 2 + 2, { align: 'right' });
    y += logoH + 4;
    pdf.setDrawColor(...colorPrimary); pdf.setLineWidth(0.5); pdf.line(margin, y, pageW - margin, y);
    y += 8;
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(14); pdf.setTextColor(...colorPrimary);
    pdf.text(commessa.codice + ' - ' + NM_CARTELLE_LABEL[nmCartellaCorrente], margin, y);
    y += 8;
    let fontSize = 10;
    if (numColonne >= 6) fontSize = 8;
    else if (numColonne >= 4) fontSize = 9;
    else if (numColonne === 2) fontSize = 9;
    const lineHeight = fontSize * 0.55;
    const righeMaxCol = Math.floor((pageH - y - margin - 5) / lineHeight);
    const colonnaW = contentW / numColonne;
    const padding = 2;
    const maxChars = Math.floor((colonnaW - padding * 2) / (fontSize * 0.18));
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(fontSize); pdf.setTextColor(...colorText);
    const numPerPag = righeMaxCol * numColonne;
    const numPagine = Math.ceil(numeri.length / numPerPag);
    for (let p = 0; p < numPagine; p++) {
      if (p > 0) { pdf.addPage(); y = margin + 5; }
      const numPag = numeri.slice(p * numPerPag, (p + 1) * numPerPag);
      const righeBil = Math.ceil(numPag.length / numColonne);
      for (let c = 0; c < numColonne; c++) {
        const startIdx = c * righeBil;
        const numCol = numPag.slice(startIdx, startIdx + righeBil);
        const colX = margin + (c * colonnaW) + padding;
        numCol.forEach((num, i) => {
          const rigaY = y + ((i + 1) * lineHeight);
          let testo = num.testo || '';
          if (testo && !testo.startsWith('-')) testo = '-' + testo;
          if (testo.length > maxChars) testo = testo.substring(0, maxChars - 2) + '..';
          pdf.text(testo, colX, rigaY);
        });
      }
    }
    const nomeFile = `${commessa.codice}_${NM_CARTELLE_LABEL[nmCartellaCorrente]}`.replace(/\s+/g, '_') + '.pdf';
    occhioEvento('nm_condividi', { commessa: nmCommessaCorrente, cosa: 'cartella ' + String(nmCartellaCorrente || '').toUpperCase() });
    await scaricaOCondividiPDF(pdf, nomeFile);
  } catch (err) { mostraAvviso('❌ Errore: ' + err.message); }
}

async function nmCondividiTuttaCommessa() {
  if (!nmCommessaCorrente) { mostraAvviso('⚠️ Nessuna commessa selezionata'); return; }
  try {
    const doc = await nmGetCollection().doc(nmCommessaCorrente).get();
    if (!doc.exists) { mostraAvviso('❌ Commessa non trovata'); return; }
    const commessa = doc.data();
    const cartelle = commessa.cartelle || {};
    const cartelleDaStampare = [];
    ['filo', 'cavo', 'adesive', 'targhette', 'morsetti'].forEach(tipo => {
      const numeri = cartelle[tipo] || [];
      if (numeri.length > 0) cartelleDaStampare.push({ tipo, numeri });
    });
    if (cartelleDaStampare.length === 0) { mostraAvviso('⚠️ Nessun numero inserito in questa commessa'); return; }

    await caricaLibreriaLazy('jspdf');
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageW = 210, pageH = 297, margin = 12;
    const contentW = pageW - margin * 2;
    const colorPrimary = [0, 105, 92];
    const colorText = [34, 34, 34];
    const logo = await caricaLogoPerPDF();
    const dataGen = new Date().toLocaleDateString('it-IT');
    let y = margin + 2;
    const logoH = logo ? 12 : 0;
    let logoW = 0;
    if (logo) { logoW = (logo.naturalWidth / logo.naturalHeight) * logoH; try { pdf.addImage(logo, 'PNG', margin, y, logoW, logoH); } catch (err) {} }
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(14); pdf.setTextColor(...colorPrimary);
    pdf.text('MEC-ROY SRLS', margin + (logo ? logoW + 4 : 0), y + logoH / 2 + 2);
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(11); pdf.setTextColor(...colorText);
    pdf.text(dataGen, pageW - margin, y + logoH / 2 + 2, { align: 'right' });
    y += logoH + 4;
    pdf.setDrawColor(...colorPrimary); pdf.setLineWidth(0.5); pdf.line(margin, y, pageW - margin, y);
    y += 8;
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(14); pdf.setTextColor(...colorPrimary);
    pdf.text(commessa.codice + ' - NUMERI MANCANTI', margin, y);
    y += 10;
    for (const cartella of cartelleDaStampare) {
      const tipo = cartella.tipo;
      const numeri = cartella.numeri;
      const label = NM_CARTELLE_LABEL[tipo];
      const numColonne = NM_CARTELLE_COLONNE[tipo] || 3;
      let fontSize = 10;
      if (numColonne >= 6) fontSize = 8;
      else if (numColonne >= 4) fontSize = 9;
      else if (numColonne === 2) fontSize = 9;
      const lineHeight = fontSize * 0.55;
      const righeBil = Math.ceil(numeri.length / numColonne);
      const altSezione = righeBil * lineHeight + 12;
      if (y + altSezione > pageH - margin && y > margin + 10) { pdf.addPage(); y = margin + 5; }
      pdf.setFillColor(...colorPrimary); pdf.rect(margin, y, contentW, 7, 'F');
      pdf.setFont('helvetica', 'bold'); pdf.setFontSize(11); pdf.setTextColor(255, 255, 255);
      pdf.text(label, margin + 3, y + 5);
      pdf.setFontSize(9); pdf.text(numeri.length + ' numeri', pageW - margin - 3, y + 5, { align: 'right' });
      const yInizio = y + 10;
      pdf.setFont('helvetica', 'normal'); pdf.setFontSize(fontSize); pdf.setTextColor(...colorText);
      const colonnaW = contentW / numColonne;
      const maxChars = Math.floor((colonnaW - 4) / (fontSize * 0.18));
      for (let c = 0; c < numColonne; c++) {
        const startIdx = c * righeBil;
        const numCol = numeri.slice(startIdx, startIdx + righeBil);
        const colX = margin + (c * colonnaW) + 2;
        numCol.forEach((num, i) => {
          const rigaY = yInizio + ((i + 1) * lineHeight);
          let testo = num.testo || '';
          if (testo && !testo.startsWith('-')) testo = '-' + testo;
          if (testo.length > maxChars) testo = testo.substring(0, maxChars - 2) + '..';
          pdf.text(testo, colX, rigaY);
        });
      }
      y = yInizio + righeBil * lineHeight + 8;
    }
    occhioEvento('nm_condividi', { commessa: nmCommessaCorrente, cosa: 'tutta la commessa' });
    await scaricaOCondividiPDF(pdf, `${commessa.codice}_Numeri_Mancanti.pdf`);
  } catch (err) { mostraAvviso('❌ Errore: ' + err.message); }
}

function nmRichiediCancellazione(idCommessa) {
  if (!nmIsAdmin()) { mostraAvviso('❌ Non autorizzato'); return; }
  nmCommessaDaCancellare = idCommessa;
  document.getElementById('nm-admin-password').value = '';
  document.getElementById('nm-msg-admin').innerHTML = '';
  document.getElementById('nm-modal-admin').classList.add('active');
  setTimeout(() => document.getElementById('nm-admin-password').focus(), 200);
}
function nmChiudiAdmin() {
  document.getElementById('nm-modal-admin').classList.remove('active');
  nmCommessaDaCancellare = null;
}

async function nmConfermaCancellazione() {
  if (!nmCommessaDaCancellare) return;
  const password = document.getElementById('nm-admin-password').value;
  const msg = document.getElementById('nm-msg-admin');

  if (!password) { msg.innerHTML = '<div class="error">Inserisci la password</div>'; return; }
  if (!nmIsAdmin()) { msg.innerHTML = '<div class="error">❌ Non sei autorizzato</div>'; return; }
  if (!auth || !auth.currentUser) { msg.innerHTML = '<div class="error">❌ ' + t('auth_errore_rilogin') + '</div>'; return; }

  // Conferma identità con Firebase Authentication (niente più
  // confronto con password salvate in Firestore).
  try {
    const credenziale = firebase.auth.EmailAuthProvider.credential(auth.currentUser.email, password);
    await auth.currentUser.reauthenticateWithCredential(credenziale);
  } catch (err) {
    msg.innerHTML = '<div class="error">❌ ' + messaggioErroreAuth(err) + '</div>';
    return;
  } finally {
    document.getElementById('nm-admin-password').value = '';
  }

  msg.innerHTML = '<div class="info-msg">⏳ Cancellazione...</div>';
  try {
    await nmGetCollection().doc(nmCommessaDaCancellare).delete();
    msg.innerHTML = '<div class="success">✅ Commessa cancellata!</div>';
    setTimeout(() => { nmChiudiAdmin(); nmCaricaListaCommesse(); }, 800);
  } catch (err) {
    msg.innerHTML = '<div class="error">❌ Errore: ' + nmEscapaHtml(err.message) + '</div>';
  }
}

function nmEscapaHtml(testo) {
  if (!testo) return '';
  return String(testo).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

async function nmScaricaCSVPhoenix() {
  if (!nmCommessaCorrente || !nmCartellaCorrente) { mostraAvviso('❌ Nessuna cartella aperta'); return; }
  try {
    const doc = await nmGetCollection().doc(nmCommessaCorrente).get();
    if (!doc.exists) return;
    const numeri = (doc.data().cartelle && doc.data().cartelle[nmCartellaCorrente]) || [];
    if (numeri.length === 0) { mostraAvviso('⚠️ Nessun numero in questa cartella'); return; }
    
    // ⭐ Scegliamo la dimensione in base alla cartella corrente
    let dimensione = '2'; // Default FILO
    if (nmCartellaCorrente === 'cavo') dimensione = '3';
    if (nmCartellaCorrente === 'adesive') dimensione = '5';

    let csv = '';
    numeri.forEach(n => { 
      let t = formattaTestoNumero(n.testo || '').replace(/;/g, ',').trim(); 
      
      // ⭐ La magia avviene SOLO se siamo nella cartella 'filo'
      if (nmCartellaCorrente === 'filo') {
        const righeEsplose = espandiNumeroComplesso(t);
        righeEsplose.forEach(riga => {
          csv += riga + '\t\n'; 
        });
      } else {
        // Per tutte le altre cartelle (cavo, adesive, ecc.) scriviamo il numero così com'è
        csv += t + '\t\n'; 
      }
    });

    // Aggiungiamo un'intestazione invisibile che dice la dimensione del font
    // (Alcuni software la ignorano, ma è un tentativo per il formato)
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const nomeCommessa = (commessa.codice || nmCommessaCorrente).replace(/[^a-zA-Z0-9_-]/g, '_');
    const nomeCartella = (NM_CARTELLE_LABEL[nmCartellaCorrente] || nmCartellaCorrente).replace(/\s+/g, '_');
    // Mettiamo la dimensione nel nome del file, così sai subito che font usare!
    const nomeFile = `${nomeCommessa}_${nomeCartella}_Arial${dimensione}.csv`;
    
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = nomeFile;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
  } catch (err) { mostraAvviso('❌ Errore: ' + err.message); }
}

async function nmScaricaTXTPhoenix() {
  if (!nmCommessaCorrente || !nmCartellaCorrente) { mostraAvviso('❌ Nessuna cartella aperta'); return; }
  try {
    const doc = await nmGetCollection().doc(nmCommessaCorrente).get();
    if (!doc.exists) return;
    const numeri = (doc.data().cartelle && doc.data().cartelle[nmCartellaCorrente]) || [];
    if (numeri.length === 0) { mostraAvviso('⚠️ Nessun numero in questa cartella'); return; }
    
    let testo = '';
    numeri.forEach(n => { 
      // Puliamo il testo come facciamo per il CSV
      let t = formattaTestoNumero(n.testo || '').replace(/;/g, ',').trim(); 
      
      // Se siamo nella cartella FILO, applichiamo la divisione dei cavi multipli
      if (nmCartellaCorrente === 'filo') {
        const righeEsplose = espandiNumeroComplesso(t);
        righeEsplose.forEach(riga => {
          testo += riga + '\n'; // Aggiungiamo solo l'a capo
        });
      } else {
        // Per le altre cartelle, scriviamo il numero così com'è
        testo += t + '\n'; 
      }
    });

    // Creiamo il file .txt puro (senza BOM, così è più pulito)
    const blob = new Blob([testo], { type: 'text/plain;charset=utf-8;' });
    
    // Prepariamo il nome del file
    const nomeCommessa = (nmCommessaCorrente).replace(/[^a-zA-Z0-9_-]/g, '_');
    const nomeCartella = (NM_CARTELLE_LABEL[nmCartellaCorrente] || nmCartellaCorrente).replace(/\s+/g, '_');
    const nomeFile = `${nomeCommessa}_${nomeCartella}.txt`;
    
    // Scarichiamo
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = nomeFile;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    occhioEvento('nm_scarica_txt', { commessa: nmCommessaCorrente, cartella: nmCartellaCorrente });
  } catch (err) { mostraAvviso('❌ Errore: ' + err.message); }
}

async function nmScaricaTXTSoloNuovi() {
  if (!nmCommessaCorrente || !nmCartellaCorrente) { mostraAvviso('❌ Nessuna cartella aperta'); return; }
  try {
    const doc = await nmGetCollection().doc(nmCommessaCorrente).get();
    if (!doc.exists) return;
    
    // Prendiamo tutti i numeri della cartella
    const tuttiNumeri = (doc.data().cartelle && doc.data().cartelle[nmCartellaCorrente]) || [];
    
    // ⭐ FILTRO MAGICO: Prendiamo solo quelli NON stampati (stampato !== true)
    const nuoviNumeri = tuttiNumeri.filter(n => n.stampato !== true);
    
    if (nuoviNumeri.length === 0) { 
      mostraAvviso('✅ Nessun numero nuovo da scaricare. Hai già stampato tutto!'); 
      return; 
    }
    
    let testo = '';
    nuoviNumeri.forEach(n => { 
      let t = formattaTestoNumero(n.testo || '').replace(/;/g, ',').trim(); 
      
      if (nmCartellaCorrente === 'filo') {
        const righeEsplose = espandiNumeroComplesso(t);
        righeEsplose.forEach(riga => { testo += riga + '\n'; });
      } else {
        testo += t + '\n'; 
      }
    });

    const blob = new Blob([testo], { type: 'text/plain;charset=utf-8;' });
    const nomeCommessa = (nmCommessaCorrente).replace(/[^a-zA-Z0-9_-]/g, '_');
    const nomeCartella = (NM_CARTELLE_LABEL[nmCartellaCorrente] || nmCartellaCorrente).replace(/\s+/g, '_');
    
    // Aggiungiamo "NUOVI" nel nome del file per riconoscerlo
    const nomeFile = `${nomeCommessa}_${nomeCartella}_NUOVI.txt`;
    
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = nomeFile;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    occhioEvento('nm_scarica_txt_nuovi', { commessa: nmCommessaCorrente, cartella: nmCartellaCorrente });
  } catch (err) { mostraAvviso('❌ Errore: ' + err.message); }
}

async function nmCopiaPerPhoenix() {
  if (!nmCommessaCorrente || !nmCartellaCorrente) { mostraAvviso('❌ Nessuna cartella aperta'); return; }
  try {
    const doc = await nmGetCollection().doc(nmCommessaCorrente).get();
    if (!doc.exists) return;
    const numeri = (doc.data().cartelle && doc.data().cartelle[nmCartellaCorrente]) || [];
    if (numeri.length === 0) { mostraAvviso('⚠️ Nessun numero'); return; }
    
    let testi = [];
    if (nmCartellaCorrente === 'filo') {
      testi = numeri.flatMap(n => {
        const testoPulito = formattaTestoNumero(n.testo || '').replace(/^'/, '').trim();
        return espandiNumeroComplesso(testoPulito);
      });
    } else {
      testi = numeri.map(n => formattaTestoNumero(n.testo || '').replace(/^'/, '').trim());
    }
    const testoPlain = testi.join('\n');
    
    // 🛑 CONFIGURAZIONE FORMATI PHOENIX
    // Modifica qui le misure in mm, il font, e quanti caratteri entrano al massimo prima di "schiacciare"
    const formati = {
      filo:     { w: '23mm', h: '4mm',  font: '14pt', maxCar: 14 }, // Arial 2
      cavo:     { w: '29mm', h: '8mm',  font: '12pt', maxCar: 16 }, // Arial 3
      adesive:  { w: '27mm', h: '15mm', font: '18pt', maxCar: 12 }, // Arial 5 (27x15, limite 12 caratteri)
      targhette:{ w: '20mm', h: '6mm',  font: '10pt', maxCar: 12 }, // Da definire
      morsetti: { w: '20mm', h: '6mm',  font: '10pt', maxCar: 12 }  // Da definire
    };

    // Se la cartella corrente non è nella lista, usa un formato standard di sicurezza
    const config = formati[nmCartellaCorrente] || { w: '100%', h: 'auto', font: '14pt', maxCar: 20 };

    let htmlTabella = `<div style="font-family: Arial, sans-serif; background: #fff;">`;
    
    testi.forEach(t => {
      let scalaLarghezza = 1;
      
      // Se la scritta supera il numero massimo di caratteri, la schiacciamo in orizzontale
      if (t.length > config.maxCar) {
        scalaLarghezza = config.maxCar / t.length;
      }
      
      // Creiamo la gabbia fisica con le misure esatte per questa cartella
      htmlTabella += `<div style="width: ${config.w}; height: ${config.h}; line-height: ${config.h}; overflow: hidden; white-space: nowrap; display: inline-block; margin-bottom: 2px;">
        <span style="font-size: ${config.font}; font-weight: bold; display: inline-block; transform: scaleX(${scalaLarghezza}); transform-origin: left center;">
          ${t}
        </span>
      </div>`;
    });
    htmlTabella += '</div>';

    // COPIA NEGLI APPUNTI
    try {
      if (typeof ClipboardItem !== 'undefined') {
        const blobHtml = new Blob([htmlTabella], { type: 'text/html' });
        const blobPlain = new Blob([testoPlain], { type: 'text/plain' });
        
        await navigator.clipboard.write([new ClipboardItem({ 
          'text/html': blobHtml, 
          'text/plain': blobPlain 
        })]);
      } else {
        await navigator.clipboard.writeText(testoPlain);
      }
      
      const cartellaNome = NM_CARTELLE_LABEL[nmCartellaCorrente] || nmCartellaCorrente.toUpperCase();
      mostraAvviso(`✅ Copiati ${testi.length} numeri da ${cartellaNome} (Formato ${config.w} x ${config.h}). Ora incolla in Phoenix.`);
      
    } catch (err) {
      // Fallback nel caso il browser blocchi la copia HTML
      const textarea = document.createElement('textarea');
      textarea.value = testoPlain;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      mostraAvviso(`✅ Copiati ${testi.length} numeri (solo testo).`);
    }
  } catch (err) { mostraAvviso('❌ Errore: ' + err.message); }
}

async function nmCopiaFiloFormattato() {
  if (!nmCommessaCorrente || !nmCartellaCorrente) { mostraAvviso('❌ Nessuna cartella aperta'); return; }
  try {
    const doc = await nmGetCollection().doc(nmCommessaCorrente).get();
    if (!doc.exists) return;
    const numeri = (doc.data().cartelle && doc.data().cartelle[nmCartellaCorrente]) || [];
    if (numeri.length === 0) { mostraAvviso('⚠️ Nessun numero'); return; }

    let testi = numeri.flatMap(n => {
      const testoPulito = formattaTestoNumero(n.testo || '').replace(/^'/, '').trim();
      return espandiNumeroComplesso(testoPulito);
    });
    
    const testoPlain = testi.join('\n');
    
    // Formato esatto 23x4, Arial Formato 2
    let htmlTabella = `<div style="font-family: Arial, sans-serif; font-size: 14pt; line-height: 1.1;">`;
    testi.forEach(t => {
      htmlTabella += `<div>${t}</div>`;
    });
    htmlTabella += '</div>';

    try {
      const blobHtml = new Blob([htmlTabella], { type: 'text/html' });
      const blobPlain = new Blob([testoPlain], { type: 'text/plain' });
      await navigator.clipboard.write([new ClipboardItem({ 
        'text/html': blobHtml, 
        'text/plain': blobPlain 
      })]);
      mostraAvviso(`✅ Copiati ${testi.length} numeri in formato FILO Arial 2. Incolla in Phoenix.`);
    } catch (err) {
      // Fallback per testo semplice
      const textarea = document.createElement('textarea');
      textarea.value = testoPlain;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      mostraAvviso(`✅ Copiati ${testi.length} numeri (solo testo).`);
    }
  } catch (err) { mostraAvviso('❌ Errore: ' + err.message); }
}

// ============================================
// PROTOCOLLO MALATTIA
// ============================================
function nmInitProtocolloInputs() {
  const inputs = document.querySelectorAll('.protocollo-digit');
  if (inputs.length === 0) return;
  inputs.forEach((input, index) => {
    if (input.dataset.protocolloInit === '1') return;
    input.dataset.protocolloInit = '1';
    input.addEventListener('input', (e) => {
      e.target.value = e.target.value.replace(/[^0-9]/g, '').slice(0, 1);
      if (e.target.value.length === 1 && index < inputs.length - 1) inputs[index + 1].focus();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && e.target.value === '' && index > 0) {
        e.preventDefault(); inputs[index - 1].focus(); inputs[index - 1].value = '';
      }
      if (e.key === 'ArrowLeft' && index > 0) { e.preventDefault(); inputs[index - 1].focus(); }
      if (e.key === 'ArrowRight' && index < inputs.length - 1) { e.preventDefault(); inputs[index + 1].focus(); }
    });
    input.addEventListener('paste', (e) => {
      e.preventDefault();
      const testo = (e.clipboardData || window.clipboardData).getData('text');
      const cifre = testo.replace(/[^0-9]/g, '').slice(0, 9);
      if (cifre.length > 0) {
        for (let i = 0; i < inputs.length; i++) inputs[i].value = cifre[i] || '';
        const ultima = Math.min(cifre.length, inputs.length) - 1;
        if (ultima >= 0) inputs[ultima].focus();
      }
    });
  });
}
function nmLeggiProtocollo() {
  let p = '';
  document.querySelectorAll('.protocollo-digit').forEach(i => p += i.value);
  return p;
}
function nmSvuotaProtocollo() { document.querySelectorAll('.protocollo-digit').forEach(i => i.value = ''); }
function nmCompilaProtocollo(protocollo) {
  const inputs = document.querySelectorAll('.protocollo-digit');
  const cifre = String(protocollo || '').replace(/[^0-9]/g, '');
  inputs.forEach((input, i) => input.value = cifre[i] || '');
}

// ============================================
// PROTOCOLLO MODALE
// ============================================
function apriModificaProtocollo(idRichiesta) {
  const richiesta = dati.richieste.find(r => r.id === idRichiesta);
  if (!richiesta) { mostraAvviso('❌ Richiesta non trovata'); return; }
  if (richiesta.tipo !== 'malattia') { mostraAvviso('⚠️ Il protocollo è solo per le richieste di malattia'); return; }
  window._idRichiestaProtocollo = idRichiesta;
  nmCompilaProtocolloModale(richiesta.protocollo || '');
  document.getElementById('modal-protocollo').classList.add('active');
  setTimeout(() => {
    const inputs = document.querySelectorAll('.protocollo-digit-modale');
    for (const input of inputs) { if (!input.value) { input.focus(); break; } }
  }, 200);
}
function chiudiModificaProtocollo() {
  document.getElementById('modal-protocollo').classList.remove('active');
  window._idRichiestaProtocollo = null;
}
function nmCompilaProtocolloModale(protocollo) {
  const inputs = document.querySelectorAll('.protocollo-digit-modale');
  const cifre = String(protocollo || '').replace(/[^0-9]/g, '');
  inputs.forEach((input, i) => input.value = cifre[i] || '');
}
function nmLeggiProtocolloModale() {
  let p = '';
  document.querySelectorAll('.protocollo-digit-modale').forEach(i => p += i.value);
  return p;
}
function nmInitProtocolloModale() {
  const inputs = document.querySelectorAll('.protocollo-digit-modale');
  if (inputs.length === 0) return;
  inputs.forEach((input, index) => {
    if (input.dataset.protocolloInit === '1') return;
    input.dataset.protocolloInit = '1';
    input.addEventListener('input', (e) => {
      e.target.value = e.target.value.replace(/[^0-9]/g, '').slice(0, 1);
      if (e.target.value.length === 1 && index < inputs.length - 1) inputs[index + 1].focus();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && e.target.value === '' && index > 0) {
        e.preventDefault(); inputs[index - 1].focus(); inputs[index - 1].value = '';
      }
    });
  });
}
async function salvaProtocolloModale() {
  if (!window._idRichiestaProtocollo) return;
  const protocollo = nmLeggiProtocolloModale();
  const msg = document.getElementById('msg-protocollo');
  if (protocollo.length !== 9 || !/^\d{9}$/.test(protocollo)) { msg.innerHTML = '<div class="error">❌ Inserisci tutte e 9 le cifre</div>'; return; }
  try {
    const richiesta = dati.richieste.find(r => r.id === window._idRichiestaProtocollo);
    if (!richiesta) { msg.innerHTML = '<div class="error">❌ Richiesta non trovata</div>'; return; }
    richiesta.protocollo = protocollo;
    await richAggiorna(richiesta.id, { protocollo });
    msg.innerHTML = '<div class="success">✅ Protocollo aggiornato!</div>';
    setTimeout(() => { chiudiModificaProtocollo(); caricaRichiesteAdmin(); }, 800);
  } catch (err) {
    msg.innerHTML = '<div class="error">❌ Errore: ' + nmEscapaHtml(err.message) + '</div>';
  }
}

// ============================================
// ✅ FIX85 (2026-fix86): TASTO INDIETRO DI SISTEMA
// Regola di Adem (15/12/2026): ogni Indietro porta UN passaggio
// indietro, fino alla schermata home; dalla home un altro
// Indietro esce dall'app normalmente. E chi esce e rientra NON
// deve rifare il login (sessione sempre persistente, vedi
// impostaPersistenzaAuth: si esce solo con Logout esplicito).
//
// Perche' fix83 non funzionava (provato da Adem sul telefono:
// primo Indietro dal modello OK, secondo Indietro usciva
// dall'app): in fix83 NESSUNA azione in avanti (sezione,
// commessa, modello, zona) creava una voce di cronologia; tutta
// la profondita' interna poggiava su UNA sola voce "sentinella"
// inserita all'avvio e reinserita a ogni popstate. Il pulsante
// "‹ Indietro" in app pero' faceva il passo SENZA passare dalla
// cronologia, e l'Indietro che il browser consuma per uscire
// dal fullscreen vero (pulsante Orizzontale/Gira e ingrandisci)
// non passa dal conteggio della sentinella: bastava UNA di
// queste pressioni perche' pila interna e cronologia non
// coincidessero piu' — livelli ancora aperti dentro l'app ma
// cronologia vuota, e l'Indietro successivo chiudeva l'app.
//
// fix85: UNA voce di cronologia per OGNI livello interno.
// - Cambio sezione (showTab): una voce + sezione precedente in
//   pila (_navNotaTab).
// - Pagina 3D: una voce per livello (vedi _p3dSpingi e il
//   livello "home commessa" spinto da apriCommessa3D).
// - popstate: consuma ESATTAMENTE un livello, senza reinserire
//   nulla. Alla home non resta nessuna voce dell'app: Indietro
//   esce, come chiesto.
// - Il pulsante "‹ Indietro" in app chiama history.back():
//   stessa strada del tasto di sistema, un solo conteggio.
// - Numeri Mancanti: i suoi passi restano del gestore NM qui
//   sotto (FIX #11); questo listener e' registrato PRIMA e lo
//   riconosce da _nmHistoryState, senza consumare nulla.
// - Fullscreen vero: l'Indietro che esce dal fullscreen NON e'
//   un passo di navigazione; fullscreenchange lo segnala e il
//   popstate immediatamente successivo viene ignorato.
// ============================================
let _navTabStack = [];
let _navTabCorrente = null;
let _navTornaInCorso = false;
let _navProfondita = 0;   // voci di cronologia create dall'app e ancora da consumare
let _navLoggato = false;  // stato login all'ultimo showTab (per azzerare a login/logout)
let _navFsUscitoA = 0;    // quando il browser e' uscito dal fullscreen vero

function _navHomeTab() {
  return (utenteCorrente && utenteCorrente.ruolo === 'admin') ? 'calendario' : 'registra';
}
function _navSpingiPasso() {
  _navProfondita++;
  try { history.pushState({ mecroyNav: 'passo' }, ''); } catch (e) {}
}
function _navNotaTab(tab) {
  // showTab rimette sempre Numeri Mancanti alla sua schermata
  // base: allinea anche lo stato usato dal gestore NM.
  if (tab === 'numeri-mancanti') window._nmHistoryState = 'commesse';
  const loggato = !!utenteCorrente;
  if (loggato !== _navLoggato) {
    // Login o logout appena avvenuti: la navigazione riparte
    // pulita dalla schermata che si sta aprendo (la home resta
    // senza voci: da li' Indietro esce).
    _navLoggato = loggato;
    _navTabStack = [];
    _navProfondita = 0;
    _navTabCorrente = tab;
    return;
  }
  if (_navTornaInCorso) { _navTabCorrente = tab; return; }
  if (_navTabCorrente && _navTabCorrente !== tab) {
    if (loggato) {
      if (_navTabStack[_navTabStack.length - 1] !== _navTabCorrente) _navTabStack.push(_navTabCorrente);
      if (_navTabStack.length > 30) _navTabStack.shift();
      _navSpingiPasso();
    }
  }
  _navTabCorrente = tab;
}
function _navVaiTab(tab) {
  _navTornaInCorso = true;
  try { showTab(tab); } catch (e) {}
  _navTornaInCorso = false;
  _navTabCorrente = tab;
}
function _navIndietroTab() {
  const attiva = (typeof pannelloAttivo === 'function') ? pannelloAttivo() : null;
  while (_navTabStack.length) {
    const prev = _navTabStack.pop();
    if (prev && prev !== attiva && document.getElementById('panel-' + prev)) { _navVaiTab(prev); return; }
  }
  const home = _navHomeTab();
  if (attiva && attiva !== home) { _navVaiTab(home); return; }
  // Gia' alla schermata principale: nessuna voce da consumare,
  // il prossimo Indietro esce dall'app (comportamento normale).
}
function _navNotaUscitaFullscreen() {
  if (!document.fullscreenElement && !document.webkitFullscreenElement) _navFsUscitoA = Date.now();
}
document.addEventListener('fullscreenchange', _navNotaUscitaFullscreen);
document.addEventListener('webkitfullscreenchange', _navNotaUscitaFullscreen);
window.addEventListener('popstate', function () {
  // Indietro che esce dal fullscreen vero del viewer 3D: non e'
  // un passo di navigazione, non consuma nessun livello.
  if (typeof _pagina3dAperta === 'function' && _pagina3dAperta()
      && _navFsUscitoA && (Date.now() - _navFsUscitoA) < 700) {
    _navFsUscitoA = 0;
    return;
  }
  // Numeri Mancanti dentro commessa/cartella/popup: gestisce il
  // listener NM registrato dopo (FIX #11); le sue voci non sono
  // conteggiate in _navProfondita e non vanno consumate qui.
  const panelNM = document.getElementById('panel-numeri-mancanti');
  if (panelNM && panelNM.classList.contains('active')
      && window._nmHistoryState && window._nmHistoryState !== 'commesse') {
    return;
  }
  // Voce non creata dall'app (residuo o voce del browser): ignora.
  if (_navProfondita <= 0) return;
  _navProfondita--;
  // Pagina 3D aperta sopra le sezioni: un livello alla volta.
  if (typeof _pagina3dAperta === 'function' && _pagina3dAperta()) {
    _p3dPassoIndietro();
    return;
  }
  _navIndietroTab();
}, false);

// ============================================
// ✅ FIX #11: HISTORY PULITA
// ============================================
function nmPushHistory(state) {
  const precedente = window._nmHistoryState || 'commesse';
  if (precedente === state) return;
  window._nmHistoryState = state;
  history.pushState({ nmState: state, precedente }, '', location.pathname);
}

window.addEventListener('popstate', function (event) {
  const panelNM = document.getElementById('panel-numeri-mancanti');
  if (!panelNM || !panelNM.classList.contains('active')) return;
  const stato = event.state?.nmState || 'commesse';
  if (stato === 'commesse') {
    nmMostraSchermataCommesse();
    nmCaricaListaCommesse();
    window._nmHistoryState = 'commesse';
  } else if (stato === 'cartelle') {
    nmChiudiPopup();
    nmMostraSchermataCartelle();
    window._nmHistoryState = 'cartelle';
  }
}, false);

// ============================================
// FOTO DIPENDENTE
// ============================================
function ridimensionaFoto(file, maxSize = 400) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > height) { if (width > maxSize) { height = Math.round(height * maxSize / width); width = maxSize; } }
        else { if (height > maxSize) { width = Math.round(width * maxSize / height); height = maxSize; } }
        const canvas = document.createElement('canvas');
        canvas.width = width; canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.onerror = () => reject(new Error('Immagine non valida'));
      img.src = e.target.result;
    };
    reader.onerror = () => reject(new Error('Errore lettura file'));
    reader.readAsDataURL(file);
  });
}

function htmlAvatar(utente, size = 'sm') {
  const classe = 'foto-avatar foto-avatar-' + size;
  if (utente && utente.foto) return `<div class="${classe}"><img src="${utente.foto}" alt="foto" /></div>`;
  return `<div class="${classe}"><i class="fas fa-user"></i></div>`;
}

async function gestisciFileNuovoDipendente(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  if (!file.type.startsWith('image/')) { mostraAvviso('⚠️ Seleziona un file immagine'); return; }
  try {
    const base64 = await ridimensionaFoto(file);
    window._fotoNuovoDipendenteBase64 = base64;
    const preview = document.getElementById('dip-foto-preview');
    if (preview) preview.innerHTML = `<img src="${base64}" alt="foto" />`;
    const btnRimuovi = document.getElementById('dip-foto-rimuovi');
    if (btnRimuovi) btnRimuovi.style.display = 'inline-block';
  } catch (err) { mostraAvviso('❌ Errore nel caricamento della foto'); }
}
function rimuoviFotoNuovoDipendente() {
  window._fotoNuovoDipendenteBase64 = null;
  const preview = document.getElementById('dip-foto-preview');
  if (preview) preview.innerHTML = '<i class="fas fa-user"></i>';
  const btnRimuovi = document.getElementById('dip-foto-rimuovi');
  if (btnRimuovi) btnRimuovi.style.display = 'none';
  const inputFile = document.getElementById('dip-foto-file');
  if (inputFile) inputFile.value = '';
}

// Foto editor (zoom + trascina)
const _editorState = {
  scale: 1, x: 0, y: 0,
  imgNaturalW: 0, imgNaturalH: 0,
  baseScale: 1, minScale: 0.5, maxScale: 4,
  lastPinchDist: 0, dragging: false, lastX: 0, lastY: 0
};

function initFotoEditor() {
  const viewport = document.getElementById('foto-editor-viewport');
  if (!viewport || viewport.dataset.editorInit === '1') return;
  viewport.dataset.editorInit = '1';
  viewport.style.webkitUserSelect = 'none';
  viewport.style.webkitTouchCallout = 'none';
  viewport.addEventListener('mousedown', (e) => {
    if (!_editorState.imgNaturalW) return;
    _editorState.dragging = true;
    _editorState.lastX = e.clientX; _editorState.lastY = e.clientY;
    e.preventDefault();
  });
  window.addEventListener('mousemove', (e) => {
    if (!_editorState.dragging) return;
    _editorState.x += e.clientX - _editorState.lastX;
    _editorState.y += e.clientY - _editorState.lastY;
    _editorState.lastX = e.clientX; _editorState.lastY = e.clientY;
    applicaTrasformazioneEditor();
  });
  window.addEventListener('mouseup', () => { _editorState.dragging = false; });
  viewport.addEventListener('wheel', (e) => {
    if (!_editorState.imgNaturalW) return;
    e.preventDefault();
    cambiaZoomEditor(e.deltaY > 0 ? -0.1 : 0.1);
  }, { passive: false });
  viewport.addEventListener('touchstart', (e) => {
    if (!_editorState.imgNaturalW) return;
    if (e.touches.length === 1) {
      _editorState.dragging = true;
      _editorState.lastX = e.touches[0].clientX;
      _editorState.lastY = e.touches[0].clientY;
    } else if (e.touches.length === 2) {
      _editorState.dragging = false;
      _editorState.lastPinchDist = distanzaTouch(e.touches);
    }
  }, { passive: true });
  viewport.addEventListener('touchmove', (e) => {
    if (!_editorState.imgNaturalW) return;
    e.preventDefault();
    if (e.touches.length === 1 && _editorState.dragging) {
      _editorState.x += e.touches[0].clientX - _editorState.lastX;
      _editorState.y += e.touches[0].clientY - _editorState.lastY;
      _editorState.lastX = e.touches[0].clientX;
      _editorState.lastY = e.touches[0].clientY;
      applicaTrasformazioneEditor();
    } else if (e.touches.length === 2) {
      const d = distanzaTouch(e.touches);
      const delta = (d - _editorState.lastPinchDist) / 150;
      _editorState.lastPinchDist = d;
      cambiaZoomEditor(delta);
    }
  }, { passive: false });
  viewport.addEventListener('touchend', () => {
    _editorState.dragging = false;
    _editorState.lastPinchDist = 0;
  });
}
function distanzaTouch(touches) {
  const dx = touches[0].clientX - touches[1].clientX;
  const dy = touches[0].clientY - touches[1].clientY;
  return Math.sqrt(dx * dx + dy * dy);
}
function cambiaZoomEditor(delta) {
  _editorState.scale = Math.max(_editorState.minScale, Math.min(_editorState.maxScale, _editorState.scale + delta));
  applicaTrasformazioneEditor();
}
function applicaTrasformazioneEditor() {
  const img = document.getElementById('foto-editor-img');
  if (!img) return;
  const totalScale = _editorState.baseScale * _editorState.scale;
  img.style.transform = `translate(-50%, -50%) translate(${_editorState.x}px, ${_editorState.y}px) scale(${totalScale})`;
}
function caricaImmagineEditor(base64) {
  const img = document.getElementById('foto-editor-img');
  const placeholder = document.getElementById('foto-editor-placeholder');
  if (!img) return;
  img.style.display = 'block';
  img.style.opacity = '0';
  const onLoad = () => {
    const viewport = document.getElementById('foto-editor-viewport');
    const vw = viewport.clientWidth || 260;
    const vh = viewport.clientHeight || 260;
    const natW = img.naturalWidth, natH = img.naturalHeight;
    if (!natW || !natH) { img.style.opacity = '1'; return; }
    _editorState.imgNaturalW = natW;
    _editorState.imgNaturalH = natH;
    const circleSize = Math.min(vw, vh) * 0.77;
    _editorState.baseScale = Math.max(circleSize / natW, circleSize / natH);
    _editorState.scale = 1; _editorState.x = 0; _editorState.y = 0;
    img.style.width = natW + 'px';
    img.style.height = natH + 'px';
    applicaTrasformazioneEditor();
    if (placeholder) placeholder.style.display = 'none';
    img.style.display = 'block';
    img.style.opacity = '1';
  };
  if (img.complete && img.naturalWidth > 0 && img.src === base64) { onLoad(); return; }
  img.onload = onLoad;
  img.onerror = () => { img.style.opacity = '0'; };
  img.src = base64;
}
function generaFotoFinale(callback) {
  const img = document.getElementById('foto-editor-img');
  const viewport = document.getElementById('foto-editor-viewport');
  if (!img || !_editorState.imgNaturalW) { callback(null); return; }
  const vw = viewport.clientWidth, vh = viewport.clientHeight;
  const circleSize = Math.min(vw, vh) * 0.77;
  const outputSize = 400;
  const canvas = document.createElement('canvas');
  canvas.width = outputSize; canvas.height = outputSize;
  const ctx = canvas.getContext('2d');
  const totalScale = _editorState.baseScale * _editorState.scale;
  const centerImgX = _editorState.imgNaturalW / 2 - _editorState.x / totalScale;
  const centerImgY = _editorState.imgNaturalH / 2 - _editorState.y / totalScale;
  const cropSize = circleSize / totalScale;
  const srcX = centerImgX - cropSize / 2;
  const srcY = centerImgY - cropSize / 2;
  ctx.drawImage(img, srcX, srcY, cropSize, cropSize, 0, 0, outputSize, outputSize);
  callback(canvas.toDataURL('image/jpeg', 0.85));
}

function apriModaleFoto(username) {
  const utente = dati.utenti.find(u => u.username === username);
  if (!utente) { mostraAvviso('❌ Dipendente non trovato'); return; }
  window._usernameModaleFoto = username;
  window._fotoModaleBase64 = utente.foto || null;
  const nomeEl = document.getElementById('modal-foto-nome');
  if (nomeEl) nomeEl.textContent = utente.nome + ' ' + utente.cognome;
  document.getElementById('msg-foto').innerHTML = '';
  const imgEl = document.getElementById('foto-editor-img');
  const placeholder = document.getElementById('foto-editor-placeholder');
  const btnRimuovi = document.getElementById('foto-btn-rimuovi');
  const btnSalva = document.getElementById('foto-btn-salva');
  if (window._fotoModaleBase64) {
    imgEl.style.display = 'block'; placeholder.style.display = 'none';
    caricaImmagineEditor(window._fotoModaleBase64);
    btnRimuovi.style.display = 'inline-block';
  } else {
    imgEl.style.display = 'none'; placeholder.style.display = 'flex';
    _editorState.imgNaturalW = 0;
    btnRimuovi.style.display = 'none';
  }
  btnSalva.disabled = !window._fotoModaleBase64;
  setTimeout(initFotoEditor, 100);
  document.getElementById('modal-foto').classList.add('active');
}
async function gestisciFileFoto(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  if (!file.type.startsWith('image/')) { mostraAvviso('⚠️ Seleziona un file immagine'); return; }
  try {
    const base64 = await ridimensionaFoto(file, 1200);
    window._fotoModaleBase64 = base64;
    const imgEl = document.getElementById('foto-editor-img');
    const placeholder = document.getElementById('foto-editor-placeholder');
    const btnRimuovi = document.getElementById('foto-btn-rimuovi');
    const btnSalva = document.getElementById('foto-btn-salva');
    imgEl.style.display = 'block'; placeholder.style.display = 'none';
    btnRimuovi.style.display = 'inline-block';
    btnSalva.disabled = false;
    caricaImmagineEditor(base64);
  } catch (err) { mostraAvviso('❌ Errore nel caricamento'); }
}
async function rimuoviFotoModale() {
  if (!window._fotoModaleBase64) return;
  if (!(await confermaInApp('Rimuovere la foto di questo dipendente?'))) return;
  window._fotoModaleBase64 = null;
  _editorState.imgNaturalW = 0;
  const imgEl = document.getElementById('foto-editor-img');
  const placeholder = document.getElementById('foto-editor-placeholder');
  const btnRimuovi = document.getElementById('foto-btn-rimuovi');
  const btnSalva = document.getElementById('foto-btn-salva');
  imgEl.style.display = 'none'; placeholder.style.display = 'flex';
  btnRimuovi.style.display = 'none'; btnSalva.disabled = true;
}
async function salvaFotoModale() {
  if (!window._usernameModaleFoto) return;
  const utente = dati.utenti.find(u => u.username === window._usernameModaleFoto);
  if (!utente) return;
  const msg = document.getElementById('msg-foto');
  const btnSalva = document.getElementById('foto-btn-salva');
  if (!window._fotoModaleBase64) {
    try {
      delete utente.foto;
      await utenteAggiorna(utente.username, { foto: firebase.firestore.FieldValue.delete() });
      msg.innerHTML = '<div class="success">✅ Foto rimossa!</div>';
      setTimeout(() => { chiudiModaleFoto(); caricaListaDipendenti(); }, 700);
    } catch (err) { msg.innerHTML = '<div class="error">❌ ' + nmEscapaHtml(err.message) + '</div>'; }
    return;
  }
  btnSalva.disabled = true;
  const orig = btnSalva.innerHTML;
  btnSalva.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Salvataggio...';
  generaFotoFinale(async (base64Final) => {
    if (!base64Final) {
      msg.innerHTML = '<div class="error">❌ Errore durante il ritaglio</div>';
      btnSalva.disabled = false; btnSalva.innerHTML = orig; return;
    }
    try {
      utente.foto = base64Final;
      await utenteAggiorna(utente.username, { foto: base64Final });
      msg.innerHTML = '<div class="success">✅ Foto aggiornata!</div>';

      aggiornaFotoHeader();

      setTimeout(() => { chiudiModaleFoto(); caricaListaDipendenti(); }, 700);
    } catch (err) {
      msg.innerHTML = '<div class="error">❌ ' + nmEscapaHtml(err.message) + '</div>';
      btnSalva.disabled = false; btnSalva.innerHTML = orig;
    }
  });
}
function chiudiModaleFoto() {
  document.getElementById('modal-foto')?.classList.remove('active');
  window._usernameModaleFoto = null;
  window._fotoModaleBase64 = null;
  _editorState.imgNaturalW = 0;
  const inputFile = document.getElementById('foto-input-file');
  if (inputFile) inputFile.value = '';
}

// ============================================
// ✅ FIX #20: SCHERMATA BENVENUTO con timer cancellabile
// ============================================
function mostraSchermataBenvenuto(utente) {
  if (!utente) return;
  
  const overlay = document.getElementById('welcome-overlay');
  if (!overlay) return;

  // 🛑 Se l'overlay è già attivo, non fare nulla
  if (overlay.classList.contains('attivo')) return;

  // 🛑 Se il nome è già stato scritto, non riscriverlo
  const nomeEl = document.getElementById('welcome-nome');
  if (nomeEl && nomeEl.textContent.trim() !== '') return;

  const avatarEl = document.getElementById('welcome-avatar');
  
  if (avatarEl) {
    if (utente.foto) avatarEl.innerHTML = `<img src="${utente.foto}" alt="foto" />`;
    else avatarEl.innerHTML = '<i class="fas fa-user"></i>';
  }
  if (nomeEl) {
    nomeEl.textContent = t('benvenuto') + ' ' + (utente.nome || utente.username);
  }
  
  overlay.classList.add('attivo');
  overlay.classList.remove('uscita');
  
  if (window._timerBenvenuto) { clearTimeout(window._timerBenvenuto); window._timerBenvenuto = null; }
  
  window._timerBenvenuto = setTimeout(() => {
    overlay.classList.add('uscita');
    window._timerBenvenuto = setTimeout(() => {
      overlay.classList.remove('attivo');
      overlay.classList.remove('uscita');
      // Svuota il nome così al prossimo login si può riscrivere
      if (nomeEl) nomeEl.textContent = '';
    }, 400);
  }, 2000);
}
// ============================================
// AGGIUNGI REGISTRAZIONE MANUALE (admin)
// ============================================
function apriModaleAggiungiRegistrazione() {
  if (utenteCorrente?.ruolo !== 'admin') { mostraAvviso('Solo gli amministratori'); return; }
  const selDip = document.getElementById('addreg-dipendente');
  selDip.innerHTML = '<option value="">-- Seleziona --</option>';
  dati.utenti.filter(u => u.ruolo === 'dipendente').forEach(u => {
    selDip.innerHTML += `<option value="${u.username}">${u.nome} ${u.cognome} (${u.username})</option>`;
  });
  const selComm = document.getElementById('addreg-commessa');
  selComm.innerHTML = '<option value="">-- Seleziona commessa * --</option>';
  (dati.commesse || []).forEach(c => { selComm.innerHTML += `<option value="${c.id}">${nmEscapaHtml(nomeCommessaDisplay(c))}</option>`; });
  document.getElementById('addreg-data').value = new Date().toISOString().split('T')[0];
  document.getElementById('addreg-ora-inizio').value = '';
  document.getElementById('addreg-ora-fine').value = '';
  document.getElementById('addreg-descrizione').value = '';
  document.getElementById('addreg-straordinario').checked = false;
  document.getElementById('addreg-msg').innerHTML = '';
  ['addreg-ora-inizio', 'addreg-ora-fine'].forEach(id => {
    const el = document.getElementById(id);
    if (el && el.dataset.smartInit !== '1') initSmartTime(el);
  });
  document.getElementById('modal-aggiungi-reg').classList.add('active');
}
function chiudiModaleAggiungiReg() { document.getElementById('modal-aggiungi-reg')?.classList.remove('active'); }

async function salvaRegistrazioneManuale() {
  const username = document.getElementById('addreg-dipendente').value;
  const data = document.getElementById('addreg-data').value;
  const oraInizio = document.getElementById('addreg-ora-inizio').value;
  const oraFine = document.getElementById('addreg-ora-fine').value;
  const commessaId = parseInt(document.getElementById('addreg-commessa').value) || null;
  const descrizione = document.getElementById('addreg-descrizione').value.trim();
  const straordinario = document.getElementById('addreg-straordinario').checked;
  const msg = document.getElementById('addreg-msg');

  if (!username) { msg.innerHTML = '<div class="error">❌ Seleziona un dipendente</div>'; return; }
  if (!data) { msg.innerHTML = '<div class="error">❌ Inserisci la data</div>'; return; }
  if (!oraInizio || !oraFine) { msg.innerHTML = '<div class="error">❌ Inserisci ora inizio e fine</div>'; return; }
  if (oraInizio >= oraFine) { msg.innerHTML = '<div class="error">❌ L\'ora fine deve essere dopo l\'ora inizio</div>'; return; }
  if (!commessaId) { msg.innerHTML = '<div class="error">❌ ' + t('commessa_obbligatoria') + '</div>'; return; }
  if (!descrizione) { msg.innerHTML = '<div class="error">❌ Inserisci una descrizione</div>'; return; }

  // Regola Adem 16/12/2026 anche per l'aggiunta manuale admin: per
  // OGGI la fine non puo' superare l'ora attuale; date future bloccate.
  const erroreFuturoMan = erroreOrarioFuturo(data, oraFine, new Date());
  if (erroreFuturoMan) { msg.innerHTML = '<div class="error">❌ ' + erroreFuturoMan + '</div>'; return; }

  const minutiTotali = minutiOrario(oraFine) - minutiOrario(oraInizio);
  const oreNormali = calcolaOreLavoro(oraInizio, oraFine, false);
  const oreLavorate = calcolaOreLavoro(oraInizio, oraFine, straordinario);
  const isStraordinario = straordinario && oreLavorate > oreNormali;
  if (minutiTotali <= 0 || minutiTotali > 24 * 60) { msg.innerHTML = '<div class="error">❌ Ore non valide</div>'; return; }
  if (oreLavorate <= 0) { msg.innerHTML = '<div class="error">❌ Le ore si contano solo a mezz\'ore: servono almeno 27 minuti.</div>'; return; }

  const sovrapposta = trovaSovrapposizione(username, data, oraInizio, oraFine);
  if (sovrapposta) {
    msg.innerHTML = '<div class="error">❌ ' + messaggioSovrapposizione(data, sovrapposta) + '</div>';
    return;
  }

  const nuova = {
    id: Date.now() * 1000 + Math.floor(Math.random() * 1000),
    utente_id: username, commessa_id: commessaId, data,
    ora_inizio: oraInizio, ora_fine: oraFine,
    descrizione: descrizione + (isStraordinario ? ' (STRAORDINARIO)' : ''),
    tipo: 'lavoro', straordinario: isStraordinario, ore: oreLavorate, _manuale: true
  };
  try {
    await regAggiungi(nuova);
    upsertPerId(dati.registrazioni, nuova);
    dati.registrazioni = dedupPerId(dati.registrazioni);
    msg.innerHTML = '<div class="success">✅ Registrazione creata!</div>';
    setTimeout(() => {
      chiudiModaleAggiungiReg();
      if (dipendenteCorrenteDettaglio === username) applicaFiltriDipendente();
      caricaRegistrazioniModifica();
      caricaCalendario();
    }, 800);
  } catch (err) {
    msg.innerHTML = '<div class="error">❌ Errore: ' + nmEscapaHtml(err.message) + '</div>';
  }
}

// ============================================
// SMART TIME INPUT
// ============================================
const SMART_TIME_DEFS = {
  'ora-inizio': { next: 'ora-fine' },
  'ora-fine': { next: 'descrizione' },
  'recupero-ora-inizio': { next: 'recupero-ora-fine' },
  'recupero-ora-fine': { next: 'recupero-motivo' }
};
function initSmartTime(input) {
  if (!input || input.dataset.smartInit === '1') return;
  input.dataset.smartInit = '1';
  input.dataset.smartPhase = 'ore';
  input.dataset.smartOre = '';
  input.dataset.smartMinuti = '';
  input.addEventListener('focus', () => {
    if (input.dataset.smartOre.length === 2 && input.dataset.smartMinuti.length === 2) {
      input.dataset.smartPhase = 'ore';
      input.dataset.smartOre = '';
      input.dataset.smartMinuti = '';
      input.value = '';
    }
  });
  input.addEventListener('keydown', (e) => {
    const controllo = ['Backspace', 'Delete', 'Tab', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter'];
    if (controllo.includes(e.key)) {
      if (e.key === 'Backspace') { e.preventDefault(); gestisciBackspace(input); }
      if (e.key === 'Enter') { e.preventDefault(); saltaAlProssimo(input); }
      return;
    }
    if (!/^\d$/.test(e.key)) { e.preventDefault(); return; }
    e.preventDefault();
    gestisciCifra(input, e.key);
  });
}
function gestisciCifra(input, cifra) {
  const fase = input.dataset.smartPhase;
  let ore = input.dataset.smartOre;
  let minuti = input.dataset.smartMinuti;
  if (fase === 'ore') {
    if (ore === '') {
      if (cifra >= '3' && cifra <= '9') {
        ore = '0' + cifra;
        input.dataset.smartOre = ore;
        input.dataset.smartPhase = 'minuti';
        input.value = ore + ':';
        return;
      } else {
        ore = cifra;
        input.dataset.smartOre = ore;
        input.value = ore + ':';
        return;
      }
    } else {
      const oreNum = parseInt(ore + cifra, 10);
      if (oreNum >= 0 && oreNum <= 24) {
        const oreFinali = oreNum === 24 ? '24' : String(oreNum).padStart(2, '0');
        input.dataset.smartOre = oreFinali;
        input.dataset.smartPhase = 'minuti';
        input.value = oreFinali + ':';
        return;
      }
    }
  }
  if (fase === 'minuti') {
    if (minuti === '') {
      if (cifra >= '6' && cifra <= '9') {
        minuti = '0' + cifra;
        input.dataset.smartMinuti = minuti;
        input.value = input.dataset.smartOre + ':' + minuti;
        saltaAlProssimo(input);
        return;
      } else {
        minuti = cifra;
        input.dataset.smartMinuti = minuti;
        input.value = input.dataset.smartOre + ':' + minuti;
        return;
      }
    } else {
      const minNum = parseInt(minuti + cifra, 10);
      if (minNum >= 0 && minNum <= 59) {
        const minFinali = String(minNum).padStart(2, '0');
        input.dataset.smartMinuti = minFinali;
        input.value = input.dataset.smartOre + ':' + minFinali;
        saltaAlProssimo(input);
        return;
      }
    }
  }
}
function gestisciBackspace(input) {
  const fase = input.dataset.smartPhase;
  let ore = input.dataset.smartOre;
  let minuti = input.dataset.smartMinuti;
  if (fase === 'minuti') {
    if (minuti.length > 0) {
      minuti = minuti.slice(0, -1);
      input.dataset.smartMinuti = minuti;
      input.value = ore + ':' + minuti;
    } else {
      input.dataset.smartPhase = 'ore';
      if (ore.length > 0) { ore = ore.slice(0, -1); input.dataset.smartOre = ore; }
      input.value = ore + (ore ? ':' : '');
    }
  } else if (fase === 'ore') {
    if (ore.length > 0) {
      ore = ore.slice(0, -1);
      input.dataset.smartOre = ore;
      input.value = ore + (ore ? ':' : '');
    }
  }
}
function saltaAlProssimo(input) {
  const def = SMART_TIME_DEFS[input.id];
  if (def && def.next) {
    const next = document.getElementById(def.next);
    if (next) {
      setTimeout(() => { next.focus(); if (typeof next.select === 'function') next.select(); }, 50);
    }
  }
}

// ============================================
// NOTIFICHE PUSH FCM
// ============================================
const APP_VERSION = '2026-fix109';
const VAPID_KEY = 'BGDim7zjRi-WXyIDYoKnZjAX92fChXCHo1uUZKOef9l2cHSu6FJrInHrB4IEFAJewF8TrJCDzTsNR1BANwLUml0';

// Firebase Messaging + il suo service worker vengono caricati solo
// dopo il login, quando servono le notifiche: non all'apertura.
let _notificheNote = null;
function mostraToastNotifica(testo) {
  try {
    document.querySelectorAll('.toast-notifica').forEach((el, i) => { if (i > 0) el.remove(); });
    let toast = document.getElementById('toast-notifica');
    if (!toast) { toast = document.createElement('div'); toast.id = 'toast-notifica'; toast.className = 'toast-notifica'; document.body.appendChild(toast); }
    toast.textContent = String(testo || '').startsWith('🔔') || /^[✅❌⚠️🗑️]/.test(String(testo || '')) ? String(testo || '') : '🔔 ' + testo;
    toast.classList.add('visibile');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => toast.classList.remove('visibile'), 4500);
    toast.onclick = () => { toast.classList.remove('visibile'); if (typeof mostraNotifiche === 'function') mostraNotifiche(); };
  } catch (e) {}
}



// Ultimo errore notifiche salvato sul telefono (mai il token):
// la diagnostica admin lo mostra con passo e codice esatto, così
// Adem può riferirlo senza aprire la console.
function registraUltimoErroreNotifiche(err, passo) {
  try {
    localStorage.setItem('mecroy_notifiche_ultimo_errore', JSON.stringify({
      passo: (err && err.passoNotifiche) || passo || '?',
      codice: (err && err.code) || '',
      messaggio: String((err && err.message) || err || '').slice(0, 200),
      quando: new Date().toISOString()
    }));
  } catch (e) {}
}
function leggiUltimoErroreNotifiche() {
  try { return JSON.parse(localStorage.getItem('mecroy_notifiche_ultimo_errore') || 'null'); }
  catch (e) { return null; }
}
function escHtmlDiag(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
// getToken con SW non ancora attivo può fallire o restare appeso:
// aspetta che la registrazione FCM sia attiva (con timeout).
function attendiSwAttivo(reg, ms) {
  return new Promise(resolve => {
    if (!reg || reg.active) return resolve(true);
    const worker = reg.installing || reg.waiting;
    if (!worker) return resolve(false);
    const timer = setTimeout(() => resolve(!!reg.active), ms || 8000);
    worker.addEventListener('statechange', () => {
      if (worker.state === 'activated' || reg.active) {
        clearTimeout(timer); resolve(true);
      }
    });
  });
}

// Timeout per passo: nessuna promise deve lasciare il pulsante su
// "Attivazione..." per sempre (permesso silenziato da Chrome in PWA,
// registrazione SW lenta, getToken appeso, salvataggio offline).
function conTimeoutNotifiche(promise, ms, passo) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const err = new Error('timeout-' + passo);
      err.passoNotifiche = passo;
      err.timeoutNotifiche = true;
      reject(err);
    }, ms);
    Promise.resolve(promise).then(
      v => { clearTimeout(timer); resolve(v); },
      e => { clearTimeout(timer); if (e && !e.passoNotifiche) e.passoNotifiche = passo; reject(e); }
    );
  });
}

let _messagingPromise = null;
let _swMessagingReg = null;
function ottieniMessaging() {
  if (_messagingPromise) return _messagingPromise;
  _messagingPromise = (async () => {
    await caricaLibreriaLazy('messaging');
    if (!firebase.messaging.isSupported || !firebase.messaging.isSupported()) return null;
    if ('serviceWorker' in navigator) {
      // Scope separato: il service worker cache (service-worker.js)
      // occupa lo scope principale; se anche quello FCM usa lo stesso
      // scope si sostituiscono a vicenda e le push a app chiusa
      // arrivano a intermittenza (o mai).
      _swMessagingReg = await conTimeoutNotifiche(
        navigator.serviceWorker.register('./firebase-messaging-sw.js', {
          scope: './firebase-cloud-messaging-push-scope'
        }), 10000, 'service-worker');
      await attendiSwAttivo(_swMessagingReg, 8000);
    }
    const messaging = firebase.messaging();
    // App aperta in primo piano: FCM NON mostra nulla da solo,
    // senza onMessage la notifica sembrava persa.
    if (typeof messaging.onMessage === 'function' && !messaging._mecroyOnMessage) {
      messaging._mecroyOnMessage = true;
      messaging.onMessage(payload => {
        const titolo = (payload.notification && payload.notification.title) || (payload.data && payload.data.title) || 'MEC-ROY';
        const corpo = (payload.notification && payload.notification.body) || (payload.data && payload.data.body) || '';
        mostraToastNotifica(corpo ? titolo + ': ' + corpo : titolo);
        if (typeof aggiornaBadgeNotifiche === 'function') aggiornaBadgeNotifiche();
        if ('Notification' in window && Notification.permission === 'granted' && _swMessagingReg) {
          _swMessagingReg.showNotification(titolo, { body: corpo, icon: 'images/logo-icon.svg', badge: 'images/logo-icon.svg', data: { url: './index.html' } }).catch(() => {});
        }
      });
    }
    return messaging;
  })().catch(err => {
    _messagingPromise = null;
    throw err;
  });
  return _messagingPromise;
}

// Ogni esito deve dare un messaggio chiaro: mai silenzio al tocco.
// Il permesso va chiesto SUBITO nel gesto dell'utente (click), prima
// di qualsiasi await/lazy-load, altrimenti iOS/Chrome lo ignorano.
// Senza gesto (chiamata automatica dopo il login) prepariamo il token
// solo se il permesso è già stato concesso.
let _notificheInCorso = false;
async function chiediPermessoNotifiche(manuale) {
  // Mai due attivazioni insieme (login automatico + tocco manuale):
  // due requestPermission in parallelo fanno chiedere Allow due volte.
  if (_notificheInCorso) return;
  _notificheInCorso = true;
  try { return await _chiediPermessoNotifiche(manuale); }
  finally { _notificheInCorso = false; }
}
async function _chiediPermessoNotifiche(manuale) {
  const btn = document.getElementById('btn-attiva-notifiche');
  const avvisa = (chiave) => {
    if (!manuale) return;
    mostraToastNotifica(t(chiave));
    mostraAvviso(t(chiave));
  };
  const fine = () => {
    if (btn) { btn.disabled = false; }
    aggiornaPulsanteNotifiche();
  };

  if (!utenteCorrente || !utenteCorrente.username) {
    avvisa('notifiche_errore');
    return;
  }
  if (!('Notification' in window) || !('serviceWorker' in navigator)) {
    // iPhone in Safari (non installata): Notification non esiste.
    avvisa(dispositivoIOS() && !appInStandalone()
      ? 'notifiche_ios_installa' : 'notifiche_non_supportate');
    fine();
    return;
  }
  if (Notification.permission === 'denied') {
    avvisa('notifiche_bloccate');
    fine();
    return;
  }
  if (!manuale && Notification.permission !== 'granted') {
    // Niente prompt automatico senza gesto: resta il pulsante.
    aggiornaPulsanteNotifiche();
    return;
  }

  if (btn && manuale) {
    btn.disabled = true;
    const span = btn.querySelector('span');
    if (span) span.textContent = t('notifiche_attivazione');
  }
  // Scadenza totale: entro ~18 secondi deve sempre arrivare una
  // risposta chiara, mai "Attivazione..." infinito.
  const scadenza = Date.now() + 18000;
  const resto = (minimo) => Math.max(minimo, scadenza - Date.now());
  let riuscito = false;
  try {
    // 1. Permesso: prima cosa, nel gesto del click. Compatibile con
    //    la vecchia forma a callback (Safari) che non ritorna Promise.
    if (Notification.permission === 'default') {
      try { localStorage.setItem('mecroy_permesso_chiesto_il', new Date().toISOString()); } catch (e) {}
      const permesso = await conTimeoutNotifiche(new Promise(resolve => {
        let risolto = false;
        const done = p => { if (!risolto) { risolto = true; resolve(p); } };
        try {
          const r = Notification.requestPermission(done);
          if (r && typeof r.then === 'function') r.then(done).catch(() => done(Notification.permission));
        } catch (e) { done(Notification.permission); }
      }), resto(12000), 'permesso');
      if (permesso === 'denied') { avvisa('notifiche_bloccate'); return; }
      if (permesso !== 'granted') { avvisa('notifiche_permesso_negato'); return; }
    }

    // 2. Messaging + service worker dedicato (lazy, dopo il permesso)
    const messaging = await conTimeoutNotifiche(ottieniMessaging(), resto(8000), 'messaging');
    if (!messaging) {
      avvisa(dispositivoIOS() && !appInStandalone()
        ? 'notifiche_ios_installa' : 'notifiche_non_supportate');
      return;
    }
    const swReg = _swMessagingReg;
    const token = await conTimeoutNotifiche(messaging.getToken({
      vapidKey: VAPID_KEY,
      serviceWorkerRegistration: swReg
    }), resto(8000), 'token');
    if (!token) { avvisa('notifiche_errore'); return; }

    // 3. Salva il token (anche se l'utente non è ancora in dati.utenti)
    const utente = dati.utenti.find(u => u.username === utenteCorrente.username);
    const giaNoto = utente && utente.token_fcm === token
      && Array.isArray(utente.tokens_fcm) && utente.tokens_fcm.includes(token);
    if (!giaNoto) {
      if (utente) {
        utente.token_fcm = token;
        utente.tokens_fcm = Array.from(new Set([...(utente.tokens_fcm || []), token]));
      }
      const datiToken = {
        token_fcm: token,
        tokens_fcm: firebase.firestore.FieldValue.arrayUnion(token),
        token_aggiornato_il: new Date().toISOString()
      };
      await conTimeoutNotifiche((async () => {
        try {
          await utenteAggiorna(utenteCorrente.username, datiToken);
        } catch (e) {
          // Documento profilo mancante: crealo in merge. Se invece è
          // permission-denied (regole: campo password residuo, username
          // diverso dall'ID documento, ruolo non valido) l'errore deve
          // restare visibile in diagnostica con il suo codice.
          if (e && e.code === 'not-found') {
            await _dbFirestore().collection('utenti')
              .doc(utenteCorrente.username)
              .set({ username: utenteCorrente.username, ...datiToken }, { merge: true });
          } else { throw e; }
        }
      })(), resto(6000), 'salvataggio');
      console.log('🎉 Token FCM salvato con successo nel database!');
    }
    riuscito = true;
    try {
      localStorage.setItem('mecroy_notifiche_attive', 'true');
      localStorage.setItem('mecroy_notifiche_token_il', new Date().toISOString());
      localStorage.removeItem('mecroy_notifiche_ultimo_errore');
    } catch (e) {}
    avvisa('notifiche_attive');
  } catch (err) {
    console.error('❌ Errore FCM:', err);
    registraUltimoErroreNotifiche(err);
    // Se un passo è rimasto appeso, azzera la cache: il prossimo
    // tocco riparte da capo invece di riusare la promise bloccata.
    if (err && err.timeoutNotifiche) _messagingPromise = null;
    if (manuale) {
      const passo = err && err.passoNotifiche;
      const chiave = (err && err.timeoutNotifiche && passo === 'permesso')
        ? 'notifiche_timeout_permesso'
        : (err && err.timeoutNotifiche)
          ? 'notifiche_timeout_passo'
          : 'notifiche_errore';
      let testo = t(chiave);
      if (chiave === 'notifiche_timeout_passo' && passo) testo += ' (' + passo + ')';
      const dettaglio = ' [passo: ' + (passo || '?')
        + (err && err.code ? ', codice: ' + err.code : '')
        + (err && err.message ? ', ' + String(err.message).slice(0, 120) : '') + ']';
      mostraToastNotifica(testo);
      mostraAvviso(testo + dettaglio);
    }
  } finally {
    if (btn) {
      const span = btn.querySelector('span');
      // Dopo un fallimento il pulsante resta visibile e cliccabile
      // con scritto "Riprova notifiche".
      if (span) span.textContent = t(manuale && !riuscito
        && Notification.permission !== 'granted'
        ? 'notifiche_riprova' : 'notifiche_attiva');
    }
    fine();
  }
}
function aggiornaPulsanteNotifiche() {
  const btn = document.getElementById('btn-attiva-notifiche');
  if (!btn) return;
  // Visibile finché le notifiche non sono attive: anche se non
  // supportate, il tocco spiega perché (es. iPhone senza installazione).
  // Attive davvero solo con permesso concesso E token salvato:
  // se il token fallisce, il pulsante resta per riprovare.
  let tokenOk = false;
  try { tokenOk = localStorage.getItem('mecroy_notifiche_attive') === 'true'; } catch (e) {}
  // Permesso già concesso = mai più pulsante né richiesta Allow:
  // il token si rinnova in silenzio al login. Il flag locale perso
  // (altro contesto browser/app) non deve far ricomparire il pulsante.
  const attive = ('Notification' in window) && Notification.permission === 'granted';
  btn.style.setProperty('display', attive ? 'none' : '', 'important');
  const btnDiag = document.getElementById('btn-diagnostica-notifiche');
  if (btnDiag) {
    const admin = !!(typeof utenteCorrente !== 'undefined' && utenteCorrente
      && utenteCorrente.ruolo === 'admin');
    btnDiag.style.setProperty('display', admin ? '' : 'none', 'important');
  }
}
function chiudiDiagnosticaNotifiche() {
  const m = document.getElementById('modal-diagnostica-notifiche');
  if (m) m.classList.remove('active');
}
// Pannello admin: stato reale su QUESTO telefono, senza token intero.
async function mostraDiagnosticaNotifiche() {
  const modal = document.getElementById('modal-diagnostica-notifiche');
  const body = document.getElementById('diagnostica-notifiche-body');
  if (!modal || !body) return;
  modal.classList.add('active');
  body.textContent = '…';
  const righe = [];
  const riga = (k, v) => righe.push('<div><strong>' + escHtmlDiag(k) + ':</strong> ' + escHtmlDiag(v) + '</div>');
  riga('Versione app', APP_VERSION);
  riga('Telefono', dispositivoIOS() ? 'iPhone/iPad' : (/Android/i.test(navigator.userAgent) ? 'Android' : 'Altro'));
  riga('Apertura', appInStandalone() ? 'App installata (Home)' : 'Browser');
  riga('Permesso notifiche', ('Notification' in window) ? Notification.permission : 'Notification non disponibile');
  riga('Indirizzo (origin)', location.origin + location.pathname);
  try { riga('Permesso chiesto il', localStorage.getItem('mecroy_permesso_chiesto_il') || 'mai su questo contesto'); } catch (e) {}
  riga('Utente', (typeof utenteCorrente !== 'undefined' && utenteCorrente) ? utenteCorrente.username : '-');
  let tokenProfilo = false;
  try {
    const u = (typeof dati !== 'undefined' && dati.utenti || [])
      .find(x => utenteCorrente && x.username === utenteCorrente.username);
    tokenProfilo = !!(u && (u.token_fcm || (Array.isArray(u.tokens_fcm) && u.tokens_fcm.length)));
  } catch (e) {}
  let flagToken = false, tokenIl = '';
  try {
    flagToken = localStorage.getItem('mecroy_notifiche_attive') === 'true';
    tokenIl = localStorage.getItem('mecroy_notifiche_token_il') || '';
  } catch (e) {}
  riga('Token salvato (profilo)', tokenProfilo ? 'sì' : 'no');
  riga('Token salvato (questo telefono)', flagToken ? ('sì' + (tokenIl ? ' il ' + tokenIl : '')) : 'no');
  if ('serviceWorker' in navigator) {
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      if (!regs.length) riga('Service worker', 'nessuno registrato');
      regs.forEach(reg => {
        const stato = reg.active ? 'attivo' : (reg.installing ? 'installazione' : (reg.waiting ? 'in attesa' : 'senza worker'));
        riga('Service worker', stato + ' — ' + reg.scope);
      });
    } catch (e) { riga('Service worker', 'errore lettura: ' + (e && e.message || e)); }
  } else {
    riga('Service worker', 'non supportato');
  }
  const ult = leggiUltimoErroreNotifiche();
  riga('Ultimo errore', ult
    ? (ult.quando + ' — passo ' + ult.passo
       + (ult.codice ? ', codice ' + ult.codice : '')
       + (ult.messaggio ? ', ' + ult.messaggio : ''))
    : 'nessuno');
  body.innerHTML = righe.join('');
}
// Prova locale: distingue permesso/SW del telefono da FCM/Cloud Function.
async function provaNotificaLocale() {
  try {
    if (!('Notification' in window)) { mostraAvviso(t('notifiche_non_supportate')); return; }
    if (Notification.permission !== 'granted') { mostraAvviso(t('notifiche_bloccate')); return; }
    let reg = _swMessagingReg;
    if (!reg && 'serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      reg = regs.find(r => r.active) || regs[0] || null;
    }
    const opzioni = { body: 'Prova MEC-ROY ' + APP_VERSION, icon: 'images/logo-icon.svg', badge: 'images/logo-icon.svg', data: { url: './index.html' } };
    if (reg && reg.showNotification) {
      await reg.showNotification('MEC-ROY — prova', opzioni);
    } else {
      new Notification('MEC-ROY — prova', opzioni);
    }
    mostraAvviso(t('notifiche_prova_ok'));
  } catch (err) {
    registraUltimoErroreNotifiche(err, 'prova-locale');
    mostraAvviso(t('notifiche_errore') + ' [prova-locale'
      + (err && err.code ? ', codice: ' + err.code : '')
      + (err && err.message ? ', ' + String(err.message).slice(0, 120) : '') + ']');
  }
}
async function ascoltaRinnovoToken() {
  if (!utenteCorrente) return;
  try {
    const messaging = await ottieniMessaging();
    if (messaging && typeof messaging.onTokenRefresh === 'function') {
      messaging.onTokenRefresh(async () => { await chiediPermessoNotifiche(); });
    }
  } catch (err) {}
}

// ============================================
// INSTALLA APP (PWA) + SERVICE WORKER CACHE
// ============================================
let _promptInstalla = null;
const FLAG_APP_INSTALLATA = 'mecroy_app_installata';
// true solo se stiamo girando DENTRO l'app installata (standalone),
// non nel browser. Su iOS navigator.standalone, su Android/Chrome
// display-mode standalone/fullscreen.
function appInStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches
    || window.matchMedia('(display-mode: fullscreen)').matches
    || window.navigator.standalone === true;
}
function appGiaInstallata() {
  if (appInStandalone()) {
    try { localStorage.setItem(FLAG_APP_INSTALLATA, 'true'); } catch (e) {}
    return true;
  }
  try { return localStorage.getItem(FLAG_APP_INSTALLATA) === 'true'; }
  catch (e) { return false; }
}
// Chrome può dirci se la PWA è già installata anche dal browser.
async function controllaAppInstallata() {
  if (appInStandalone()) { aggiornaPulsantiInstalla(); return; }
  if (navigator.getInstalledRelatedApps) {
    try {
      const apps = await navigator.getInstalledRelatedApps();
      if (apps && apps.length > 0) {
        try { localStorage.setItem(FLAG_APP_INSTALLATA, 'true'); } catch (e) {}
      }
    } catch (e) { /* non supportato: si usa il flag locale */ }
  }
  aggiornaPulsantiInstalla();
}
function dispositivoIOS() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}
function aggiornaPulsantiInstalla() {
  // Nascosto se già installata/standalone. Visibile altrimenti anche
  // senza prompt pronto: il tocco dà istruzioni, mai silenzio.
  const mostra = !appGiaInstallata();
  ['btn-installa-login', 'btn-installa-header'].forEach(id => {
    const b = document.getElementById(id);
    // !important: un CSS sui pulsanti login forzava display:flex e
    // il pulsante restava visibile anche con app già installata.
    if (b) b.style.setProperty('display', mostra ? 'flex' : 'none', 'important');
  });
}
async function installaApp() {
  if (appGiaInstallata()) {
    aggiornaPulsantiInstalla();
    mostraAvviso(t('installa_gia'));
    return;
  }
  if (_promptInstalla) {
    const prompt = _promptInstalla;
    _promptInstalla = null; // un prompt si usa una volta sola
    try {
      await prompt.prompt();
      const scelta = await prompt.userChoice;
      if (scelta && scelta.outcome === 'accepted') {
        try { localStorage.setItem(FLAG_APP_INSTALLATA, 'true'); } catch (e) {}
        aggiornaPulsantiInstalla();
        mostraAvviso(t('installa_fatta'));
        return;
      }
      await confermaInApp(t('installa_istruzioni'), 'OK', { pericolo: false, etichettaAnnulla: t('conferma_annulla') });
    } catch (e) {
      // Prompt scaduto/consumato o app già installata da browser.
      console.warn('⚠️ Prompt installazione:', e);
      await confermaInApp(t('installa_istruzioni'), 'OK', { pericolo: false, etichettaAnnulla: t('conferma_annulla') });
    }
    aggiornaPulsantiInstalla();
    return;
  }
  if (dispositivoIOS()) {
    // Istruzioni sempre visibili: il box nel login non si vede
    // dall'header interno, quindi avviso (e box se siamo al login).
    const box = document.getElementById('installa-ios-istruzioni');
    const loginVisibile = document.getElementById('login-page')
      && document.getElementById('login-page').style.display !== 'none';
    if (box && loginVisibile) box.style.display = 'block';
    await confermaInApp(t('installa_ios'), 'OK', { pericolo: false, etichettaAnnulla: t('conferma_annulla') });
    return;
  }
  await confermaInApp(t('installa_istruzioni'), 'OK', { pericolo: false, etichettaAnnulla: t('conferma_annulla') });
}
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  _promptInstalla = e;
  // Se il browser propone l'installazione, l'app non è (più)
  // installata: il flag locale era vecchio (disinstallata).
  try { localStorage.removeItem(FLAG_APP_INSTALLATA); } catch (err) {}
  aggiornaPulsantiInstalla();
});
window.addEventListener('appinstalled', () => {
  _promptInstalla = null;
  try { localStorage.setItem(FLAG_APP_INSTALLATA, 'true'); } catch (e) {}
  aggiornaPulsantiInstalla();
});
// Se l'app viene aperta in standalone, il pulsante sparisce subito.
['(display-mode: standalone)', '(display-mode: fullscreen)'].forEach(q => {
  try {
    const mq = window.matchMedia(q);
    if (mq.addEventListener) mq.addEventListener('change', aggiornaPulsantiInstalla);
  } catch (e) {}
});
document.addEventListener('DOMContentLoaded', () => {
  aggiornaPulsantiInstalla();
  controllaAppInstallata();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) aggiornaPulsantiInstalla();
});
// Il SW cache va registrato sempre: senza, Chrome non propone
// l'installazione e l'app non funziona offline.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./service-worker.js').then(reg => {
      if (reg.update) reg.update().catch(() => {});
      reg.addEventListener('updatefound', () => {
        const nuovo = reg.installing;
        if (!nuovo) return;
        nuovo.addEventListener('statechange', () => {
          if (nuovo.state === 'installed' && navigator.serviceWorker.controller) {
            mostraToastNotifica(t('notifiche_nuova_versione'));
            const toast = document.getElementById('toast-notifica');
            if (toast) toast.onclick = () => location.reload();
          }
        });
      });
    }).catch(err => console.warn('SW cache:', err));
    aggiornaPulsantiInstalla();
    aggiornaPulsanteNotifiche();
  });
}

// ============================================
// LOGO / HELPER PDF
// ============================================
async function caricaLogoPerPDF() {
  // logo.js (logo base64, ~68KB) si scarica solo alla prima stampa PDF.
  try { await caricaLibreriaLazy('logo'); } catch (e) { return null; }
  return new Promise((resolve) => {
    if (typeof LOGO_BASE64 === 'undefined' || !LOGO_BASE64) { resolve(null); return; }
    const img = new Image();
    const timeout = setTimeout(() => resolve(null), 3000);
    img.onload = () => { clearTimeout(timeout); resolve(img); };
    img.onerror = () => { clearTimeout(timeout); resolve(null); };
    img.src = LOGO_BASE64;
  });
}

// ============================================
// DROPDOWN MENU
// ============================================
function toggleDropdown(nome, event) {
  if (event) event.stopPropagation();
  const menu = document.getElementById('dropdown-menu-' + nome);
  const btn = menu ? menu.previousElementSibling : null;
  if (!menu) return;
  if (menu.classList.contains('aperto')) {
    menu.classList.remove('aperto');
    if (btn) btn.classList.remove('aperto');
    return;
  }
  chiudiTuttiDropdown();
  menu.classList.add('aperto');
  if (btn) btn.classList.add('aperto');
}
function chiudiTuttiDropdown() {
  document.querySelectorAll('.dropdown-menu').forEach(m => m.classList.remove('aperto'));
  document.querySelectorAll('.dropdown-btn').forEach(b => b.classList.remove('aperto'));
}
document.addEventListener('click', function (e) {
  if (!e.target.closest('.dropdown')) chiudiTuttiDropdown();
});

// ============================================
// SESSIONI
// ============================================
function salvaSessione(username) {
  if (!username) return;
  localStorage.setItem('utente_loggato', username);
}
function cancellaSessione() { localStorage.removeItem('utente_loggato'); }
function leggiSessione() { return localStorage.getItem('utente_loggato'); }
function caricaCredenzialiSalvate() {
  // Solo il nome utente viene ricordato: mai la password.
  localStorage.removeItem('ricordami_password');
  if (localStorage.getItem('ricordami_attivo') === 'true') {
    const username = localStorage.getItem('ricordami_username');
    if (username) {
      document.getElementById('username').value = username;
      document.getElementById('ricordami').checked = true;
    }
  }
  document.getElementById('password').value = '';
}

function mostraSchermataLogin() {
  document.documentElement.classList.remove('sessione-probabile');
  const loginPage = document.getElementById('login-page');
  if (loginPage) {
    loginPage.style.display = 'block';
    loginPage.classList.add('pronta');
  }
  document.getElementById('main-page').style.display = 'none';
}

let _uscitaInCorso = false;
function gestisciUscitaUI() {
  if (_uscitaInCorso) return;
  _uscitaInCorso = true;
  try {
    cancellaSessione();
    cancellaCacheAvvio();
    // Tenda assistente: si chiude e la linguetta sparisce al logout.
    if (typeof assistenteTendaChiudi === 'function') assistenteTendaChiudi();
    const _ling = document.getElementById('assistente-tenda-linguetta');
    if (_ling) _ling.style.display = 'none';
    mostraStatoAggiornamento(null);
    utenteCorrente = null;
    _nmProfiloVerificato = null;
    _sessioneConfermata = false;
    _datiFreschi = false;
    _ultimoTentativoDati = null;
    _bioVerificato = false;

    // Ferma tutti i listener realtime
    [_unsubscribeSnapshot, _unsubReg, _unsubRich, _unsubNot, _unsubUt].forEach(fn => {
      if (typeof fn === 'function') { try { fn(); } catch (e) {} }
    });
    _unsubscribeSnapshot = _unsubReg = _unsubRich = _unsubNot = _unsubUt = null;

    const menuC = document.getElementById('commesse-menu');
    const aggC = document.getElementById('commesse-aggiungi');
    const anaC = document.getElementById('commesse-analizza');
    if (menuC) menuC.style.display = 'block';
    if (aggC) aggC.style.display = 'none';
    if (anaC) anaC.style.display = 'none';
    document.querySelectorAll('.modal.active').forEach(m => m.classList.remove('active'));
    mostraSchermataLogin();
    sessionStorage.removeItem('login_manuale');
    caricaCredenzialiSalvate();
    if (localStorage.getItem('ricordami_attivo') !== 'true') {
      document.getElementById('username').value = '';
    }
    document.getElementById('password').value = '';
    // Dopo il Logout con Ricordami: nome gia' precompilato e password
    // ricompilata dal telefono (se salvata), pronta da toccare Entra.
    if (localStorage.getItem('ricordami_attivo') === 'true') {
      compilaCredenzialeTelefono();
      setTimeout(() => { try { document.getElementById('password').focus(); } catch (e) {} }, 350);
    }
    setTimeout(() => { if (typeof aggiornaUILoginBiometrico === 'function') aggiornaUILoginBiometrico(); }, 300);
  } finally {
    _uscitaInCorso = false;
  }
}

async function logout() {
  _logoutEsplicito = true;
  // Uscita immediata, senza prediche: chi tocca Logout vuole uscire.
  // Con Ricordami attivo, al rientro nome utente e password (custodita
  // dal telefono) si ritrovano gia' compilati.
  try { if (auth) await auth.signOut(); } catch (e) { console.warn('⚠️ Logout Auth:', e); }
  gestisciUscitaUI();
}

// Ripristino sessione Firebase Auth all'avvio. Se sul dispositivo è
// attiva l'impronta per questo utente, l'ingresso automatico resta
// bloccato finché l'impronta (o la password) non viene verificata:
// l'impronta sblocca la sessione Auth già presente, non la sostituisce.
let _ripristinoInCorso = false;
let _logoutEsplicito = false;       // Logout toccato dall'utente: uscita immediata
let _authUtenteConfermato = false;  // Auth ha gia' dato un utente in questa pagina
let _timerAuthNullo = null;         // grazia su null transitorio all'avvio (fix31)
async function ripristinaSessioneAuth(user, tentativo = 0) {
  if (_loginInCorso || _entrataInCorso || _ripristinoInCorso) {
    // Non perdere la richiesta (es. ritorno da Numeri Mancanti mentre
    // un altro ripristino e' in corso): riprova appena si libera,
    // invece di restare fermi sulla schermata di login.
    setTimeout(() => {
      if (auth && auth.currentUser && (!utenteCorrente || _avvioDaCache)
          && !_nmApertoSenzaLogin) ripristinaSessioneAuth(auth.currentUser);
    }, 700);
    return;
  }
  if (utenteCorrente && !_avvioDaCache) return;
  if (_nmApertoSenzaLogin) return; // l'utente sta usando Numeri Mancanti
  _ripristinoInCorso = true;
  try {
    const hint = user.displayName
      || localStorage.getItem('ricordami_username')
      || leggiSessione();
    // Dati freschi in parallelo col profilo (niente serie profilo →
    // dati): Auth ha già confermato l'utente. Con impronta attiva
    // per questo utente non precaricare nulla prima dello sblocco.
    const bioHint = localStorage.getItem('bio_last_user');
    const improntaDaVerificare = !_bioVerificato && bioHint
      && (!hint || bioHint === hint)
      && localStorage.getItem(BIO_STORAGE_KEY + bioHint);
    if (!improntaDaVerificare) caricaDati();
    const profilo = await _conRetryPermessi(() => leggiProfiloPerAuth(user, hint));
    if (!profilo) {
      // MAI signOut qui: all'avvio, con rete debole/offline, Firestore
      // può rispondere vuoto dalla cache e il profilo sembra mancare.
      // Sloggare distruggerebbe la sessione "Ricordami" per sempre.
      throw Object.assign(new Error(t('auth_errore_profilo_mancante')),
        { code: 'mecroy/profilo-non-letto' });
    }
    // Sessione ricordata: aggiorna solo lo username ricordato.
    // NON richiamare setPersistence da loggati (fix31): la persistenza
    // si imposta al login, prima del signIn; cambiarla durante il
    // ripristino puo' far emettere un null transitorio e sloggare.
    if (localStorage.getItem('ricordami_attivo') === 'true') {
      salvaRicordami(profilo.username, true);
    }
    const bioUser = localStorage.getItem('bio_last_user');
    if (!_bioVerificato && bioUser === profilo.username
        && localStorage.getItem(BIO_STORAGE_KEY + bioUser)) {
      document.getElementById('username').value = profilo.username;
      if (_avvioDaCache) { cancellaCacheAvvio(); utenteCorrente = null; mostraStatoAggiornamento(null); }
      mostraSchermataLogin();
      if (typeof aggiornaUILoginBiometrico === 'function') aggiornaUILoginBiometrico();
      return;
    }
    let profiloPulito;
    if (navigator.onLine === false) {
      // Offline NON aspettare la scrittura di sincronizzazione:
      // Firestore la conferma solo con la rete e l'ingresso
      // resterebbe bloccato. La sincronizzazione parte lo stesso
      // (la persistenza la mette in coda) e l'ingresso usa i dati
      // del profilo letto dalla cache locale (2026-fix79).
      if (profilo.authUid && profilo.authUid !== user.uid) {
        const err = new Error(t('auth_errore_credenziali'));
        err.code = 'auth/invalid-credential';
        throw err;
      }
      profiloPulito = profiloSenzaPassword(profilo);
      profiloPulito.authUid = user.uid;
      profiloPulito.authEmail = user.email;
      profiloPulito.authMigrato = true;
      sincronizzaProfiloAuth(profilo, user).catch(() => {});
    } else {
      profiloPulito = await sincronizzaProfiloAuth(profilo, user);
    }
    const entrato = await entraInApp(profiloPulito, { benvenuto: false });
    if (!entrato && !utenteCorrente) throw new Error(t('auth_errore_rete'));
  } catch (err) {
    console.error('❌ Ripristino sessione fallito:', err);
    const codice = err && err.code ? err.code : '';
    // permission-denied NON è sessione invalida: può essere token non
    // ancora propagato. Mai cancellare cache/signOut per questo.
    const sessioneNonValida = [
      'auth/invalid-credential', 'auth/user-not-found', 'auth/user-disabled',
      'auth/invalid-user-token', 'auth/user-token-expired'].includes(codice);
    if (sessioneNonValida) {
      cancellaCacheAvvio();
      utenteCorrente = null;
      _sessioneConfermata = false;
      mostraStatoAggiornamento(null);
      mostraSchermataLogin();
      mostraErroreLogin(messaggioErroreAuth(err));
      return;
    }
    if (_avvioDaCache) {
      if (navigator.onLine === false) aggiornaIndicatoreOffline();
      else mostraStatoAggiornamento('⚠️ Dati non aggiornati: controlla la connessione', true);
    }
    if (tentativo < 3 && auth && auth.currentUser && (!utenteCorrente || _avvioDaCache)) {
      // Errore transitorio (rete/profilo): riprova senza chiedere la
      // password. La sessione resta salvata sul dispositivo.
      _ripristinoInCorso = false;
      setTimeout(() => ripristinaSessioneAuth(user, tentativo + 1),
        1500 * (tentativo + 1));
      return;
    }
    if (!_avvioDaCache) {
      mostraSchermataLogin();
      // Offline senza sessione/dati salvati: messaggio chiaro, non
      // un errore tecnico (2026-fix79).
      mostraErroreLogin(navigator.onLine === false
        ? 'Senza internet: per il primo accesso serve la connessione'
        : messaggioErroreAuth(err));
    }
  } finally {
    _ripristinoInCorso = false;
  }
}

let _authListenerAttivo = false;
// Cambio stato Auth (fix31). Un null PRIMA che Auth abbia mai dato un
// utente in questa pagina puo' essere transitorio al refresh (restore
// da IndexedDB lento, PWA Android/iPhone): non deve cancellare cache,
// hint di sessione e main provvisoria, altrimenti il refresh riporta
// al login anche con Ricordami attivo. Si aspetta qualche secondo
// ricontrollando auth.currentUser; solo un null confermato, un Logout
// esplicito o la perdita di una sessione gia' confermata in pagina
// portano alla schermata di login. Mai signOut qui.
function gestisciCambioAuth(user) {
  if (user) {
    _authUtenteConfermato = true;
    _logoutEsplicito = false;
    if (_timerAuthNullo) { clearTimeout(_timerAuthNullo); _timerAuthNullo = null; }
    if (_nmApertoSenzaLogin && !utenteCorrente) nmVerificaProfiloRicordato();
    else ripristinaSessioneAuth(user);
    return;
  }
  _nmProfiloVerificato = null;
  const sessioneAttesa = !_authUtenteConfermato && !_logoutEsplicito
    && (utenteCorrente || _avvioDaCache
      || localStorage.getItem('ricordami_attivo') === 'true');
  if (sessioneAttesa) {
    if (_timerAuthNullo) return; // grazia gia' in corso
    let controlli = 0;
    const ricontrolla = () => {
      _timerAuthNullo = null;
      if (auth && auth.currentUser) { gestisciCambioAuth(auth.currentUser); return; }
      controlli++;
      if (controlli < 3) {
        _timerAuthNullo = setTimeout(ricontrolla, 1200 * controlli);
        return;
      }
      // Null confermato dopo la grazia: sessione davvero assente.
      if (utenteCorrente) gestisciUscitaUI();
      else if (!_nmApertoSenzaLogin) mostraSchermataLogin();
      else nmAggiornaUIPermessi();
    };
    _timerAuthNullo = setTimeout(ricontrolla, 900);
    return;
  }
  _authUtenteConfermato = false;
  if (utenteCorrente) {
    // Sessione assente/scaduta o Logout esplicito: via cache e dati.
    gestisciUscitaUI();
  } else if (!_nmApertoSenzaLogin) {
    mostraSchermataLogin();
  } else {
    nmAggiornaUIPermessi();
  }
}
async function inizializzaAutenticazione() {
  if (!auth) { mostraSchermataLogin(); return; }
  if (_authListenerAttivo) return;
  _authListenerAttivo = true;
  // NON chiamare setPersistence all'avvio (fix31): la persistenza di
  // default Firebase e' LOCAL e al login la impostiamo prima del
  // signIn (sempre LOCAL dal fix85: la sessione resta finche' non
  // si fa Logout). Chiamarla qui, mentre Auth sta ripristinando la
  // sessione salvata, creava una race che poteva far emettere null
  // e riportare al login al refresh. Il listener si registra subito.
  auth.onAuthStateChanged(user => {
    gestisciCambioAuth(user);
    setTimeout(() => {
      if (typeof aggiornaUILoginBiometrico === 'function') aggiornaUILoginBiometrico();
    }, 300);
  });
  // Se il ripristino era fallito per la rete, riprova quando torna.
  window.addEventListener('online', () => {
    if (auth.currentUser && _nmApertoSenzaLogin && !utenteCorrente) {
      nmVerificaProfiloRicordato();
    } else if (auth.currentUser && (!utenteCorrente || _avvioDaCache) && !_nmApertoSenzaLogin) {
      ripristinaSessioneAuth(auth.currentUser);
    }
  });
}

// ============================================
// MIGRAZIONE (una tantum, funzione nascosta di riserva: nessun pulsante in interfaccia)
// ============================================
async function migraDatiVecchi() {
  if (typeof utenteCorrente === 'undefined' || !utenteCorrente || utenteCorrente.ruolo !== 'admin') {
    mostraAvviso('❌ Solo un admin può migrare'); return;
  }
  if (!(await confermaInApp('MIGRAZIONE DATI\n\nVerranno COPIATI i dati vecchi nelle nuove collezioni.\nGli array in dati/main resteranno come backup.\n\nProcedere?', 'Procedi', { pericolo: false }))) return;


  try {
    const snap = await _dbFirestore().collection('dati').doc('main').get();
    if (!snap.exists) { mostraAvviso('❌ dati/main non trovato'); return; }
    const d = snap.data();
    if (d.migrazione_fatta === true) { mostraAvviso('✅ Già migrato in data ' + d.migrazione_data); return; }

    const registrazioni = d.registrazioni || [];
    const richieste = d.richieste || [];
    const notifiche = d.notifiche || [];
    const utenti = d.utenti || [];
    let contaReg = 0, contaRich = 0, contaNot = 0, contaUt = 0;

    for (const u of utenti) {
      if (!u.username) continue;
      // Non ricopiare mai le vecchie password nelle nuove collezioni.
      await _dbFirestore().collection('utenti').doc(u.username).set(profiloSenzaPassword(u));
      contaUt++;
    }

    const BATCH = 500;
    for (let i = 0; i < registrazioni.length; i += BATCH) {
      const batch = _dbFirestore().batch();
      registrazioni.slice(i, i + BATCH).forEach(r => {
        batch.set(_dbFirestore().collection('registrazioni').doc(String(r.id)), r);
        contaReg++;
      });
      await batch.commit();
    }
    for (let i = 0; i < richieste.length; i += BATCH) {
      const batch = _dbFirestore().batch();
      richieste.slice(i, i + BATCH).forEach(r => {
        batch.set(_dbFirestore().collection('richieste').doc(String(r.id)), r);
        contaRich++;
      });
      await batch.commit();
    }
    for (let i = 0; i < notifiche.length; i += BATCH) {
      const batch = _dbFirestore().batch();
      notifiche.slice(i, i + BATCH).forEach(n => {
        batch.set(_dbFirestore().collection('notifiche').doc(String(n.id)), n);
        contaNot++;
      });
      await batch.commit();
    }

    await _dbFirestore().collection('dati').doc('main').update({
      migrazione_fatta: true,
      migrazione_data: new Date().toISOString(),
      migrazione_conteggi: { registrazioni: contaReg, richieste: contaRich, notifiche: contaNot, utenti: contaUt }
    });

    mostraAvviso(`✅ MIGRAZIONE COMPLETATA\n\n• ${contaReg} registrazioni\n• ${contaRich} richieste\n• ${contaNot} notifiche\n• ${contaUt} utenti`);
  } catch (err) {
    console.error('❌ Errore migrazione:', err);
    mostraAvviso('❌ Errore: ' + err.message + '\n\nRiprova. I dati vecchi non sono stati toccati.');
  }
}

document.addEventListener('DOMContentLoaded', function () {
  document.body.classList.remove('caricamento-js');
  popolaTendinaLingua();
  // Lingua dell'ultimo utente ricordato, non quella di default:
  // altrimenti il login lampeggia in italiano e poi cambia lingua.
  caricaLinguaSalvata(localStorage.getItem('utente_loggato')
    || localStorage.getItem('ricordami_username') || undefined);
  caricaCredenzialiSalvate();

  // Con sessione ricordata NON forzare il login visibile: resta
  // "Caricamento…" finché entraInApp mostra la main già pronta
  // (o mostraSchermataLogin se il ripristino fallisce).
  const loginPage = document.getElementById('login-page');
  if (!_firebaseDisponibile) {
    // Librerie Firebase non arrivate (offline al primissimo avvio o
    // cache browser svuotata): niente pagina morta. Login visibile
    // con messaggio chiaro e ricarica automatica al ritorno rete.
    document.documentElement.classList.remove('sessione-probabile');
    if (loginPage) loginPage.style.display = 'block';
    document.getElementById('main-page').style.display = 'none';
    mostraErroreLogin(navigator.onLine === false
      ? 'Senza internet: per il primo accesso serve la connessione'
      : '⚠️ Librerie non caricate: controlla la connessione e ricarica la pagina');
    window.addEventListener('online', () => location.reload());
    return;
  }

  // Avvio immediato: se c'è la cache dell'ultima sessione confermata
  // (Ricordami, niente impronta), la main compare subito già
  // configurata; Auth e dati freschi si aggiornano in sottofondo.
  const daCache = entraDaCacheAvvio();
  if (!daCache) {
    if (loginPage && !document.documentElement.classList.contains('sessione-probabile')) {
      loginPage.style.display = 'block';
    }
    document.getElementById('main-page').style.display = 'none';
  }

  if (!daCache) {
    const adesso = new Date();
    const calMese = document.getElementById('cal-mese');
    const calAnno = document.getElementById('cal-anno');
    if (calMese) calMese.value = adesso.getMonth() + 1;
    if (calAnno) calAnno.value = adesso.getFullYear();
  }

  // I dati si caricano solo dopo l'autenticazione (entraInApp):
  // con le regole Firestore chiuse non sono leggibili da sloggati.
  // Numeri Mancanti resta accessibile senza login.
  inizializzaAutenticazione();

  // Input protocollo
  nmInitProtocolloInputs();
  nmInitProtocolloModale();

  // Input NM
  const input4 = document.getElementById('nm-input-4cifre');
  const input6 = document.getElementById('nm-input-6char');
  if (input4) {
    input4.addEventListener('input', function () {
      this.value = this.value.replace(/[^0-9]/g, '').slice(0, 4);
      nmAggiornaPreview();
      if (this.value.length === 4) document.getElementById('nm-input-6char').focus();
    });
  }
  if (input6) {
    input6.addEventListener('input', function () {
      this.value = this.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
      nmAggiornaPreview();
    });
  }
  
  const inputPopup = document.getElementById('nm-input-numero');
  if (inputPopup) inputPopup.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); nmAggiungiNumero(); }
  });
  const cavoSinistra = document.getElementById('nm-cavo-sinistra');
  const cavoDestra = document.getElementById('nm-cavo-destra');
  if (cavoSinistra) cavoSinistra.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); document.getElementById('nm-cavo-destra').focus(); }
  });
  if (cavoDestra) cavoDestra.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); nmAggiungiNumero(); }
  });
  const inputAdmin = document.getElementById('nm-admin-password');
  if (inputAdmin) inputAdmin.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); nmConfermaCancellazione(); }
  });

  // Subito, non dopo 500ms: il pulsante impronta non deve far
  // saltare il login un attimo dopo la comparsa.
  if (typeof aggiornaUILoginBiometrico === 'function') aggiornaUILoginBiometrico();
});

// Click fuori modali
document.addEventListener('click', function (e) {
  const modali = [
    { id: 'modal-notifiche', chiudi: chiudiNotifiche },
    { id: 'modal-password', chiudi: chiudiModificaPassword },
    { id: 'modal-migrazione-password', chiudi: annullaMigrazionePassword },
    { id: 'modal-aziende', chiudi: chiudiModalAziende },
    { id: 'modal-backup', chiudi: chiudiModalBackup },
    { id: 'modal-dettaglio-commessa', chiudi: chiudiDettaglioCommessa },
    { id: 'modal-dettaglio-dipendente', chiudi: chiudiDettaglioDipendente },
    { id: 'modal-foto', chiudi: chiudiModaleFoto },
    { id: 'modal-aggiungi-reg', chiudi: chiudiModaleAggiungiReg },
    { id: 'nm-modal-crea-commessa', chiudi: nmChiudiCreaCommessa },
    { id: 'nm-modal-popup', chiudi: nmChiudiPopup },
    { id: 'nm-modal-admin', chiudi: nmChiudiAdmin },
    { id: 'modal-protocollo', chiudi: chiudiModificaProtocollo }
  ];
  modali.forEach(m => {
    const modal = document.getElementById(m.id);
    if (modal && e.target === modal) m.chiudi();
  });
});

console.log('✅ script.js — COMPLETO (versione corretta) caricato');

function caricaRegistrazioniOggi() {
  if (!utenteCorrente || utenteCorrente.ruolo === 'admin') return;
  const divLista = document.getElementById('lista-registrazioni-oggi');
  const divContenuto = document.getElementById('contenuto-registrazioni-oggi');
  if (!divLista || !divContenuto) return;
  const esc = typeof nmEscapaHtml === 'function' ? nmEscapaHtml : (x => String(x == null ? '' : x));
  const oggi = dataISO(new Date());

  // Salvate sul server (dati freschi o cache) + ancora in coda
  // offline sul telefono, insieme e ordinate per orario. La coda
  // è evidenziata gialla: il dipendente capisce subito che non è
  // ancora salvata in rete. Stesso id sul server = già inviata,
  // niente doppione.
  const server = (dati.registrazioni || []).filter(r =>
    registrazioneDiDipendente(r, utenteCorrente) &&
    dataISO(r.data) === oggi &&
    tipoRegistrazione(r) === 'lavoro');
  const idServer = new Set(server.map(r => String(r.id)));
  const firme = new Set();
  const righe = [];
  server.forEach(r => {
    const firma = [r.ora_inizio, r.ora_fine, r.commessa_id, r.descrizione].join('|');
    if (firme.has(firma)) return;
    firme.add(firma);
    righe.push({ r, inCoda: false, clientId: '' });
  });
  codaOfflineUtente(utenteCorrente.username)
    .filter(item => item.tipo !== 'recupero'
      && dataISO((item.payload || {}).data) === oggi
      && !idServer.has(String(item.client_id)))
    .forEach(item => righe.push({ r: item.payload || {}, inCoda: true, clientId: item.client_id }));

  if (!righe.length) {
    if (divContenuto.innerHTML) divContenuto.innerHTML = '';
    divLista.style.display = 'none';
    return;
  }
  righe.sort((a, b) => String(a.r.ora_inizio || '').localeCompare(String(b.r.ora_inizio || ''))
    || String(a.r.ora_fine || '').localeCompare(String(b.r.ora_fine || '')));

  let html = '<div class="table-wrapper" style="margin-top:0; border:none; box-shadow:none;"><table>';
  html += '<thead><tr><th>' + esc(t('reg_ore')) + '</th><th>' + esc(t('reg_commessa').replace(' *', '')) +
    '</th><th>' + esc(t('reg_desc').replace(' *', '')) + '</th><th>' + esc(t('reg_stato')) + '</th></tr></thead><tbody>';
  righe.forEach(({ r, inCoda, clientId }) => {
    const commessa = (dati.commesse || []).find(c => String(c.id) === String(r.commessa_id));
    const nomeCommessa = commessa ? nomeCommessaDisplay(commessa) : 'N/A';
    const isStr = isStraordinarioRegistrazione(r) ? ' ⭐' : '';
    const stato = inCoda
      ? '<span class="badge-coda-attesa">📴 ' + esc(t('coda_badge_attesa')) + '</span>' +
        '<button type="button" class="btn-primary btn-piccolo btn-coda-riprova" onclick="flushCodaOffline(true)">' +
        esc(t('coda_riprova')) + '</button>' +
        '<button type="button" class="coda-offline-del" aria-label="' + esc(t('coda_cancella')) +
        '" onclick="cancellaDaCodaOffline(\'' + esc(clientId) + '\')">🗑️</button>'
      : '<span class="badge-salvata">' + esc(t('coda_badge_salvata')) + '</span>';
    html += '<tr' + (inCoda ? ' class="riga-coda-offline"' : '') + '>' +
      '<td style="white-space:nowrap;"><strong>' + esc(r.ora_inizio || '') + ' - ' + esc(r.ora_fine || '') + '</strong>' + isStr + '</td>' +
      '<td>' + esc(nomeCommessa) + '</td>' +
      '<td class="reg-oggi-desc">' + esc(r.descrizione || '-') + '</td>' +
      '<td class="reg-oggi-stato">' + stato + '</td></tr>';
  });
  html += '</tbody></table></div>';
  // Niente ridisegno se identico: la riga gialla diventa verde
  // senza tremolio e senza doppioni quando l'invio riesce.
  if (divContenuto.innerHTML !== html) divContenuto.innerHTML = html;
  divLista.style.display = 'block';
}

function formattaTestoNumero(testo) {
  if (!testo) return '';
  
  let formattato = String(testo);
  
  // 1. Trasformiamo Gold e Silver per primi (prima di pulire)
  formattato = formattato.replace(/GOLD/gi, 'Gold');
  formattato = formattato.replace(/SILVER/gi, 'Silver');
  
  // 2. ⭐ LA MAGIA: Teniamo SOLO lettere (A-Z, a-z), numeri (0-9) e i simboli - / : . _ 
  // Tutto il resto (spazi, tab, a capo, apostrofi) viene cancellato!
  formattato = formattato.replace(/[^a-zA-Z0-9\-\/\:\.\_\,]/g, '');
  
  return formattato;
}

function espandiNumeroComplesso(testo) {
  // Troviamo il prefisso (es. -IP1T2: o -MECX43:)
  const match = testo.match(/^([^:]+:)(.*)$/);
  
  if (match) {
    const prefisso = match[1]; // "-IP1T2:" oppure "-MECX43:"
    let resto = match[2];      // "U2,V2,W2" oppure "9:B" oppure "1/2/3/PE:B"
    
    // Cerchiamo se c'è un suffisso finale (es. :B)
    let suffisso = "";
    if (resto.includes(':')) {
      const partiResto = resto.split(':');
      // ⭐ Prendiamo l'ultima parte e la mettiamo in MINUSCOLO
      suffisso = ":" + partiResto.pop().toLowerCase(); 
      resto = partiResto.join(':');      
    }

    // Ora dividiamo il "resto" in base ai separatori
    let pezzi = [];
    
    if (resto.includes('/')) {
      pezzi = resto.split('/');
    } else if (resto.includes(',')) {
      pezzi = resto.split(',');
    } else if (resto.includes('-')) {
      pezzi = resto.split('-');
    } else {
      // Se è tutto attaccato (es. U2V2W2 o 123456), usiamo la divisione intelligente
      const blocchi = resto.match(/[A-Za-z]*\d+|[A-Za-z]+/g);
      if (blocchi && blocchi.length > 1) {
        pezzi = blocchi;
      }
    }

    // Se siamo riusciti a dividere in più pezzi, ricostruiamo le righe
    if (pezzi.length > 0) {
      return pezzi.map(p => `${prefisso}${p.trim()}${suffisso}`);
    }
  }
  
  // Se non c'è niente da dividere, restituisce il numero originale
  return [testo];
}

function aggiornaFotoHeader() {
  if (!utenteCorrente) return;
  const container = document.getElementById('header-user-foto');
  if (!container) return;

  // Cerchiamo l'utente aggiornato nell'array per vedere se ha una foto
  const utente = dati.utenti.find(u => u.username === utenteCorrente.username);
  
  const foto = (utente && utente.foto) || '';
  if (container.dataset.fotoCorrente === foto && container.innerHTML) return;
  container.dataset.fotoCorrente = foto;
  if (foto) {
    container.innerHTML = `<img src="${foto}" alt="foto" width="28" height="28" style="width: 100%; height: 100%; object-fit: cover; display:block;">`;
  } else {
    // Se non ha la foto, mostriamo l'omino di default
    container.innerHTML = '<i class="fas fa-user" style="color: #6c7a78; font-size: 0.9em;"></i>';
  }
}
// ============================================
// BIOMETRIA (WebAuthn)
// ============================================
const RP_NAME = 'MEC-ROY';
const RP_ID = window.location.hostname;
const BIO_STORAGE_KEY = 'bio_credentials_';

function bioSupportato() {
  return window.PublicKeyCredential && 
         PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable &&
         PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
}

// Mostra/nasconde il pulsante "Attiva impronta" nel login
async function aggiornaUILoginBiometrico() {
  // Da qui in poi decide questa funzione: via le classi "prima del
  // disegno" che mostravano già il pulsante giusto senza salto.
  document.documentElement.classList.remove('mostra-impronta', 'mostra-attiva-impronta');
  const labelAttiva = document.getElementById('label-attiva-impronta');
  const btnImpronta = document.getElementById('btn-login-impronta');
  const btnDisattiva = document.getElementById('btn-disattiva-impronta');
  
  if (!labelAttiva || !btnImpronta) return;

  const supportato = await bioSupportato();
  if (!supportato) {
    labelAttiva.style.display = 'none';
    btnImpronta.style.display = 'none';
    return;
  }

  // Controlla se c'è un'identità salvata per questo dispositivo
  const usernameSalvato = localStorage.getItem('bio_last_user');
  if (usernameSalvato) {
    const credentialId = localStorage.getItem(BIO_STORAGE_KEY + usernameSalvato);
    if (credentialId) {
      // Se l'utente è loggato e ha attivato l'impronta, mostra il pulsante per disattivarla
      if (utenteCorrente && utenteCorrente.username === usernameSalvato) {
        if (btnDisattiva) btnDisattiva.style.display = 'flex';
      }
      // L'impronta sblocca solo una sessione Firebase Auth già presente
      // sul dispositivo ("Ricordami" attivo): senza sessione serve
      // prima la password, quindi il pulsante resta nascosto.
      btnImpronta.style.display = (auth && auth.currentUser) ? 'flex' : 'none';
      labelAttiva.style.display = 'none';
      return;
    }
  }

  // Se non c'è nulla di salvato, mostra la checkbox per attivare
  labelAttiva.style.display = 'flex';
  btnImpronta.style.display = 'none';
  if (btnDisattiva) btnDisattiva.style.display = 'none';
}

// Attiva l'impronta per l'utente corrente
async function attivaBiometrico(username) {
  try {
    if (!(await bioSupportato())) {
      return { ok: false, errore: 'Biometria non supportata su questo dispositivo.' };
    }

    // 1. Genera una sfida (challenge) casuale
    const challenge = new Uint8Array(32);
    window.crypto.getRandomValues(challenge);

    // 2. Crea l'identità
    const user = {
      id: new TextEncoder().encode(username),
      name: username,
      displayName: username
    };

    const publicKey = {
      challenge: challenge,
      rp: { name: RP_NAME, id: RP_ID },
      user: user,
      pubKeyCredParams: [
        { alg: -7, type: "public-key" }, // ES256
        { alg: -257, type: "public-key" } // RS256
      ],
      authenticatorSelection: {
        authenticatorAttachment: "platform",
        userVerification: "required",
        residentKey: "preferred"
      },
      timeout: 60000,
      attestation: "none"
    };

    const credential = await navigator.credentials.create({ publicKey });
    
    // Salviamo l'ID della credenziale nel localStorage
    const credentialId = btoa(String.fromCharCode(...new Uint8Array(credential.rawId)));
    localStorage.setItem(BIO_STORAGE_KEY + username, credentialId);
    localStorage.setItem('bio_last_user', username);
    
    return { ok: true };
  } catch (err) {
    console.error('Errore attivazione biometria:', err);
    if (err.name === 'NotAllowedError') return { ok: false, errore: 'Operazione annullata.' };
    return { ok: false, errore: 'Errore durante la configurazione: ' + err.message };
  }
}

// Disattiva l'impronta
async function disattivaBiometrico() {
  if (!utenteCorrente) return;
  if (!(await confermaInApp('Vuoi disattivare l\'accesso con impronta per questo dispositivo?'))) return;
  
  localStorage.removeItem(BIO_STORAGE_KEY + utenteCorrente.username);
  if (localStorage.getItem('bio_last_user') === utenteCorrente.username) {
    localStorage.removeItem('bio_last_user');
  }
  
  const btnDisattiva = document.getElementById('btn-disattiva-impronta');
  if (btnDisattiva) btnDisattiva.style.display = 'none';
  mostraAvviso('✅ Impronta disattivata.');
  aggiornaUILoginBiometrico();
}

// Login con impronta
async function loginBiometrico() {
  const erroreBio = document.getElementById('errore-bio');
  if (erroreBio) erroreBio.style.display = 'none';
  
  try {
    if (!(await bioSupportato())) {
      if (erroreBio) { erroreBio.textContent = 'Biometria non supportata.'; erroreBio.style.display = 'block'; }
      return;
    }

    const username = localStorage.getItem('bio_last_user');
    if (!username) {
      if (erroreBio) { erroreBio.textContent = 'Nessuna impronta salvata.'; erroreBio.style.display = 'block'; }
      return;
    }

    const credentialIdB64 = localStorage.getItem(BIO_STORAGE_KEY + username);
    if (!credentialIdB64) {
      if (erroreBio) { erroreBio.textContent = 'Credenziale non trovata.'; erroreBio.style.display = 'block'; }
      return;
    }

    // Ricostruiamo l'ID
    const credentialId = Uint8Array.from(atob(credentialIdB64), c => c.charCodeAt(0));

    const challenge = new Uint8Array(32);
    window.crypto.getRandomValues(challenge);

    const publicKey = {
      challenge: challenge,
      rpId: RP_ID,
      allowCredentials: [{
        id: credentialId,
        type: 'public-key',
        transports: ['internal']
      }],
      userVerification: 'required',
      timeout: 60000
    };

    const assertion = await navigator.credentials.get({ publicKey });
    
    if (assertion) {
      // Impronta verificata: sblocca la sessione Firebase Auth presente
      // sul dispositivo. Nessuna password viene letta o salvata.
      const user = auth && auth.currentUser;
      if (!user) {
        if (erroreBio) {
          erroreBio.textContent = t('auth_errore_bio_sessione');
          erroreBio.style.display = 'block';
        }
        return;
      }
      const profilo = await leggiProfiloPerAuth(user, username, { strictHint: true });
      if (!profilo || profilo.username !== username) {
        if (erroreBio) { erroreBio.textContent = t('auth_errore_credenziali'); erroreBio.style.display = 'block'; }
        return;
      }
      _bioVerificato = true;
      const profiloPulito = await sincronizzaProfiloAuth(profilo, user);
      if (erroreBio) erroreBio.style.display = 'none';
      await entraInApp(profiloPulito, { benvenuto: true, animazione: true });
    }
  } catch (err) {
    console.error('Errore login biometrico:', err);
    const btnUsaPassword = document.getElementById('btn-usa-password');
    if (btnUsaPassword) btnUsaPassword.style.display = 'flex';
    
    if (err.name === 'NotAllowedError' && erroreBio) {
      erroreBio.textContent = 'Impronta non riconosciuta o operazione annullata. Riprova o usa la password.';
      erroreBio.style.display = 'block';
    }
  }
}

function mostraFormPassword() {
  const btnUsaPassword = document.getElementById('btn-usa-password');
  if (btnUsaPassword) btnUsaPassword.style.display = 'none';
  document.getElementById('username').focus();
}

// Funzione per APRIRE la barra di ricerca
function nmApriRicerca() {
  const icona = document.getElementById('nm-icona-ricerca');
  const barra = document.getElementById('nm-barra-ricerca-container');
  const input = document.getElementById('nm-input-ricerca');
  
  if (icona) icona.style.display = 'none';
  if (barra) barra.style.display = 'flex';
  if (input) setTimeout(() => input.focus(), 100);
}

// Funzione per CHIUDERE la barra di ricerca e svuotare il campo
function nmChiudiRicerca() {
  const icona = document.getElementById('nm-icona-ricerca');
  const barra = document.getElementById('nm-barra-ricerca-container');
  const input = document.getElementById('nm-input-ricerca');
  
  if (barra) barra.style.display = 'none';
  if (icona) icona.style.display = 'inline-block';
  if (input) {
    input.value = ''; // Svuota il campo
    nmFiltraNumeri(); // Ripristina la lista completa
  }
}

// ============================================
// NOTIFICHE MANUALI (ADMIN)
// ============================================
function toggleNotificaSingola() {
  const scelta = document.getElementById('notifica-destinatario').value;
  const gruppo = document.getElementById('gruppo-notifica-singola');
  
  if (scelta === 'singolo') {
    gruppo.style.display = 'block';
    // Popoliamo la tendina con i dipendenti
    const select = document.getElementById('notifica-dipendente');
    select.innerHTML = '<option value="">-- Seleziona --</option>';
    dati.utenti.filter(u => u.ruolo === 'dipendente').forEach(u => {
      select.innerHTML += `<option value="${u.username}">${u.nome} ${u.cognome}</option>`;
    });
  } else {
    gruppo.style.display = 'none';
  }
}

async function inviaNotificaManuale() {
  if (!utenteCorrente || utenteCorrente.ruolo !== 'admin') {
    mostraAvviso('❌ Solo gli amministratori possono inviare notifiche manuali');
    return;
  }

  const destinatario = document.getElementById('notifica-destinatario').value;
  const dipendenteScelto = document.getElementById('notifica-dipendente').value;
  const messaggio = document.getElementById('notifica-messaggio').value.trim();
  const msgDiv = document.getElementById('msg-notifica-manuale');

  if (!messaggio) {
    msgDiv.innerHTML = '<div class="error">❌ Scrivi un messaggio da inviare</div>';
    return;
  }
  
  if (destinatario === 'singolo' && !dipendenteScelto) {
    msgDiv.innerHTML = '<div class="error">❌ Seleziona un dipendente dalla tendina</div>';
    return;
  }

  msgDiv.innerHTML = '<div class="info-msg">⏳ Invio notifiche in corso...</div>';

  try {
    // Prepariamo il documento da inserire nella collezione trigger
    // La Cloud Function leggerà questo e invierà le notifiche
    const triggerData = {
      tipo: 'manuale',
      destinatario: destinatario, // 'tutti' o 'singolo'
      utente_id: destinatario === 'singolo' ? dipendenteScelto : null,
      messaggio: messaggio,
      creato_il: new Date().toISOString(),
      creato_da: utenteCorrente.username
    };

    await _dbFirestore().collection('notifiche_manuali_trigger').add(triggerData);
    const destinatari = destinatario === 'singolo'
      ? [dipendenteScelto]
      : dati.utenti.filter(u => u.ruolo === 'dipendente').map(u => u.username);
    for (const username of destinatari) {
      await aggiungiNotifica(username, 'manuale', '🔔 ' + messaggio, '#');
    }
    msgDiv.innerHTML = '<div class="success">✅ Notifica inviata e salvata nella inbox dei destinatari.</div>';

  } catch (err) {
    console.error('❌ Errore invio notifica manuale:', err);
    msgDiv.innerHTML = '<div class="error">❌ Errore: ' + nmEscapaHtml(err.message) + '</div>';
  }
}

async function apriModello3D(src,nome){
  // 2026-fix83: Indietro dal modello torna alla home della
  // commessa (3D/Schema/Modifica), non all'elenco cartelle.
  const commessaVista=_commessa3dCorrente;
  _p3dSpingi(function(){
    _p3dSpegniViewer();
    if(commessaVista) apriCommessa3D(commessaVista.id, true);
  });
  occhioEvento('click_3d', { modello: nome });
  if(window._renderer3d){try{window._renderer3d.dispose();window._renderer3d.forceContextLoss();}catch(e){} window._renderer3d=null;}
  var box=document.getElementById('pagina3d-body')||document.getElementById('modello3d-box');
  window._viewer3dEspanso=false; window._viewer3dRuotato=false;
  box.innerHTML='<h3>'+nome+'</h3><button class="btn-primary" onclick="giraEIngrandisci3D()" style="margin:8px 0">⛶ Gira e ingrandisci</button> <button class="btn-primary" onclick="centra3D()" style="margin:8px 0">🎯 Centra</button><p>Caricamento modello...</p>'
    +'<div id="viewer3d-rot"><div id="viewer3d-stage" style="width:100%;height:100%">'
    +'<div id="viewer3d" style="width:100%;height:100%;background:#dfe9e6;border-radius:14px;overflow:hidden"></div>'
    +'<button id="viewer3d-esci" class="btn-primary" onclick="esciViewer3D()">✕ Esci</button>'
    +'</div></div>';
  try{
    var THREE=await import('https://unpkg.com/three@0.160.0/build/three.module.js');
    var GLTF=await import('https://unpkg.com/three@0.160.0/examples/jsm/loaders/GLTFLoader.js');
    var MESHO=await import('https://unpkg.com/three@0.160.0/examples/jsm/libs/meshopt_decoder.module.js');
    var ORB=await import('https://unpkg.com/three@0.160.0/examples/jsm/controls/OrbitControls.js');
    var el=document.getElementById('viewer3d');el.oncontextmenu=function(e){e.preventDefault();return false;};el.style.userSelect='none';el.style.webkitUserSelect='none';
    var renderer=new THREE.WebGLRenderer({antialias:true});window._renderer3d=renderer;renderer.setPixelRatio(Math.min(window.devicePixelRatio,2));
    renderer.setSize(el.clientWidth,el.clientHeight);el.appendChild(renderer.domElement);
    var scene=new THREE.Scene();scene.background=new THREE.Color(0xdfe9e6);
    var camera=new THREE.PerspectiveCamera(45,el.clientWidth/el.clientHeight,0.1,1000);window._camera3d=camera;
    scene.add(new THREE.HemisphereLight(0xffffff,0x445544,2.2));
    var dir=new THREE.DirectionalLight(0xffffff,2);dir.position.set(10,20,10);scene.add(dir);
    var loader=new GLTF.GLTFLoader();loader.setMeshoptDecoder(MESHO.MeshoptDecoder);
    var gltf=await loader.loadAsync(src);
    scene.add(gltf.scene);
    var bb=new THREE.Box3().setFromObject(gltf.scene);
    var c=bb.getCenter(new THREE.Vector3()),size=bb.getSize(new THREE.Vector3());
    var r=Math.max(size.x,size.y,size.z);
    camera.position.set(c.x+r,c.y+r*0.7,c.z+r);camera.lookAt(c);
    var controls=new ORB.OrbitControls(camera,renderer.domElement);controls.target.copy(c);window._controls3d=controls;
    window._camera3dHome={pos:camera.position.clone(),tgt:c.clone()};
    box.querySelector('p').remove();
    window.addEventListener('resize',function(){ _viewer3dResize(); });
    (function anim(){requestAnimationFrame(anim);controls.update();renderer.render(scene,camera);})();
  }catch(e){box.innerHTML='<p>Errore caricamento 3D: '+e.message+'</p>';}
}

// Schermo intero (fix80, invariato): sempre DENTRO l'app, niente
// Fullscreen API: il wrapper #viewer3d-rot diventa fixed inset:0 a
// 100dvh, sopra header e barre dell'app; resta solo il pulsante
// "✕ Esci" dentro il viewer. Secondo tocco (o ✕) torna normale.
// Orizzontale (fix81): rotazione VERA del telefono, scelta da Adem
// (la rotazione CSS di fix80 invertiva i comandi touch): vedi
// ruotaSchermo3D(). Il renderer viene ridimensionato via
// _viewer3dLayout in entrambi i casi.
// 2026-fix82: resize REALE del renderer. Causa del bug segnalato da
// Adem (screenshot 15/12): in fix81 _viewer3dLayout misurava il wrapper
// una sola volta, subito al fullscreenchange, quando la rotazione del
// telefono non era ancora avvenuta: stage e canvas restavano con le
// misure verticali, centrati in orizzontale, con bande bianche ai lati.
// Ora _viewer3dResize legge le misure effettive del contenitore e
// imposta renderer.setSize + camera.aspect in modo diretto, e
// _viewer3dLayout la richiama anche con retry ritardati (la rotazione
// non è istantanea), oltre che su fullscreenchange, orientationchange
// e resize della finestra (rotazione fisica su iPhone, dove
// orientation.lock non esiste).
function _viewer3dResize(){
  var rot=document.getElementById('viewer3d-rot');
  var stage=document.getElementById('viewer3d-stage');
  if(!rot||!stage)return;
  var w=rot.clientWidth, h=rot.clientHeight;
  var fsEl=document.fullscreenElement||document.webkitFullscreenElement;
  if(fsEl===rot){ w=Math.max(w,window.innerWidth); h=Math.max(h,window.innerHeight); }
  if(!w||!h)return;
  stage.style.width=w+'px';
  stage.style.height=h+'px';
  var r=window._renderer3d, c=window._camera3d;
  if(r&&c){ c.aspect=w/h; c.updateProjectionMatrix(); r.setSize(w,h); }
}
function _viewer3dLayout(){
  _viewer3dResize();
  if(window._viewer3dTimers)window._viewer3dTimers.forEach(clearTimeout);
  window._viewer3dTimers=[100,300,700,1200].map(function(ms){ return setTimeout(_viewer3dResize,ms); });
}
// Al cambio di fullscreen vero (entrata/uscita, anche col tasto
// indietro di sistema) il viewer va solo ridimensionato: nessun
// messaggio, nessun alert.
document.addEventListener('fullscreenchange',function(){ _viewer3dLayout(); });
document.addEventListener('webkitfullscreenchange',function(){ _viewer3dLayout(); });
window.addEventListener('orientationchange',function(){ _viewer3dLayout(); });
window.addEventListener('resize',function(){ _viewer3dResize(); });
if(screen.orientation&&screen.orientation.addEventListener){ try{ screen.orientation.addEventListener('change',function(){ _viewer3dLayout(); }); }catch(e){} }

function schermoIntero3D(){
  var rot=document.getElementById('viewer3d-rot');
  if(!rot)return;
  window._viewer3dEspanso=!window._viewer3dEspanso;
  rot.classList.toggle('fs', !!window._viewer3dEspanso);
  _viewer3dLayout();
}

// 2026-fix84 (proposta P4 approvata da Adem): UN solo pulsante
// "Gira e ingrandisci" = fullscreen vero + blocco orizzontale +
// resize corretto (meccanismo fix81/fix82 di ruotaSchermo3D).
// Secondo tocco, tasto Indietro di sistema o "✕ Esci" tornano
// alla vista normale. Meccanismo di entrata/uscita identico a
// fix81+fix83 (gia' in uso): la navigazione Indietro non cambia.
async function giraEIngrandisci3D(){
  try{ if(typeof occhioEvento==='function')occhioEvento('gira_ingrandisci_3d',{}); }catch(e){}
  await ruotaSchermo3D();
}
function centra3D(){
  var cam=window._camera3d, ctl=window._controls3d, home=window._camera3dHome;
  if(!cam||!ctl||!home)return;
  cam.position.copy(home.pos);
  ctl.target.copy(home.tgt);
  ctl.update();
  try{ if(typeof occhioEvento==='function')occhioEvento('centra_3d',{}); }catch(e){}
}
async function esciViewer3D(){
  var inFs=document.fullscreenElement||document.webkitFullscreenElement;
  if(inFs){
    try{ if(screen.orientation&&screen.orientation.unlock)screen.orientation.unlock(); }catch(e){}
    try{ if(document.exitFullscreen)await document.exitFullscreen(); else if(document.webkitExitFullscreen)document.webkitExitFullscreen(); }catch(e){}
    _viewer3dLayout();
    return;
  }
  var rot=document.getElementById('viewer3d-rot');
  if(rot&&rot.classList.contains('fs')) schermoIntero3D();
}

function ruota3D(){if(window._controls3d){window._controls3d.autoRotate=!window._controls3d.autoRotate;window._controls3d.autoRotateSpeed=1.5;}}

// ── OCCHIO MEC-ROY (2026-fix78) ──────────────────────────────────
// Registro eventi dell'app su Firestore (collezione eventi_app):
// login ok/errore con motivo, pagine aperte, clic importanti, errori
// JS, online/offline, ore salvate o in coda. MAI password o token:
// i campi sensibili vengono rimossi prima dell'invio. Scrittura solo
// da utenti autenticati (regole Firestore). Dal fix78 il registro si
// legge dentro l'app dal pannello Assistente, visibile SOLO
// all'admin; le impostazioni dell'occhio (on/off e categorie) sono
// in dati/main e hanno effetto reale sulla scrittura. Gli eventi
// generati offline (ore in coda)
// restano in localStorage e partono al ritorno della rete/login.
const OCCHIO_CHIAVE_LOCALE = 'mecroy_occhio_locale';
// Impostazioni dell'assistente/occhio, gestite SOLO dall'admin dal
// pannello Assistente e salvate in dati/main (assistenteImpostazioni).
// Hanno effetto reale: se l'occhio è spento o una categoria è spenta,
// gli eventi di quella categoria NON vengono scritti su Firestore.
const ASSISTENTE_IMPOSTAZIONI_DEFAULT = { occhioAttivo: true, pagine: true, clic: true, errori: true };
let assistenteImpostazioni = Object.assign({}, ASSISTENTE_IMPOSTAZIONI_DEFAULT);
// Traccia in memoria della sessione corrente (per il pannello
// Assistente dell'admin): aggiornata al momento, senza attese.
let _assistenteSessione = [];
let _assistenteUltimoErrore = null;
let _assistenteTabCorrente = '';
function _occhioCategoria(tipo) {
  if (tipo === 'pagina') return 'pagine';
  if (tipo === 'errore_js' || tipo === 'login_errore') return 'errori';
  return 'clic';
}
function _occhioAbilitato(tipo) {
  const s = assistenteImpostazioni || ASSISTENTE_IMPOSTAZIONI_DEFAULT;
  if (s.occhioAttivo === false) return false;
  return s[_occhioCategoria(tipo)] !== false;
}
function _assistenteTraccia(tipo, det) {
  try {
    if (tipo === 'pagina') _assistenteTabCorrente = (det && det.tab) || '';
    if (tipo === 'errore_js') _assistenteUltimoErrore = { quando: new Date(), msg: (det && det.msg) || 'errore' };
    if (tipo === 'login_errore') _assistenteUltimoErrore = { quando: new Date(), msg: 'Login fallito: ' + ((det && det.motivo) || 'errore') };
    _assistenteSessione.push({ quando: new Date(), tipo: tipo, det: det || {} });
    if (_assistenteSessione.length > 30) _assistenteSessione = _assistenteSessione.slice(-30);
    if (typeof _assistenteAggiornaSessioneUI === 'function') _assistenteAggiornaSessioneUI();
  } catch (e) {}
}
function _occhioPulisci(d) {
  const out = {};
  Object.keys(d || {}).forEach(k => {
    if (/pass|token|secret|cred/i.test(k)) return;
    let v = d[k];
    if (v === undefined || v === null) v = '';
    out[k] = String(v).slice(0, 200);
  });
  return out;
}
function _occhioInvia(tipo, dettaglio, utenteNome) {
  try {
    if (!_occhioAbilitato(tipo)) return;
    if (typeof db === 'undefined' || typeof auth === 'undefined' || !auth || !auth.currentUser) return;
    const det = _occhioPulisci(dettaglio);
    const ev = {
      tipo: String(tipo || 'evento').slice(0, 60),
      utente: String(utenteNome || (utenteCorrente && utenteCorrente.username) || 'anonimo').slice(0, 80),
      ruolo: (utenteCorrente && utenteCorrente.ruolo) || '',
      quando: new Date().toISOString(),
      data: new Date().toISOString().slice(0, 10),
      online: navigator.onLine !== false,
      app: (typeof APP_VERSION !== 'undefined') ? APP_VERSION : '',
      ua: (navigator.userAgent || '').slice(0, 150),
      dettaglio: det
    };
    if (Object.keys(det).length > 8) ev.dettaglio = {};
    db.collection('eventi_app').add(ev).catch(() => {});
  } catch (e) { /* l'occhio non deve mai rompere l'app */ }
}
function occhioEvento(tipo, dettaglio) {
  const det = Object.assign({}, dettaglio || {});
  const utenteNome = det._utente || undefined;
  delete det._utente;
  _assistenteTraccia(tipo, det);
  _occhioInvia(tipo, det, utenteNome);
}
function occhioEventoLocale(tipo, dettaglio) {
  try {
    const q = JSON.parse(localStorage.getItem(OCCHIO_CHIAVE_LOCALE) || '[]');
    q.push({ tipo: tipo, dettaglio: _occhioPulisci(dettaglio), utente: (utenteCorrente && utenteCorrente.username) || '', quando: new Date().toISOString() });
    localStorage.setItem(OCCHIO_CHIAVE_LOCALE, JSON.stringify(q.slice(-50)));
  } catch (e) {}
  occhioEvento(tipo, dettaglio);
}
function occhioSvuotaLocale() {
  try {
    const q = JSON.parse(localStorage.getItem(OCCHIO_CHIAVE_LOCALE) || '[]');
    if (!q.length || !auth || !auth.currentUser) return;
    localStorage.removeItem(OCCHIO_CHIAVE_LOCALE);
    q.forEach(ev => _occhioInvia(ev.tipo, ev.dettaglio, ev.utente || undefined));
  } catch (e) {}
}
window.addEventListener('error', function (e) {
  occhioEvento('errore_js', { msg: (e && e.message) || 'errore', file: (e && e.filename) || '', riga: (e && e.lineno) || '' });
});
window.addEventListener('online', function () { occhioEvento('online', {}); occhioSvuotaLocale(); });
window.addEventListener('offline', function () { occhioEventoLocale('offline', {}); });

// ── ASSISTENTE IN-APP (2026-fix78) ──────────────────────────────
// Voluto da Adem: l'assistente sta DENTRO l'app, vede sul momento
// pagine/tocchi/errori e viene gestito da lui. Visibile SOLO
// all'admin: i dipendenti non vedono né pulsante né pannello.
// Le risposte sono locali e istantanee (nessuna AI esterna, nessun
// costo): coprono errori, online e registrazioni di oggi; per il
// resto Selim risponde su WhatsApp leggendo lo stesso registro.
let _assistenteEventi = [];
let _assistenteUnsubEventi = null;
const ASSISTENTE_TAB_NOMI = { registra: 'Registra Ore', richiedi: 'Richiedi', calendario: 'Calendario', modelli3d: '3D', 'numeri-mancanti': 'Numeri Mancanti', dipendenti: 'Dipendenti', commesse: 'Commesse', modifica: 'Modifica Ore', richieste: 'Richieste', assistente: 'Assistente' };
function _assistenteEsc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function _assistenteOra(quando) {
  const d = (quando instanceof Date) ? quando : new Date(quando || '');
  if (isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
function _assistenteDescrivi(tipo, det) {
  det = det || {};
  switch (tipo) {
    case 'login_ok': return 'Accesso riuscito';
    case 'login_errore': return '⚠️ Accesso fallito' + (det.motivo ? ' (' + det.motivo + ')' : '');
    case 'pagina': return 'Ha aperto ' + (ASSISTENTE_TAB_NOMI[det.tab] || det.tab || 'una pagina');
    case 'ore_salvate': return 'Ha salvato le ore' + (det.data ? ' del ' + det.data : '') + (det.inizio ? ' (' + det.inizio + '–' + det.fine + ')' : '');
    case 'ore_in_coda': return 'Ha messo ore in coda (offline)';
    case 'errore_js': return '⚠️ Errore: ' + (det.msg || 'errore');
    case 'online': return 'È tornato online';
    case 'offline': return 'È andato offline';
    case 'click_3d': return 'Ha aperto il 3D' + (det.modello ? ' ' + det.modello : '');
    case 'apri_commessa3d': return 'Ha aperto la commessa ' + (det.commessa || '');
    case 'apri_schema': return 'Ha aperto lo Schema' + (det.commessa ? ' di ' + det.commessa : '');
    case 'apri_zona_schema': return 'Ha aperto la zona schema ' + (det.zona || '');
    case 'modifica_riga_aggiunta': return 'Ha aggiunto una riga Modifiche' + (det.commessa ? ' su ' + det.commessa : '') + (det.ore ? ' (' + det.ore + ' ore)' : '');
    case 'modifica_riga_modificata': return 'Ha modificato una riga Modifiche' + (det.commessa ? ' su ' + det.commessa : '');
    case 'modifica_riga_cancellata': return 'Ha cancellato una riga Modifiche' + (det.commessa ? ' su ' + det.commessa : '');
    case 'cartella_commessa_cancellata': return 'Ha cancellato la cartella ' + (det.commessa || '');
    case 'cartella_commessa_ripristinata': return 'Ha ripristinato la cartella ' + (det.commessa || '');
    case 'carica_3d_tentativo': return 'Ha provato a caricare un 3D' + (det.file ? ' (' + det.file + ')' : '');
    case 'carica_schema_tentativo': return 'Ha provato a caricare uno schema' + (det.file ? ' (' + det.file + ')' : '');
    case 'ripristina_3d': return 'Ha ripristinato un modello 3D';
    case 'nm_apri_commessa': return 'Numeri Mancanti: aperta la commessa ' + (det.commessa || '');
    case 'nm_apri_cartella': return 'Numeri Mancanti: aperta la cartella ' + String(det.cartella || '').toUpperCase() + (det.commessa ? ' (' + det.commessa + ')' : '');
    case 'nm_ho_stampato': return 'Numeri Mancanti: segnato STAMPATO' + (det.cartella ? ' cartella ' + String(det.cartella).toUpperCase() : '') + (det.commessa ? ' (' + det.commessa + ')' : '');
    case 'nm_ho_stampato_tutto': return 'Numeri Mancanti: segnato STAMPATO tutto' + (det.commessa ? ' (' + det.commessa + ')' : '');
    case 'nm_condividi': return 'Numeri Mancanti: condiviso ' + (det.cosa || 'cartella') + (det.commessa ? ' (' + det.commessa + ')' : '');
    case 'nm_scarica_txt': return 'Numeri Mancanti: scaricato il TXT' + (det.commessa ? ' (' + det.commessa + ')' : '');
    case 'nm_scarica_txt_nuovi': return 'Numeri Mancanti: scaricato il TXT solo nuovi' + (det.commessa ? ' (' + det.commessa + ')' : '');
    case 'richiesta_creata': return 'Ha creato una richiesta' + (det.tipo_richiesta ? ' (' + String(det.tipo_richiesta).replace(/_/g, ' ') + ')' : '') + (det.data ? ' per il ' + det.data : '');
    default: return String(tipo || 'evento').replace(/_/g, ' ');
  }
}
function _assistenteOnline() {
  const ultimi = {};
  _assistenteEventi.forEach(ev => {
    if (!ev.utente || ultimi[ev.utente]) return;
    ultimi[ev.utente] = ev;
  });
  const ora = Date.now();
  return Object.keys(ultimi).filter(u => {
    const ev = ultimi[u];
    const t = new Date(ev.quando || '').getTime();
    return !isNaN(t) && (ora - t) < 15 * 60 * 1000 && ev.tipo !== 'offline';
  }).sort();
}
function _assistenteRegistratiOggi() {
  const oggi = new Date().toISOString().slice(0, 10);
  const nomi = {};
  ((typeof dati !== 'undefined' && dati.registrazioni) || []).forEach(r => {
    const d = (typeof dataISO === 'function') ? dataISO(r.data) : String(r.data || '').slice(0, 10);
    if (d !== oggi) return;
    const u = r.utente_id || r.username || r.utente || '';
    if (u) nomi[u] = true;
  });
  return Object.keys(nomi).sort();
}
function _assistenteRenderSessione() {
  const box = document.getElementById('assistente-sessione');
  if (!box || !utenteCorrente) return;
  const err = _assistenteUltimoErrore;
  const passi = _assistenteSessione.slice(-8).reverse().map(p =>
    '<div class="assistente-riga"><span class="assistente-ora">' + _assistenteOra(p.quando) + '</span> ' + _assistenteEsc(_assistenteDescrivi(p.tipo, p.det)) + '</div>').join('');
  box.innerHTML =
    '<h3>📍 La tua sessione (adesso)</h3>' +
    '<div class="assistente-riga"><strong>Utente:</strong> ' + _assistenteEsc(utenteCorrente.username) + ' (admin)</div>' +
    '<div class="assistente-riga"><strong>Pagina:</strong> ' + _assistenteEsc(ASSISTENTE_TAB_NOMI[_assistenteTabCorrente] || _assistenteTabCorrente || '—') + '</div>' +
    '<div class="assistente-riga"><strong>Connessione:</strong> ' + (navigator.onLine !== false ? '🟢 Online' : '🔴 Offline') + '</div>' +
    '<div class="assistente-riga"><strong>Ultimo errore:</strong> ' + (err ? '⚠️ ' + _assistenteEsc(err.msg) + ' (' + _assistenteOra(err.quando) + ')' : 'nessuno in questa sessione ✅') + '</div>' +
    (passi ? '<div class="assistente-sottotitolo">Ultimi passaggi di questa sessione</div>' + passi : '');
}
function _assistenteAggiornaSessioneUI() {
  const panel = document.getElementById('panel-assistente');
  if (panel && panel.classList.contains('active')) _assistenteRenderSessione();
}
function _assistenteRenderAttivita() {
  const box = document.getElementById('assistente-attivita');
  if (box) {
    if (!_assistenteEventi.length) {
      box.innerHTML = '<p class="text-muted">Nessun evento registrato finora.</p>';
    } else {
      box.innerHTML = _assistenteEventi.map(ev => {
        const isErr = ev.tipo === 'errore_js' || ev.tipo === 'login_errore';
        return '<div class="assistente-riga' + (isErr ? ' assistente-errore' : '') + '"><span class="assistente-ora">' + _assistenteOra(ev.quando) + '</span> <strong>' + _assistenteEsc(ev.utente || '') + '</strong> — ' + _assistenteEsc(_assistenteDescrivi(ev.tipo, ev.dettaglio)) + '</div>';
      }).join('');
    }
  }
  const onBox = document.getElementById('assistente-online');
  if (onBox) {
    const online = _assistenteOnline();
    const registrati = _assistenteRegistratiOggi();
    onBox.innerHTML =
      '<h3>👥 Chi è attivo</h3>' +
      '<div class="assistente-riga"><strong>Online (ultimi 15 min):</strong> ' + (online.length ? online.map(_assistenteEsc).join(', ') : 'nessuno') + '</div>' +
      '<div class="assistente-riga"><strong>Hanno registrato ore oggi:</strong> ' + (registrati.length ? registrati.map(_assistenteEsc).join(', ') : 'nessuno') + '</div>';
  }
}
function apriAssistente() {
  if (!utenteCorrente || utenteCorrente.ruolo !== 'admin') return;
  const cont = document.getElementById('assistente-contenuto');
  if (!cont) return;
  const s = assistenteImpostazioni || ASSISTENTE_IMPOSTAZIONI_DEFAULT;
  cont.innerHTML =
    '<div class="assistente-box" id="assistente-sessione"></div>' +
    '<div class="assistente-box" id="assistente-online"></div>' +
    '<div class="assistente-box"><h3>⚙️ Gestione assistente (solo tu)</h3>' +
    '<label class="assistente-switch"><span>👁 Occhio attivo — registra gli eventi dell\'app</span><input type="checkbox" id="ass-occhio" ' + (s.occhioAttivo !== false ? 'checked' : '') + ' onchange="assistenteSalvaImpostazioni()"></label>' +
    '<label class="assistente-switch"><span>📄 Registra le pagine aperte</span><input type="checkbox" id="ass-pagine" ' + (s.pagine !== false ? 'checked' : '') + ' onchange="assistenteSalvaImpostazioni()"></label>' +
    '<label class="assistente-switch"><span>👆 Registra clic e azioni</span><input type="checkbox" id="ass-clic" ' + (s.clic !== false ? 'checked' : '') + ' onchange="assistenteSalvaImpostazioni()"></label>' +
    '<label class="assistente-switch"><span>⚠️ Registra gli errori</span><input type="checkbox" id="ass-errori" ' + (s.errori !== false ? 'checked' : '') + ' onchange="assistenteSalvaImpostazioni()"></label>' +
    '</div>' +
    '<div class="assistente-box" id="assistente-box-chiedi"><h3>💬 Chiedi all\'assistente</h3>' +
    '<div class="assistente-riga">Motore: <strong>' + ASSISTENTE_MOTORE + '</strong>' + (ASSISTENTE_MOTORE === 'SELIM' ? ' — Selim legge le domande al controllo automatico (ogni 15 minuti, 07:00–22:00): le risposte NON sono istantanee, compaiono qui sotto appena pronte.' : ' — Selim risponde dal telefono di casa; se è spento, ripiego sulle risposte base.') + '</div>' +
    '<div class="assistente-domanda-riga"><select id="assistente-tipo" title="Tipo di domanda"><option value="auto">Auto</option><option value="dati_app">📊 Dati app</option><option value="ricerca">🔎 Ricerca</option><option value="tecnica">🔧 Tecnica</option><option value="traduzione">🌐 Traduzione</option></select><input type="text" id="assistente-domanda" placeholder="Es. ci sono errori? chi è online? chi ha registrato oggi?"><button class="btn-primary btn-piccolo" onclick="assistenteChiedi()">Chiedi</button></div>' +
    '<div id="assistente-risposta" class="assistente-risposta"></div>' +
    '<div id="assistente-conversazione"></div></div>' +
    '<div class="assistente-box" id="assistente-box-dipendenti" style="display:none"><h3>📋 Domande e ricerche dipendenti</h3>' +
    '<div class="assistente-riga">Solo tu (admin) vedi questa sezione: cosa hanno chiesto i dipendenti dalla tenda ✦, con le risposte date.</div>' +
    '<div class="assistente-domanda-riga"><select id="assistente-log-filtro" onchange="_assistenteRenderLogDipendenti()"><option value="">Tutti i dipendenti</option></select></div>' +
    '<div id="assistente-log-dipendenti"></div></div>' +
    '<div class="assistente-box"><h3>🕘 Attività recente di tutti</h3><div id="assistente-attivita"><p class="text-muted">⏳ Caricamento eventi...</p></div></div>' +
    '<div class="assistente-vista-switch" id="assistente-vista-switch"><button type="button" id="assistente-vista-mie" class="attivo" onclick="assistenteVistaAdmin(\'mie\')">💬 Le mie</button><button type="button" id="assistente-vista-ragazzi" onclick="assistenteVistaAdmin(\'ragazzi\')">👥 Dei ragazzi</button></div>';
  if (ASSISTENTE_CHIUSO) {
    // Chat chiusa (fix98) per i dipendenti. fix99: questo
    // pannello e solo admin, e qui l'admin trova la chat diretta
    // con Selim vero (form password la prima volta, poi la
    // conversazione nel div assistente-conversazione).
    // L'interruttore viste resta nascosto come in fix98; la
    // sezione domande dipendenti resta intatta sotto.
    const chiediBox = document.getElementById('assistente-box-chiedi');
    if (chiediBox) chiediBox.innerHTML = '<h3>\u{1F4AC} Chiedi all\'assistente</h3>' +
      '<div class="assistente-riga">Motore: <strong>SELIM</strong> — collegato in diretta: risponde Selim vero dal suo telefono, subito. Questa chat è solo tua (admin) e <strong>non</strong> viene salvata nel registro domande.</div>' +
      '<div class="assistente-domanda-riga"><input type="text" id="assistente-domanda" placeholder="Scrivi a Selim…"><button class="btn-primary btn-piccolo" onclick="assistenteChiedi()">Chiedi</button></div>' +
      '<div id="assistente-risposta" class="assistente-risposta"></div>' +
      '<div id="assistente-conversazione"></div>';
    const swViste = document.getElementById('assistente-vista-switch');
    if (swViste) swViste.style.display = 'none';
  }
  _assistenteRenderSessione();
  _assistenteRenderAttivita();
  _assistenteRenderConversazione();
  _assistenteRenderLogDipendenti();
  assistenteVistaAdmin(_assistenteVistaAdmin);
  if (!_assistenteUnsubDomande && typeof db !== 'undefined' && db) {
    try {
      _assistenteUnsubDomande = db.collection('domande_assistente').orderBy('quando', 'desc').limit(50)
        .onSnapshot(snap => {
          _assistenteDomande = [];
          snap.forEach(d => { const o = d.data(); o.id = d.id; _assistenteDomande.push(o); });
          _assistenteRenderConversazione();
          _assistenteRenderLogDipendenti();
        }, () => {});
    } catch (e) { /* senza realtime la conversazione mostra le domande locali */ }
  }
  if (!_assistenteUnsubEventi && typeof db !== 'undefined' && db) {
    try {
      _assistenteUnsubEventi = db.collection('eventi_app').orderBy('quando', 'desc').limit(30)
        .onSnapshot(snap => {
          _assistenteEventi = [];
          snap.forEach(d => _assistenteEventi.push(d.data()));
          _assistenteRenderAttivita();
        }, () => {});
    } catch (e) { /* il pannello resta utile anche senza realtime */ }
  }
}
async function assistenteSalvaImpostazioni() {
  if (!utenteCorrente || utenteCorrente.ruolo !== 'admin') return;
  const nuove = {
    occhioAttivo: !!document.getElementById('ass-occhio').checked,
    pagine: !!document.getElementById('ass-pagine').checked,
    clic: !!document.getElementById('ass-clic').checked,
    errori: !!document.getElementById('ass-errori').checked
  };
  assistenteImpostazioni = nuove;
  try {
    await _dbFirestore().collection('dati').doc('main').set({ assistenteImpostazioni: nuove }, { merge: true });
    mostraAvviso('✅ Impostazioni assistente salvate');
  } catch (e) {
    mostraAvviso('❌ Errore salvataggio impostazioni: ' + e.message);
  }
}
// ── MOTORI DELL'ASSISTENTE ──
// Decisione di Adem (17/12/2026): l'AI in MEC-ROY deve costare
// ZERO euro, niente API a pagamento. E prima si collega SELIM
// (l'assistente attuale), poi — quando Selim sarà pronto — si fa
// il cambio motore con Selim. Interfaccia identica, cambia solo
// chi risponde.
// ★ UNICO punto di configurazione del motore:
//   ASSISTENTE_MOTORE = 'SELIM'  → le domande vanno nella collezione
//     Firestore `domande_assistente` con stato «in_attesa»; il
//     controllo automatico (ogni 15 minuti) le legge, Selim risponde
//     e scrive la risposta nello stesso documento. NON istantaneo:
//     la risposta arriva entro il giro di controllo successivo.
//   ASSISTENTE_MOTORE = 'SELIM' → chiamata diretta al ponte di
//     Selim (sotto, SELIM_URL), con ripiego sulle risposte base.
// Il cambio futuro Selim→Selim è questa riga (+ SELIM_URL).
const ASSISTENTE_MOTORE = 'SELIM';

// ── ASSISTENTE CHIUSO (fix98, ordine di Adem 18/12/2026) ─────
// Finche Selim non e collegato davvero, la chat e chiusa: tenda e
// pannello admin mostrano solo l'avviso di manutenzione e NESSUNA
// domanda puo partire (blocco anche negli handler di invio).
// Per riaprire quando Selim sara collegato: ASSISTENTE_CHIUSO = false.
// fix99 (19/12/2026): Selim e collegato davvero, ma SOLO per
// l'admin, in diretta (blocco SELIM DIRETTO piu sotto). Questa
// costante resta true e continua a valere per tutti i NON admin:
// per i dipendenti la chat resta chiusa in manutenzione (fix98).
const ASSISTENTE_CHIUSO = true;
function _assistenteAvvisoManutenzioneHTML() {
  return '<div class="assistente-manutenzione"><div class="assistente-manutenzione-titolo">\u{1F527} Assistente in manutenzione</div><div class="assistente-manutenzione-testo">Stiamo collegando la nuova intelligenza artificiale. L\'assistente torna presto, pi\u{F9} veloce.</div></div>';
}
// Indirizzo HTTPS del ponte di Selim dato da Tailscale Funnel sul
// nodo 1, es. 'https://note10-di-adem.<tailnet>.ts.net'
// Vuoto = Selim non ancora collegato: col motore SELIM la casella
// «Chiedi» risponde con le regole base di sempre, senza errori.
// fix99: link pubblico stabile del ponte di Selim (nodo 1),
// verificato da fuori piu volte (401 senza password, 200 con).
const SELIM_URL = 'https://75flhsx2r2bqqsxbs3lmmmzflu.srv.us';
const SELIM_TIMEOUT_MS = 8000;
// ── SELIM DIRETTO SOLO ADMIN (fix99, ordine di Adem 19/12/2026) ──
// Il link e protetto da Basic Auth (utente qui sotto). La PASSWORD
// non sta nel codice (repo pubblico): l'app la chiede all'admin
// una volta e la salva SOLO in localStorage di quel dispositivo
// (chiave SELIM_PW_KEY), header Authorization costruito al volo.
const SELIM_UTENTE = 'adem';
const SELIM_PW_KEY = 'mecroy_selim_pw';
// Selim genera sul telefono e puo metterci minuti: il proxy
// inoltra in streaming, la pagina legge lo stream, e questo
// timeout e solo una rete di sicurezza molto lunga.
const SELIM_CHAT_TIMEOUT_MS = 300000;
// ── fix100: CURA RIPROVA anche in app ─────────────────────
// Ogni invio porta un id_richiesta: il ponte completa la
// risposta sul telefono anche se la connessione dell'app si
// strappa, e la conserva. Se lo streaming cade, l'app NON
// rigenera da capo: chiede GET /risultato?id=<id> finche la
// risposta e pronta (o il ponte dice errore).
const SELIM_SOSPESO_KEY = 'mecroy_selim_in_sospeso';
const SELIM_RECUPERO_POLL_MS = 6000;
const SELIM_RECUPERO_MAX_MS = 10 * 60 * 1000;
const SELIM_STA_LAVORANDO = '⏳ Selim sta ancora lavorando…';
const SELIM_ERRORE_TXT = '\u26A0\uFE0F Selim non risponde in questo momento (telefono spento o non raggiungibile). Controlla e riprova.';
const SELIM_PW_ERRATA_TXT = '\u26A0\uFE0F La password di Selim non è stata accettata. Inseriscila di nuovo qui sopra.';

// Riassunto compatto dei dati già caricati in app, da passare a
// Selim come contesto: così risponde sui dati veri (ore di oggi,
// chi ha registrato, richieste in attesa, ultimi errori dell'occhio).
function _assistenteContestoSelim() {
  const oggi = new Date().toISOString().slice(0, 10);
  const righe = [];
  const perUtente = {};
  let totOggi = 0;
  ((typeof dati !== 'undefined' && dati.registrazioni) || []).forEach(r => {
    const d = (typeof dataISO === 'function') ? dataISO(r.data) : String(r.data || '').slice(0, 10);
    if (d !== oggi) return;
    const u = r.utente_id || r.username || r.utente || '';
    if (!u) return;
    const ore = (typeof oreRegistrazione === 'function') ? oreRegistrazione(r) : Number(r.ore || 0);
    perUtente[u] = (perUtente[u] || 0) + ore;
    totOggi += ore;
  });
  const nomi = Object.keys(perUtente).sort();
  righe.push('Oggi (' + oggi + '): ore di lavoro registrate in totale ' + totOggi + '.');
  righe.push(nomi.length
    ? 'Hanno registrato ore oggi: ' + nomi.map(u => u + ' (' + perUtente[u] + ' ore)').join(', ') + '.'
    : 'Oggi nessuno ha ancora registrato ore.');
  const pend = ((typeof dati !== 'undefined' && dati.richieste) || []).filter(r => r.stato === 'pending');
  righe.push('Richieste in attesa di approvazione: ' + pend.length + (pend.length
    ? ' (' + pend.slice(0, 10).map(r => String(r.tipo || 'richiesta').replace(/_/g, ' ') + ' di ' + (r.utente_id || '')).join('; ') + ')'
    : '') + '.');
  const online = _assistenteOnline();
  righe.push('Online negli ultimi 15 minuti: ' + (online.length ? online.join(', ') : 'nessuno') + '.');
  const errs = _assistenteEventi.filter(e => e.tipo === 'errore_js' || e.tipo === 'login_errore').slice(0, 5);
  righe.push(errs.length
    ? 'Ultimi errori registrati dall\'occhio: ' + errs.map(e => (e.utente || '') + ' — ' + _assistenteDescrivi(e.tipo, e.dettaglio)).join('; ') + '.'
    : 'Nessun errore tra gli ultimi eventi registrati.');
  return righe.join('\n');
}

// Chiamata al ponte di Selim. Se fallisce (telefono spento, rete,
// timeout) lancia un errore: chi chiama ripiega sulle risposte base.
async function _assistenteChiediSelim(domanda, contesto) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), SELIM_TIMEOUT_MS);
  try {
    const res = await fetch(SELIM_URL.replace(/\/+$/, '') + '/v1/chat/completions', {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'selim',
        messages: [
          { role: 'system', content: 'Sei Selim, l\'assistente interno dell\'app MEC-ROY (azienda di cablaggio impianti industriali). Rispondi in italiano semplice e breve, SOLO con i dati qui sotto: se una cosa non c\'è nei dati, dillo e non inventare.\n\nDATI APP:\n' + contesto },
          { role: 'user', content: domanda }
        ],
        max_tokens: 300,
        temperature: 0.2
      })
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const j = await res.json();
    const txt = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
    if (!txt) throw new Error('risposta vuota');
    return String(txt);
  } finally {
    clearTimeout(timer);
  }
}


// ── SELIM DIRETTO SOLO ADMIN (fix99) ─────────────────────────
// Chat in tempo reale col ponte di Selim, SOLO per l'admin.
// Niente Firestore: la conversazione vive solo in memoria della
// pagina (canale privato di Adem) e NON viene scritta in
// domande_assistente. I dipendenti non arrivano mai qui: per
// loro valgono i blocchi ASSISTENTE_CHIUSO nelle superfici.
let _selimChatAdmin = [];
let _selimInAttesa = false;
let _selimUltimaDomanda = '';
let _selimUltimoRender = 0;
let _selimInSospeso = null;
let _selimPollAttivo = false;

function _selimIsAdmin() {
  return !!(utenteCorrente && utenteCorrente.ruolo === 'admin');
}
function _selimPassword() {
  try { return localStorage.getItem(SELIM_PW_KEY) || ''; } catch (e) { return ''; }
}
function _selimSalvaPassword(pw) {
  try { localStorage.setItem(SELIM_PW_KEY, pw); } catch (e) {}
}
function _selimCancellaPassword() {
  try { localStorage.removeItem(SELIM_PW_KEY); } catch (e) {}
}
function _selimAuth() {
  return 'Basic ' + btoa(unescape(encodeURIComponent(SELIM_UTENTE + ':' + _selimPassword())));
}

function _selimUuid() {
  if (window.crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
}

// fix100: richiesta in sospeso (id + domanda), in memoria e in
// sessionStorage: sopravvive a un refresh e al rientro nella
// sezione Assistente si riprende il recupero della risposta.
function _selimSospesoSalva(id, domanda) {
  _selimInSospeso = { id: id, domanda: domanda };
  try { sessionStorage.setItem(SELIM_SOSPESO_KEY, JSON.stringify(_selimInSospeso)); } catch (e) {}
}
function _selimSospesoLeggi() {
  if (_selimInSospeso && _selimInSospeso.id) return _selimInSospeso;
  try {
    const s = sessionStorage.getItem(SELIM_SOSPESO_KEY);
    if (s) { const o = JSON.parse(s); if (o && o.id) { _selimInSospeso = o; return o; } }
  } catch (e) {}
  return null;
}
function _selimSospesoPulisci(id) {
  if (id && _selimInSospeso && _selimInSospeso.id !== id) return;
  _selimInSospeso = null;
  try { sessionStorage.removeItem(SELIM_SOSPESO_KEY); } catch (e) {}
}

// Stato della risposta lato ponte per un id_richiesta:
// { stato: 'in_corso' | 'pronta' | 'errore' | 'sconosciuto',
// testo }. 'sconosciuto' (o un 404, qui mappato 'non_trovato')
// vuol dire che il ponte non ha quella risposta: si rigenera.
async function _selimChiediRisultato(id) {
  const res = await fetch(SELIM_URL.replace(/\/+$/, '') + '/risultato?id=' + encodeURIComponent(id), {
    method: 'GET',
    headers: { 'Authorization': _selimAuth() }
  });
  if (res.status === 401) { const e = new Error('401'); e.selim401 = true; throw e; }
  if (res.status === 404) return { stato: 'non_trovato' };
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return await res.json();
}

// Aspetta che la risposta sia pronta lato ponte, aggiornando la
// bolla in chat. Ritorna 'pronta' | 'errore' | 'timeout' | '401'
// | 'occupato'. Se il ponte non conferma mai 'in_corso' e resta
// irraggiungibile, si arrende presto (telefono spento); se la
// generazione e confermata in corso, aspetta fino al tetto.
async function _selimAttendiRisultato(id, msg) {
  if (_selimPollAttivo) return 'occupato';
  _selimPollAttivo = true;
  try {
    const inizio = Date.now();
    let vistoInCorso = false;
    let fallimenti = 0;
    for (;;) {
      let r = null;
      try { r = await _selimChiediRisultato(id); fallimenti = 0; }
      catch (e) { if (e && e.selim401) return '401'; r = null; fallimenti++; }
      if (r && r.stato === 'pronta') {
        if (r.testo) { msg.testo = String(r.testo); msg.errore = false; return 'pronta'; }
        return 'errore';
      }
      if (r && r.stato === 'in_corso') vistoInCorso = true;
      else if (r) return 'errore'; // 'errore' | 'sconosciuto' | altro: niente da aspettare
      if (!vistoInCorso && fallimenti >= 3) return 'errore';
      if (!msg.testo) msg.testo = SELIM_STA_LAVORANDO;
      _assistenteRenderConversazione();
      if (Date.now() - inizio >= SELIM_RECUPERO_MAX_MS) return 'timeout';
      await new Promise(res => setTimeout(res, SELIM_RECUPERO_POLL_MS));
    }
  } finally {
    _selimPollAttivo = false;
  }
}

function _selimFormPasswordHTML(idInput) {
  return '<div class="selim-pw-box">' +
    '<div class="assistente-riga">\u{1F510} Per parlare con <strong>Selim</strong> inserisci la sua password (utente: <strong>adem</strong>). Resta salvata <strong>solo su questo telefono</strong>, mai nel codice dell\'app.</div>' +
    '<div class="assistente-domanda-riga"><input type="password" id="' + idInput + '" placeholder="Password di Selim" autocomplete="off">' +
    '<button class="btn-primary btn-piccolo" onclick="selimSalvaPasswordDa(\'' + idInput + '\')">Salva</button></div></div>';
}

function selimSalvaPasswordDa(idInput) {
  const inp = document.getElementById(idInput);
  const pw = inp ? String(inp.value || '').trim() : '';
  if (!pw) { mostraAvviso('Scrivi prima la password di Selim'); return; }
  _selimSalvaPassword(pw);
  mostraAvviso('\u2705 Password di Selim salvata su questo telefono');
  _assistenteRenderConversazione();
}

function selimRimuoviPassword() {
  _selimCancellaPassword();
  mostraAvviso('Password di Selim rimossa da questo telefono');
  _assistenteRenderConversazione();
}

// Conversazione admin-Selim: bolle come le altre chat dell'app.
function _selimConversazioneHTML() {
  if (!_selimChatAdmin.length && !_selimInAttesa) {
    return '<p class="text-muted">Scrivi una domanda qui sopra: risponde Selim, quello vero, dal suo telefono di casa.</p>';
  }
  let h = _selimChatAdmin.map(m => {
    if (m.chi === 'io') return '<div class="chat-riga io"><div class="bolla bolla-io">' + _assistenteEsc(m.testo) + '</div></div>';
    let b = '<div class="chat-riga selim"><div class="bolla bolla-selim">' + _assistenteEsc(m.testo).replace(/\n/g, '<br>');
    if (m.errore) b += '<br><button class="btn-primary btn-piccolo" onclick="selimRiprova()">Riprova</button>';
    return b + '</div></div>';
  }).join('');
  if (_selimInAttesa) {
    const ultimo = _selimChatAdmin[_selimChatAdmin.length - 1];
    if (!ultimo || ultimo.chi !== 'selim' || !ultimo.testo) {
      h += '<div class="chat-riga selim"><div class="bolla bolla-selim assistente-scrivendo">Selim sta scrivendo<i>.</i><i>.</i><i>.</i></div></div>';
    }
  }
  return h;
}

// Blocco completo per pannello e tenda: form password se manca,
// altrimenti stato del collegamento + conversazione.
function _selimBloccoHTML(idInput) {
  if (!_selimPassword()) {
    return _selimFormPasswordHTML(idInput) + (_selimChatAdmin.length ? _selimConversazioneHTML() : '');
  }
  return '<div class="assistente-riga selim-pw-stato">\u{1F511} Selim collegato in diretta. <a href="#" onclick="selimRimuoviPassword();return false;">Rimuovi la password da questo telefono</a></div>' + _selimConversazioneHTML();
}

// fix100: recupero guidato (da Riprova o dal rientro nella
// sezione): ritrova la bolla della richiesta in sospeso — o la
// ricrea, es. dopo una riapertura dell'app — e la riempie col
// risultato conservato dal ponte.
async function _selimRecuperaInBolla(id, domanda) {
  let msg = null;
  for (let i = _selimChatAdmin.length - 1; i >= 0; i--) {
    if (_selimChatAdmin[i].idRichiesta === id) { msg = _selimChatAdmin[i]; break; }
  }
  if (!msg) {
    _selimChatAdmin.push({ chi: 'io', testo: domanda });
    msg = { chi: 'selim', testo: '', errore: false, idRichiesta: id };
    _selimChatAdmin.push(msg);
  }
  msg.errore = false;
  if (msg.testo === SELIM_ERRORE_TXT || msg.testo === SELIM_STA_LAVORANDO) msg.testo = '';
  _selimUltimaDomanda = domanda;
  _selimInAttesa = true;
  _assistenteRenderConversazione();
  const esito = await _selimAttendiRisultato(id, msg);
  if (esito === 'pronta') {
    _selimSospesoPulisci(id);
  } else if (esito === '401') {
    _selimCancellaPassword();
    _selimSospesoPulisci(id);
    msg.testo = SELIM_PW_ERRATA_TXT;
  } else {
    if (esito === 'errore') _selimSospesoPulisci(id);
    if (!msg.testo || msg.testo === SELIM_STA_LAVORANDO) msg.testo = SELIM_ERRORE_TXT;
    msg.errore = true;
  }
  _selimInAttesa = false;
  _assistenteRenderConversazione();
}

// Al rientro nella sezione Assistente (o alla riapertura
// dell'app) con una richiesta in sospeso, il recupero riprende
// da solo: chiamato dai render della conversazione admin.
function _selimRiprendiSospeso() {
  if (!_selimIsAdmin() || !_selimPassword()) return;
  if (_selimInAttesa || _selimPollAttivo) return;
  const sosp = _selimSospesoLeggi();
  if (!sosp || !sosp.id) return;
  for (let i = 0; i < _selimChatAdmin.length; i++) {
    const m = _selimChatAdmin[i];
    if (m.idRichiesta === sosp.id && m.testo && m.testo !== SELIM_STA_LAVORANDO && !m.errore) { _selimSospesoPulisci(sosp.id); return; }
  }
  _selimRecuperaInBolla(sosp.id, sosp.domanda);
}

async function selimRiprova() {
  if (_selimInAttesa) return;
  // fix100: prima si chiede al ponte se la risposta e gia pronta
  // o ancora in arrivo; rigenerare da capo e l'ultima strada.
  const sosp = _selimSospesoLeggi();
  if (sosp && sosp.id && _selimPassword()) {
    let r = null;
    try { r = await _selimChiediRisultato(sosp.id); }
    catch (e) {
      if (e && e.selim401) { _selimCancellaPassword(); _selimSospesoPulisci(sosp.id); _assistenteRenderConversazione(); return; }
      r = null;
    }
    if (r && r.stato === 'pronta' && r.testo) {
      let msg = null;
      for (let i = _selimChatAdmin.length - 1; i >= 0; i--) {
        if (_selimChatAdmin[i].idRichiesta === sosp.id) { msg = _selimChatAdmin[i]; break; }
      }
      if (!msg) {
        _selimChatAdmin.push({ chi: 'io', testo: sosp.domanda });
        msg = { chi: 'selim', testo: '', errore: false, idRichiesta: sosp.id };
        _selimChatAdmin.push(msg);
      }
      msg.testo = String(r.testo);
      msg.errore = false;
      _selimUltimaDomanda = sosp.domanda;
      _selimSospesoPulisci(sosp.id);
      _assistenteRenderConversazione();
      return;
    }
    if (r && r.stato === 'in_corso') { await _selimRecuperaInBolla(sosp.id, sosp.domanda); return; }
    // 'errore' / 'non_trovato' / ponte irraggiungibile senza una
    // risposta conservata: si rigenera da capo qui sotto.
    _selimSospesoPulisci(sosp.id);
    if (sosp.domanda) _selimUltimaDomanda = sosp.domanda;
  }
  if (_selimUltimaDomanda) _selimInviaDiretto(_selimUltimaDomanda, true);
}

function _selimRenderOra() {
  const ora = Date.now();
  if (ora - _selimUltimoRender < 300) return;
  _selimUltimoRender = ora;
  _assistenteRenderConversazione();
}

// Invio diretto al ponte di Selim con lettura in streaming: il
// proxy inoltra i pezzi appena arrivano, la risposta si scrive
// in diretta e le attese lunghe non cadono.
async function _selimInviaDiretto(domanda, isRetry) {
  const pw = _selimPassword();
  if (!pw) { _assistenteRenderConversazione(); return; }
  if (isRetry) {
    const ultimo = _selimChatAdmin[_selimChatAdmin.length - 1];
    if (ultimo && ultimo.chi === 'selim') _selimChatAdmin.pop();
  } else {
    _selimChatAdmin.push({ chi: 'io', testo: domanda });
  }
  _selimUltimaDomanda = domanda;
  const idRichiesta = _selimUuid();
  const msg = { chi: 'selim', testo: '', errore: false, idRichiesta: idRichiesta };
  _selimChatAdmin.push(msg);
  _selimSospesoSalva(idRichiesta, domanda);
  _selimInAttesa = true;
  _assistenteRenderConversazione();
  // Cronologia breve come contesto (ultimi scambi, senza il
  // messaggio vuoto appena creato).
  const storia = _selimChatAdmin.slice(0, -1).filter(m => m.testo).slice(-10).map(m => ({
    role: m.chi === 'io' ? 'user' : 'assistant', content: m.testo
  }));
  const messages = [{ role: 'system', content: 'Sei Selim, l\'assistente interno dell\'app MEC-ROY (azienda di cablaggio impianti industriali). Rispondi in italiano semplice e breve, SOLO con i dati qui sotto: se una cosa non c\'è nei dati, dillo e non inventare.\n\nDATI APP:\n' + _assistenteContestoSelim() }].concat(storia);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), SELIM_CHAT_TIMEOUT_MS);
  try {
    const res = await fetch(SELIM_URL.replace(/\/+$/, '') + '/v1/chat/completions', {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': _selimAuth()
      },
      body: JSON.stringify({ model: 'selim', id_richiesta: idRichiesta, messages: messages, max_tokens: 500, temperature: 0.2, stream: true })
    });
    if (res.status === 401) {
      _selimCancellaPassword();
      _selimSospesoPulisci(idRichiesta);
      msg.testo = '\u26A0\uFE0F La password di Selim non è stata accettata. Inseriscila di nuovo qui sopra.';
      return;
    }
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const ct = (res.headers.get('content-type') || '');
    if (ct.indexOf('text/event-stream') >= 0 && res.body && res.body.getReader) {
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const pezzo = await reader.read();
        if (pezzo.done) break;
        buf += dec.decode(pezzo.value, { stream: true });
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const riga = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (riga.indexOf('data:') !== 0) continue;
          const dato = riga.slice(5).trim();
          if (dato === '[DONE]') continue;
          try {
            const j = JSON.parse(dato);
            const delta = j && j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content;
            if (delta) { msg.testo += delta; _selimRenderOra(); }
          } catch (e) { /* riga parziale: si prosegue col prossimo pezzo */ }
        }
      }
    } else {
      const j = await res.json();
      const txt = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
      if (!txt) throw new Error('risposta vuota');
      msg.testo = String(txt);
    }
    if (!msg.testo) throw new Error('risposta vuota');
    _selimSospesoPulisci(idRichiesta);
  } catch (e) {
    // fix100: connessione caduta a meta: la risposta NON e
    // persa, il ponte la sta completando sul telefono. Prima
    // di dare errore si prova a recuperarla con /risultato.
    const esito = await _selimAttendiRisultato(idRichiesta, msg);
    if (esito === 'pronta') {
      _selimSospesoPulisci(idRichiesta);
    } else if (esito === '401') {
      _selimCancellaPassword();
      _selimSospesoPulisci(idRichiesta);
      msg.testo = SELIM_PW_ERRATA_TXT;
    } else {
      if (esito === 'errore') _selimSospesoPulisci(idRichiesta);
      // 'timeout': resta in sospeso, Riprova la recupera.
      if (!msg.testo || msg.testo === SELIM_STA_LAVORANDO) msg.testo = SELIM_ERRORE_TXT;
      msg.errore = true;
    }
  } finally {
    clearTimeout(timer);
    _selimInAttesa = false;
    _assistenteRenderConversazione();
  }
}

async function assistenteChiedi() {
  const inp = document.getElementById('assistente-domanda');
  const out = document.getElementById('assistente-risposta');
  if (!inp || !out) return;
  if (ASSISTENTE_CHIUSO) {
    // fix99: chiuso solo per i dipendenti. L'admin parla in
    // diretta con Selim vero (niente Firestore: blocco SELIM
    // DIRETTO qui sopra).
    if (_selimIsAdmin()) {
      const domanda = (inp.value || '').trim();
      if (!domanda) { out.innerHTML = 'Scrivi prima una domanda.'; return; }
      if (!_selimPassword()) { out.innerHTML = '\u{1F510} Inserisci prima la password di Selim qui sotto.'; _assistenteRenderConversazione(); return; }
      inp.value = '';
      out.innerHTML = '';
      await _selimInviaDiretto(domanda, false);
    } else {
      out.innerHTML = _assistenteAvvisoManutenzioneHTML();
    }
    return;
  }
  const domanda = (inp.value || '').trim();
  if (!domanda) { out.innerHTML = 'Scrivi prima una domanda.'; return; }
  if (ASSISTENTE_MOTORE === 'SELIM') {
    const selTipo = document.getElementById('assistente-tipo');
    await _assistenteChiediSelim(domanda, out, { tipoScelto: selTipo ? selTipo.value : 'auto' });
    inp.value = ''; return;
  }
  if (!SELIM_URL) {
    out.innerHTML = '<div class="assistente-riga">🤖 Selim non è ancora collegato a questa anteprima: risposta base.</div>' + _assistenteChiediRegole(domanda.toLowerCase());
    return;
  }
  out.innerHTML = '⏳ Chiedo a Selim...';
  try {
    const txt = await _assistenteChiediSelim(domanda, _assistenteContestoSelim());
    out.innerHTML = '<strong>🤖 Selim:</strong><br>' + _assistenteEsc(txt).replace(/\n/g, '<br>');
  } catch (e) {
    out.innerHTML = '<div class="assistente-riga">⚠️ Selim non raggiungibile, risposta base:</div>' + _assistenteChiediRegole(domanda.toLowerCase());
  }
}

// Risposte a regole di sempre (errori / online / registrazioni oggi):
// restano come ripiego automatico quando Selim non risponde.
function _assistenteChiediRegole(q) {
  let r = '';
  if (/error|problem|guast/.test(q)) {
    const errs = _assistenteEventi.filter(e => e.tipo === 'errore_js' || e.tipo === 'login_errore');
    r = errs.length
      ? 'Ultimi errori registrati:<br>' + errs.slice(0, 5).map(e => '<div class="assistente-riga assistente-errore"><span class="assistente-ora">' + _assistenteOra(e.quando) + '</span> <strong>' + _assistenteEsc(e.utente || '') + '</strong> — ' + _assistenteEsc(_assistenteDescrivi(e.tipo, e.dettaglio)) + '</div>').join('')
      : '✅ Nessun errore tra gli ultimi eventi registrati.';
  } else if (/online|collegat|attiv/.test(q)) {
    const online = _assistenteOnline();
    r = online.length ? 'Online negli ultimi 15 minuti: <strong>' + online.map(_assistenteEsc).join(', ') + '</strong>' : 'In questo momento non risulta attivo nessuno (ultimi 15 minuti).';
  } else if (/registr|ore|oggi/.test(q)) {
    const registrati = _assistenteRegistratiOggi();
    r = registrati.length ? 'Oggi hanno registrato le ore: <strong>' + registrati.map(_assistenteEsc).join(', ') + '</strong>' : 'Oggi non ha ancora registrato ore nessuno.';
  } else {
    r = 'A questa non so rispondere da qui. So rispondere subito solo su: <strong>errori</strong>, <strong>chi è online</strong>, <strong>chi ha registrato oggi</strong>. Per il resto chiedi a Selim su WhatsApp: legge lo stesso registro eventi e ti risponde da lì.';
  }
  return r;
}

// ── PONTE SELIM (anteprima in copia di simulazione) ──────────────
// Le domande per Selim NON ricevono risposta dall'app: vengono
// salvate su Firestore nella collezione `domande_assistente` con
// stato 'in_attesa'. Il controllo automatico già attivo (ogni 15
// minuti, lo stesso che legge `eventi_app`) le raccoglie, Selim
// risponde e aggiorna lo stesso documento (stato 'risposta',
// campo `risposta`, `quando_risposta`). L'app ascolta la collezione
// e mostra la risposta nella conversazione qui sotto.
// Procedura operativa completa: report/ponte-kadi.md
// Tempi onesti: risposta entro il giro di controllo successivo
// (controllo attivo 07:00–22:00); di notte si risponde la mattina.
let _assistenteDomande = [];
let _assistenteUnsubDomande = null;
// Vista del pannello Assistente admin: 'mie' (predefinita, solo la
// conversazione dell'admin) oppure 'ragazzi' (solo le domande dei
// dipendenti). Voluta da Adem (18/12/2026): entrando nella sua chat
// vedeva mescolate anche le domande dei dipendenti e si confondeva
// a cercare le proprie risposte.
let _assistenteVistaAdmin = 'mie';

// Contesto dati generico (stesso riassunto usato per Selim).
function _assistenteContesto() { return _assistenteContestoSelim(); }

// ── TIPI DI DOMANDA (decisione Adem 17/12/2026) ────────────────
// Anche i DIPENDENTI possono chiedere, dalla tenda ✦, e non solo
// sui dati dell'app. Tipi:
//   'dati_app'   → solo le PROPRIE cose (ore, richieste, commesse,
//                  schemi). Mai dati di altri dipendenti.
//   'ricerca'    → ricerca web breve e di lavoro: Selim cerca online
//                  e risponde in app con risposta breve + fonte.
//   'tecnica'    → domanda tecnica di lavoro (cablaggio, motori,
//                  componenti, sigle, schemi, misure): risposta
//                  tecnica, con fonte se viene dal web.
//   'traduzione' → traduzione di parole/frasi di lavoro e messaggi
//                  brevi (dipendenti IT/EN/RO/SQ/TR/AR).
// Scelta semplice in chat (chip Auto/Dati/Ricerca/Tecnica/Traduci)
// oppure classificazione automatica qui sotto. Per l'admin non
// c'è limite di argomento; per i dipendenti valgono i limiti
// scritti nella procedura (report/ponte-kadi.md).
const ASSISTENTE_TIPI = ['dati_app', 'ricerca', 'tecnica', 'traduzione'];
const ASSISTENTE_TIPO_NOMI = { dati_app: '📊 Dati app', ricerca: '🔎 Ricerca', tecnica: '🔧 Tecnica', traduzione: '🌐 Traduzione' };

// Classificazione PURA del tipo: la scelta esplicita vince,
// altrimenti decide il testo della domanda.
function _kadiClassificaTipo(domanda, scelta) {
  if (scelta && ASSISTENTE_TIPI.indexOf(scelta) >= 0) return scelta;
  const q = String(domanda || '').toLowerCase();
  if (/traduci|traduzione|come si dice|come si scrive|in (inglese|italiano|rumeno|albanese|turco|arabo|francese|tedesco|spagnolo)\b|translate|what does .* mean|che vuol dire .* in /.test(q)) return 'traduzione';
  // Ricerca esplicita («cerca online…», prezzi, dove comprare) vince
  // sulle parole tecniche: se chiede di cercare, è una ricerca web.
  if (/cerca (online|su internet|sul web)|ricerca online|prezzo|quanto costa|dove (compro|trovo|si compra)/.test(q)) return 'ricerca';
  if (/cablag|motor|stella|triangolo|inverter|sensor|fotocellul|component|sigla|schema|morsett|contattor|relè|rele\b|fusibil|sezione (del )?cavo|awg|ohm|volt|ampere|trifase|monofase|misura|quanto (misura|è lungo|è grande)|collegamento|collegare|plc|siemens|fanuc/.test(q)) return 'tecnica';
  if (/cerca|ricerca|online|internet|web|sito|notizie|meteo/.test(q)) return 'ricerca';
  return 'dati_app';
}

// Vero se la domanda nomina un ALTRO utente conosciuto (controllo
// PURO: nomiAltri = username degli altri utenti dell'app).
function _kadiDomandaSuAltri(domanda, nomiAltri) {
  const q = ' ' + String(domanda || '').toLowerCase().replace(/[^a-zàèéìòù0-9]+/gi, ' ') + ' ';
  return (nomiAltri || []).some(n => {
    const nome = String(n || '').toLowerCase().trim();
    return nome && q.indexOf(' ' + nome + ' ') >= 0;
  });
}

// Valutazione PURA di una domanda da dipendente: classifica il tipo
// e blocca le domande sui dati di un altro dipendente (non vengono
// nemmeno salvate). Per l'admin non si applica.
function _kadiValutaDomandaDipendente(domanda, chi, nomiAltri, scelta) {
  const tipo = _kadiClassificaTipo(domanda, scelta);
  if (tipo === 'dati_app' && _kadiDomandaSuAltri(domanda, nomiAltri)) {
    return { ok: false, tipo: tipo, motivo: 'dati_altri' };
  }
  return { ok: true, tipo: tipo, motivo: '' };
}

// Contesto PURO per il dipendente: SOLO le sue registrazioni e le
// sue richieste (mai quelle degli altri).
function _kadiContestoDipendente(registrazioni, richieste, username, oggi) {
  const mie = (registrazioni || []).filter(r => (r.utente_id || r.username || r.utente) === username);
  let totOggi = 0, totMese = 0;
  mie.forEach(r => {
    const d = String(r.data || '').slice(0, 10);
    const ore = Number(r.ore || 0);
    if (d === oggi) totOggi += ore;
    if (d.slice(0, 7) === String(oggi).slice(0, 7)) totMese += ore;
  });
  const mieRichieste = (richieste || []).filter(r => (r.utente_id || r.username || r.utente) === username);
  const pend = mieRichieste.filter(r => r.stato === 'pending').length;
  return 'Dipendente: ' + username + '. Sue ore di oggi (' + oggi + '): ' + totOggi +
    '. Sue ore questo mese: ' + totMese +
    '. Sue richieste totali: ' + mieRichieste.length + ', in attesa: ' + pend + '.' +
    ' (Contesto limitato: contiene SOLO i dati di questo dipendente.)';
}

// Contesto proprio letto dai dati globali dell'app (dipendente).
function _assistenteContestoProprio() {
  const oggi = new Date().toISOString().slice(0, 10);
  return _kadiContestoDipendente(
    (typeof dati !== 'undefined' && dati.registrazioni) || [],
    (typeof dati !== 'undefined' && dati.richieste) || [],
    (utenteCorrente && utenteCorrente.username) || '', oggi);
}

// Username degli altri utenti (per il blocco domande sui dati altrui).
function _assistenteNomiAltri() {
  const io = (utenteCorrente && utenteCorrente.username) || '';
  return (((typeof dati !== 'undefined' && dati.utenti) || []))
    .map(u => u.username).filter(n => n && n !== io);
}

// Costruzione PURA del documento domanda (testabile a secco).
// Campi: 12 al massimo, come chiedono le regole Firestore.
function _kadiCostruisciDomanda(domanda, chi, ruolo, contesto, ora, tipo) {
  const iso = (ora || new Date()).toISOString();
  return {
    domanda: String(domanda || '').slice(0, 500),
    chi: String(chi || '').slice(0, 80),
    ruolo: String(ruolo || '').slice(0, 20),
    tipo: (ASSISTENTE_TIPI.indexOf(tipo) >= 0 ? tipo : 'dati_app'),
    quando: iso,
    data: iso.slice(0, 10),
    stato: 'in_attesa',
    risposta: '',
    fonte: '',
    quando_risposta: '',
    motore: 'SELIM',
    contesto: String(contesto || '').slice(0, 3000)
  };
}

// Applicazione PURA della risposta di Selim al documento domanda:
// è la stessa forma che il controllo automatico scrive su Firestore.
// `fonte` (opzionale) è l'indirizzo web da cui viene la risposta,
// per i tipi ricerca/tecnica.
function _kadiApplicaRisposta(doc, testo, ora, fonte) {
  const iso = (ora || new Date()).toISOString();
  return Object.assign({}, doc, {
    stato: 'risposta',
    risposta: String(testo || '').slice(0, 4000),
    fonte: String(fonte || '').slice(0, 500),
    quando_risposta: iso
  });
}

async function _assistenteChiediSelim(domanda, out, opzioni) {
  if (ASSISTENTE_CHIUSO) { if (out) out.innerHTML = _assistenteAvvisoManutenzioneHTML(); return null; }
  opzioni = opzioni || {};
  const isAdmin = !!(utenteCorrente && utenteCorrente.ruolo === 'admin');
  const chi = (utenteCorrente && utenteCorrente.username) || '';
  const ruolo = (utenteCorrente && utenteCorrente.ruolo) || '';
  let tipo, contesto;
  if (isAdmin) {
    tipo = _kadiClassificaTipo(domanda, opzioni.tipoScelto);
    contesto = _assistenteContesto();
  } else {
    // Dipendente: valutazione con blocco dati altrui PRIMA di salvare.
    const v = _kadiValutaDomandaDipendente(domanda, chi, _assistenteNomiAltri(), opzioni.tipoScelto);
    if (!v.ok) {
      out.innerHTML = '⛔ Questo riguarda un altro dipendente: io posso vedere solo le tue cose. Per i dati degli altri chiedi ad Adem.';
      return null;
    }
    tipo = v.tipo;
    contesto = (tipo === 'dati_app') ? _assistenteContestoProprio() : '';
  }
  if (opzioni.contestoFoto) contesto = opzioni.contestoFoto;
  const doc = _kadiCostruisciDomanda(domanda, chi, ruolo, contesto, new Date(), tipo);
  // La domanda si vede subito in conversazione, in attesa.
  _assistenteDomande = [Object.assign({ id: 'locale-' + Date.now() }, doc)].concat(_assistenteDomande).slice(0, 50);
  _assistenteRenderConversazione();
  out.innerHTML = '';
  try {
    if (typeof db === 'undefined' || !db) throw new Error('database non pronto');
    await db.collection('domande_assistente').add(doc);
  } catch (e) {
    out.innerHTML = '<div class="assistente-riga">⚠️ Non sono riuscito a salvare la domanda per Selim (' + _assistenteEsc(e.message || 'errore') + ').</div>' + (isAdmin ? _assistenteChiediRegole(domanda.toLowerCase()) : '');
  }
  return doc;
}

// Una riga di conversazione (domanda + eventuale risposta/fonte).
function _assistenteDomandaHTML(d) {
  const ok = d.stato === 'risposta';
  let h = '<div class="chat-riga io"><div class="bolla bolla-io">' + _assistenteEsc(d.domanda || '') + '</div></div>';
  if (ok) {
    h += '<div class="chat-riga selim"><div class="bolla bolla-selim">' + _assistenteEsc(d.risposta || '').replace(/\n/g, '<br>') + '</div></div>';
    if (d.fonte) h += '<div class="assistente-fonte">Fonte: <a href="' + _assistenteEsc(d.fonte) + '" target="_blank" rel="noopener">' + _assistenteEsc(d.fonte) + '</a></div>';
  } else if (Date.now() - new Date(d.quando || 0).getTime() < 90000) {
    // "Sta scrivendo" SOLO nei primi 90 secondi dall'invio (fix92).
    h += '<div class="chat-riga selim"><div class="bolla bolla-selim assistente-scrivendo">Selim sta scrivendo<i>.</i><i>.</i><i>.</i></div></div>';
  }
  return h;
}

// HTML PURA della conversazione (testabile a secco).
function _assistenteConversazioneHTML() {
  if (!_assistenteDomande.length) return '<p class="text-muted">Nessuna domanda ancora.</p>';
  return _assistenteDomande.slice().reverse().map(_assistenteDomandaHTML).join('');
}

// HTML PURA della conversazione di UN utente (la tenda del
// dipendente mostra solo le sue domande/risposte).
function _assistenteConversazioneHTMLPer(chi) {
  const mie = _assistenteDomande.filter(d => d.chi === chi);
  if (!mie.length) return '<p class="text-muted">Nessuna domanda ancora.</p>';
  return mie.slice().reverse().map(_assistenteDomandaHTML).join('');
}

// HTML PURA della conversazione dell'ADMIN da solo (vista «Le mie»):
// solo le domande fatte da lui, mai quelle dei dipendenti. Ordine
// cronologico come le altre conversazioni (fix91).
function _assistenteConversazioneMieHTML(chi) {
  const mie = _assistenteDomande.filter(d => d.chi === chi);
  if (!mie.length) return '<p class="text-muted">Nessuna tua domanda ancora. Scrivi qui sopra: le risposte compaiono qui, solo le tue.</p>';
  return mie.slice().reverse().map(_assistenteDomandaHTML).join('');
}

// Interruttore in basso nel pannello Assistente (solo admin, il
// pannello non esiste per i dipendenti): «Le mie» mostra la casella
// Chiedi con SOLO la conversazione dell'admin; «Dei ragazzi» mostra
// solo la sezione con le domande dei dipendenti. Il cambio è
// immediato, senza ricaricare la pagina. Per i dipendenti non
// cambia nulla: la loro tenda mostra già solo le proprie domande.
function assistenteVistaAdmin(vista) {
  _assistenteVistaAdmin = (vista === 'ragazzi') ? 'ragazzi' : 'mie';
  const chiedi = document.getElementById('assistente-box-chiedi');
  const dip = document.getElementById('assistente-box-dipendenti');
  if (chiedi) chiedi.style.display = _assistenteVistaAdmin === 'mie' ? '' : 'none';
  if (dip) dip.style.display = _assistenteVistaAdmin === 'ragazzi' ? '' : 'none';
  const bMie = document.getElementById('assistente-vista-mie');
  const bRag = document.getElementById('assistente-vista-ragazzi');
  if (bMie) bMie.classList.toggle('attivo', _assistenteVistaAdmin === 'mie');
  if (bRag) bRag.classList.toggle('attivo', _assistenteVistaAdmin === 'ragazzi');
  _assistenteRenderConversazione();
  if (_assistenteVistaAdmin === 'ragazzi') _assistenteRenderLogDipendenti();
}

// ── LOG ADMIN: domande e ricerche dei dipendenti ───────────────
// Sezione SOLO admin nel pannello Assistente: cosa hanno chiesto
// i dipendenti (chi, quando, tipo, domanda, risposta). I dipendenti
// non vedono né la sezione né le domande altrui: l'HTML per un
// ruolo non admin è vuoto (funzione PURA, testabile a secco).
function _assistenteLogDipendentiHTML(domande, filtro, ruolo) {
  if (ruolo !== 'admin') return '';
  const deiDip = (domande || []).filter(d => d.ruolo === 'dipendente' && (!filtro || d.chi === filtro));
  if (!deiDip.length) return '<p class="text-muted">Nessuna domanda dai dipendenti' + (filtro ? ' per questo filtro' : '') + '.</p>';
  return deiDip.map(d => {
    const ok = d.stato === 'risposta';
    const tipoBadge = '<span class="assistente-tipo-badge">' + _assistenteEsc(ASSISTENTE_TIPO_NOMI[d.tipo] || d.tipo || 'dati_app') + '</span>';
    let h = '<div class="assistente-riga"><span class="assistente-ora">' + _assistenteOra(d.quando) + '</span> <strong>' + _assistenteEsc(d.chi || '') + '</strong> ' + tipoBadge + (ok ? '' : ' · sta scrivendo…') + '<br>' + _assistenteEsc(d.domanda || '') + '</div>';
    if (ok) {
      h += '<div class="assistente-risposta-testo">' + _assistenteEsc(d.risposta || '').replace(/\n/g, '<br>') + '</div>';
      if (d.fonte) h += '<div class="assistente-fonte">Fonte: ' + _assistenteEsc(d.fonte) + '</div>';
    }
    return h;
  }).join('');
}

function _assistenteRenderLogDipendenti() {
  const box = document.getElementById('assistente-log-dipendenti');
  if (!box || !utenteCorrente || utenteCorrente.ruolo !== 'admin') return;
  const sel = document.getElementById('assistente-log-filtro');
  // Popola il filtro con i dipendenti che hanno già chiesto qualcosa.
  if (sel) {
    const nomi = [];
    _assistenteDomande.forEach(d => { if (d.ruolo === 'dipendente' && d.chi && nomi.indexOf(d.chi) < 0) nomi.push(d.chi); });
    const attuale = sel.value;
    sel.innerHTML = '<option value="">Tutti i dipendenti</option>' + nomi.sort().map(n => '<option value="' + _assistenteEsc(n) + '"' + (n === attuale ? ' selected' : '') + '>' + _assistenteEsc(n) + '</option>').join('');
  }
  box.innerHTML = _assistenteLogDipendentiHTML(_assistenteDomande, sel ? sel.value : '', 'admin');
}

function _assistenteRenderConversazione() {
  const box = document.getElementById('assistente-conversazione');
  if (box && ASSISTENTE_CHIUSO && _selimIsAdmin()) {
    // fix99: per l'admin la conversazione del pannello e la chat
    // diretta con Selim (form password se manca, poi le bolle).
    box.innerHTML = _selimBloccoHTML('selim-pw-pannello');
    _tendaRenderConversazione();
    _selimRiprendiSospeso();
    return;
  }
  if (box) {
    // Nel pannello admin la conversazione mostra SOLO le domande
    // dell'admin (vista «Le mie»): quelle dei dipendenti stanno
    // nella loro sezione, richiamabile con l'interruttore
    // «Dei ragazzi» in basso. Prima erano tutte mescolate qui e
    // l'admin si confondeva a cercare le proprie risposte.
    box.innerHTML = (utenteCorrente && utenteCorrente.ruolo === 'admin')
      ? _assistenteConversazioneMieHTML(utenteCorrente.username)
      : _assistenteConversazioneHTML();
  }
  _tendaRenderConversazione();
}

// ── TENDA ASSISTENTE ✦ (anteprima) ─────────────────────────────
// Linguetta verde sul bordo destro: tocco → la chat scorre dentro.
// Vale per admin e dipendenti; il dipendente vede solo le proprie
// domande/risposte e il suo contesto è limitato ai propri dati.
let _tendaTipoScelto = 'auto';
let _tendaTimerScrivendo = null;

function assistenteTendaTipo(tipo) {
  _tendaTipoScelto = tipo || 'auto';
  document.querySelectorAll('#assistente-tenda-tipi button').forEach(b => {
    b.classList.toggle('attivo', b.getAttribute('data-tipo') === _tendaTipoScelto);
  });
}

function assistenteTendaApri() {
  const t = document.getElementById('assistente-tenda');
  if (!t || !utenteCorrente) return;
  t.classList.add('aperta');
  t.setAttribute('aria-hidden', 'false');
  _tendaAvviaAscolto();
  _tendaRenderConversazione();
}


// ── FOTO → TRADUZIONE (fix95): il pulsante 📷 Foto scatta/apre una
// foto, il testo viene letto SUL TELEFONO (OCR gratuito Tesseract,
// la prima volta scarica il lettore da internet), poi parte come
// domanda di traduzione normale.
function assistenteTendaFoto() {
  if (ASSISTENTE_CHIUSO) return;
  assistenteTendaTipo('traduzione');
  const f = document.getElementById('assistente-tenda-foto');
  if (f) f.click();
}

function _tendaCaricaScript(src) {
  return new Promise((res, rej) => {
    const sc = document.createElement('script');
    sc.src = src; sc.onload = res; sc.onerror = rej;
    document.head.appendChild(sc);
  });
}

async function _tendaFotoScelta(ev) {
  const file = ev.target.files && ev.target.files[0];
  ev.target.value = '';
  const out = document.getElementById('assistente-tenda-risposta');
  if (!file) return;
  if (out) out.innerHTML = '📷 Leggo la foto…';
  try {
    if (typeof Tesseract === 'undefined') await _tendaCaricaScript('https://cdn.jsdelivr.net/npm/tesseract.js@5.0.5/dist/tesseract.min.js');
    const url = URL.createObjectURL(file);
    const r = await Tesseract.recognize(url, 'ita+eng+ron+tur');
    URL.revokeObjectURL(url);
    const testo = ((r && r.data && r.data.text) || '').replace(/\s+\n/g, '\n').trim();
    if (!testo) { if (out) out.innerHTML = '📷 Dalla foto non ho letto testo. Riprova con la foto più dritta e più vicina.'; return; }
    if (out) out.innerHTML = '';
    await _assistenteChiediSelim('📷 Foto da tradurre', out, {
      tipoScelto: 'traduzione',
      contestoFoto: 'Testo letto da una foto (OCR sul telefono, puo avere errori): ' + testo.slice(0, 900)
    });
    _tendaRenderConversazione();
  } catch (e) {
    if (out) out.innerHTML = '📷 Non riesco a leggere la foto adesso: la prima volta serve internet per scaricare il lettore.';
  }
}

function assistenteTendaChiudi() {
  const t = document.getElementById('assistente-tenda');
  if (!t) return;
  t.classList.remove('aperta');
  t.setAttribute('aria-hidden', 'true');
}

// Ascolto realtime delle domande (condiviso col pannello admin):
// il dipendente riceve la collezione ma la tenda mostra solo le sue.
function _tendaAvviaAscolto() {
  if (_assistenteUnsubDomande || typeof db === 'undefined' || !db) return;
  try {
    _assistenteUnsubDomande = db.collection('domande_assistente').orderBy('quando', 'desc').limit(50)
      .onSnapshot(snap => {
        _assistenteDomande = [];
        snap.forEach(d => { const o = d.data(); o.id = d.id; _assistenteDomande.push(o); });
        _assistenteRenderConversazione();
        _assistenteRenderLogDipendenti();
      }, () => {});
  } catch (e) { /* senza realtime la tenda mostra le domande locali */ }
}

function _tendaRenderConversazione() {
  const box = document.getElementById('assistente-tenda-conversazione');
  if (!box || !utenteCorrente) return;
  if (ASSISTENTE_CHIUSO) {
    if (_selimIsAdmin()) {
      // fix99: l'admin dalla tenda parla con Selim vero in
      // diretta (stessa chat del pannello). I tipi non servono e
      // restano nascosti; senza password si vede solo il form e
      // la riga di invio resta nascosta.
      box.innerHTML = _selimBloccoHTML('selim-pw-tenda');
      const tipiA = document.getElementById('assistente-tenda-tipi');
      if (tipiA) tipiA.style.display = 'none';
      const rigaInvioA = document.querySelector('.assistente-tenda-invio');
      if (rigaInvioA) rigaInvioA.style.display = _selimPassword() ? '' : 'none';
      box.scrollTop = box.scrollHeight;
      _selimRiprendiSospeso();
      return;
    }
    // Chat chiusa (fix98): solo l'avviso di manutenzione; nascoste
    // le righe tipi/invio, cosi nessun messaggio puo partire.
    box.innerHTML = _assistenteAvvisoManutenzioneHTML();
    const tipi = document.getElementById('assistente-tenda-tipi');
    if (tipi) tipi.style.display = 'none';
    const rigaInvio = document.querySelector('.assistente-tenda-invio');
    if (rigaInvio) rigaInvio.style.display = 'none';
    const outT = document.getElementById('assistente-tenda-risposta');
    if (outT) outT.innerHTML = '';
    if (_tendaTimerScrivendo) { clearTimeout(_tendaTimerScrivendo); _tendaTimerScrivendo = null; }
    return;
  }
  box.innerHTML = utenteCorrente.ruolo === 'admin'
    ? _assistenteConversazioneHTML()
    : _assistenteConversazioneHTMLPer(utenteCorrente.username);
  box.scrollTop = box.scrollHeight;
  if (_tendaTimerScrivendo) { clearTimeout(_tendaTimerScrivendo); _tendaTimerScrivendo = null; }
  const fresca = _assistenteDomande.some(d => d.stato !== 'risposta' && Date.now() - new Date(d.quando || 0).getTime() < 90000);
  if (fresca) _tendaTimerScrivendo = setTimeout(_tendaRenderConversazione, 95000);
}

async function assistenteTendaChiedi() {
  const inp = document.getElementById('assistente-tenda-domanda');
  const out = document.getElementById('assistente-tenda-risposta');
  if (!inp || !out || !utenteCorrente) return;
  if (ASSISTENTE_CHIUSO) {
    // fix99: per l'admin la tenda scrive a Selim vero in diretta.
    if (_selimIsAdmin()) {
      const domanda = (inp.value || '').trim();
      if (!domanda) { out.innerHTML = 'Scrivi prima una domanda.'; return; }
      if (!_selimPassword()) { out.innerHTML = '\u{1F510} Inserisci prima la password di Selim nella chat qui sopra.'; return; }
      inp.value = '';
      out.innerHTML = '';
      await _selimInviaDiretto(domanda, false);
      return;
    }
    out.innerHTML = _assistenteAvvisoManutenzioneHTML(); return;
  }
  const domanda = (inp.value || '').trim();
  if (!domanda) { out.innerHTML = 'Scrivi prima una domanda.'; return; }
  if (ASSISTENTE_MOTORE !== 'SELIM') {
    out.innerHTML = 'In questa versione la tenda usa il motore SELIM: domanda non inviata.';
    return;
  }
  const salvata = await _assistenteChiediSelim(domanda, out, { tipoScelto: _tendaTipoScelto });
  if (salvata) inp.value = '';
  _tendaRenderConversazione();
}

// ── Commesse 3D / Schema / Modifica (2026-fix76) ─────────────────
// Cartelle per commessa: dentro ognuna 3D, Schema e Modifica.
// Lo Schema CC1899 è diviso nelle zone reali dello schema elettrico
// (MEC e PNT esclusi su richiesta di Adem). Le pagine sono immagini
// in schemi/cc1899/<zona>/ da manifest.json; se le immagini non sono
// ancora state pubblicate, la zona mostra un avviso chiaro.
const COMMESSE_3D = [
  { id:'cc2201', nome:'CC2201-A-PCZZ07', src:'modelli/cc2201-pczz07.glb?v=2', schema:null },
  { id:'cc1899', nome:'CC1899-A-PCZZ02', src:null, schema:'cc1899' }
];
const SCHEMA_CC1899_ZONE = [
  { id:'mpb', nome:'MPB · Pannello comando', pagine:28 },
  { id:'saf', nome:'SAF · Sicurezze', pagine:16 },
  { id:'fp1', nome:'FP1 · Trasporti pallet pieni', pagine:46 },
  { id:'ct1', nome:'CT1 · Centratore pallet', pagine:12 },
  { id:'sc1', nome:'SC1 · Controllo sagoma', pagine:39 },
  { id:'tf1', nome:'TF1 · Trasferimento catena 1', pagine:17 },
  { id:'tt1', nome:'TT1 · Tavola rotante 1', pagine:26 },
  { id:'tt2', nome:'TT2 · Tavola rotante 2', pagine:24 }
];
// Motori certi, letti dai tag dello schema CC1899. Il collegamento
// stella/triangolo NON è scritto nel PDF: va letto dai simboli sulle
// pagine, quindi in app risulta "da verificare" (mai inventato).
const SCHEMA_CC1899_MOTORI = [
  { zona:'FP1', motori:['FP1M1','FP1M2','FP1M3','FP1M4','FP1M5','FP1M6'] },
  { zona:'CT1', motori:['CT1M1'] },
  { zona:'SC1', motori:['SC1M1'] },
  { zona:'TF1', motori:['TF1M1','TF1M2','TF1M3'] },
  { zona:'TT1', motori:['TT1M1','TT1M2'] },
  { zona:'TT2', motori:['TT2M1','TT2M2'] }
];
let _commessa3dCorrente = null;

// Pila dei livelli interni alla pagina 3D: ogni apertura
// (home commessa, modello, schema, zona, modifica, modifica
// riga) spinge il modo di tornare alla vista precedente E una
// voce di cronologia (2026-fix86, vedi _navSpingiPasso): il
// tasto Indietro di sistema consuma un livello alla volta —
// modello -> home commessa -> elenco cartelle -> sezione/home.
// Il pulsante Indietro in app chiama history.back(), stessa
// strada del tasto di sistema.
let _p3dPila = [];
function _pagina3dAperta(){
  const pag=document.getElementById('pagina3d');
  return !!(pag && pag.style.display !== 'none');
}
function _p3dSpingi(ripristina){
  _p3dPila.push(ripristina);
  if (typeof _navSpingiPasso === 'function') _navSpingiPasso();
}
function _p3dSpegniViewer(){
  window._viewer3dEspanso=false; window._viewer3dRuotato=false;
  if(window._renderer3d){ try{window._renderer3d.dispose();window._renderer3d.forceContextLoss();}catch(e){} window._renderer3d=null; }
  if(document.fullscreenElement && document.exitFullscreen){ try{ document.exitFullscreen(); }catch(e){} }
}
// Esegue UN passo indietro dentro la pagina 3D (chiamato dal
// gestore popstate fix85, che ha gia' consumato la voce di
// cronologia del livello).
function _p3dPassoIndietro(){
  if(_p3dPila.length){
    const ripristina=_p3dPila.pop();
    try{ ripristina(); }catch(e){}
    return;
  }
  chiudiPagina3D();
}
// Pulsante "‹ Indietro" in app: stessa strada del tasto di
// sistema (history.back -> popstate -> un livello). Solo se non
// restano voci dell'app (stato inconsueto) fa il passo diretto.
function indietroPagina3D(){
  if (typeof _navProfondita === 'number' && _navProfondita > 0) {
    try { history.back(); return; } catch(e){}
  }
  _p3dPassoIndietro();
}

function apriPagina3D(titolo){
  const pag=document.getElementById('pagina3d'); if(!pag) return;
  document.getElementById('pagina3d-titolo').textContent = titolo||'';
  pag.style.display='block';
  document.body.style.overflow='hidden';
  pag.scrollTop=0;
}
function chiudiPagina3D(){
  const pag=document.getElementById('pagina3d'); if(!pag) return;
  _p3dPila=[];
  window._viewer3dEspanso=false; window._viewer3dRuotato=false;
  pag.style.display='none';
  document.body.style.overflow='';
  if(window._renderer3d){ try{window._renderer3d.dispose();window._renderer3d.forceContextLoss();}catch(e){} window._renderer3d=null; }
  caricaModelli3D();
}

async function caricaModelli3D(){
  var box=document.getElementById('commesse3d-box'); if(!box)return;
  var nascosti=window._modelli3dNascosti||[];
  var cancellate=window._cartelleCancellate||[];
  try{
    var doc=await db.collection('dati').doc('main').get();
    nascosti=(doc.exists&&doc.data().modelli3dNascosti)||[];
    window._modelli3dNascosti=nascosti;
    cancellate=(doc.exists&&doc.data().cartelleCommesseCancellate)||[];
    window._cartelleCancellate=cancellate;
  }catch(e){}
  var admin=utenteCorrente&&utenteCorrente.ruolo==='admin';
  var html='';
  // 2026-fix77: i pulsanti di caricamento (Aggiungi 3D / Aggiungi
  // schema) stanno DENTRO la pagina della singola commessa (sezione
  // Modifica admin), non nell'elenco generale: qui restano solo le
  // cartelle e, per l'admin, Cancella cartella.
  // Cartelle cancellate (2026-fix77): spariscono per TUTTI, admin e
  // dipendenti. Il Cancella sta sulla cartella intera, anche se ha
  // solo lo Schema o è vuota (prima esisteva solo per i modelli 3D).
  var visibili=COMMESSE_3D.filter(function(c){return nascosti.indexOf(c.id)<0&&cancellate.indexOf(c.id)<0;});
  html+=visibili.map(function(c){
    return '<div style="display:flex;gap:8px;margin:8px 0"><button class="btn-primary btn-lg" style="flex:1" onclick="apriCommessa3D(\''+c.id+'\')">📁 '+c.nome+'</button>'
      +(admin?'<button class="btn-danger" onclick="cancellaCartellaCommessa(\''+c.id+'\')">Cancella</button>':'')+'</div>';
  }).join('');
  if(!visibili.length) html+='<p>Nessuna commessa 3D.</p>';
  // Cartelle cancellate: solo admin, Ripristina una per una.
  if(admin&&cancellate.length){
    html+='<h3 style="margin:16px 0 6px">Cartelle cancellate</h3>'+cancellate.map(function(id){
      var c=COMMESSE_3D.filter(function(x){return x.id===id;})[0];
      var nome=c?c.nome:id;
      return '<div style="display:flex;gap:8px;margin:8px 0;align-items:center"><span style="flex:1">'+nome+'</span><button class="btn-primary" onclick="ripristinaCartellaCommessa(\''+id+'\')">Ripristina</button></div>';
    }).join('');
  }
  // Ripristina a scelta: un pulsante per ogni modello nascosto
  // (le cartelle cancellate stanno nella loro sezione qui sopra).
  var modelliNascosti=nascosti.filter(function(id){return cancellate.indexOf(id)<0;});
  if(admin&&modelliNascosti.length){
    html+='<h3 style="margin:16px 0 6px">Modelli nascosti</h3>'+modelliNascosti.map(function(id){
      var c=COMMESSE_3D.filter(function(x){return x.id===id;})[0];
      var nome=c?c.nome:id;
      return '<div style="display:flex;gap:8px;margin:8px 0;align-items:center"><span style="flex:1">'+nome+'</span><button class="btn-primary" onclick="ripristinaModello3D(\''+id+'\')">Ripristina</button></div>';
    }).join('');
  }
  box.innerHTML=html;
}

// Cancella cartella commessa intera (2026-fix77): solo admin, con
// conferma in-app. Nasconde la cartella a tutti salvando l'id in
// dati/main, campo cartelleCommesseCancellate. NON cancella i file
// veri (GLB/schemi) dal repository: libera spazio solo in app.
async function cancellaCartellaCommessa(id){
  if(!utenteCorrente||utenteCorrente.ruolo!=='admin')return;
  var c=COMMESSE_3D.filter(function(x){return x.id===id;})[0];
  var nome=c?c.nome:id;
  if(!await confermaInApp('Cancellare la cartella '+nome+'? Sparisce per tutti (anche i dipendenti).'))return;
  try{
    var ref=db.collection('dati').doc('main');var doc=await ref.get();
    var cancellate=(doc.exists&&doc.data().cartelleCommesseCancellate)||[];
    if(cancellate.indexOf(id)<0)cancellate.push(id);
    window._cartelleCancellate=cancellate;
    await ref.set({cartelleCommesseCancellate:cancellate},{merge:true});
  }catch(e){mostraAvviso('❌ Errore cancellazione: '+e.message);return;}
  occhioEvento('cartella_commessa_cancellata', { commessa:nome });
  mostraAvviso('✅ Cartella cancellata');
  caricaModelli3D();
}
// Ripristina UNA cartella cancellata (2026-fix77): solo admin.
async function ripristinaCartellaCommessa(id){
  if(!utenteCorrente||utenteCorrente.ruolo!=='admin')return;
  var c=COMMESSE_3D.filter(function(x){return x.id===id;})[0];
  var nome=c?c.nome:id;
  try{
    var ref=db.collection('dati').doc('main');var doc=await ref.get();
    var cancellate=(doc.exists&&doc.data().cartelleCommesseCancellate)||[];
    cancellate=cancellate.filter(function(x){return x!==id;});
    window._cartelleCancellate=cancellate;
    await ref.set({cartelleCommesseCancellate:cancellate},{merge:true});
  }catch(e){mostraAvviso('❌ Errore: '+e.message);return;}
  occhioEvento('cartella_commessa_ripristinata', { commessa:nome });
  caricaModelli3D();
}

function apriCommessa3D(id, daIndietro){
  if((window._cartelleCancellate||[]).indexOf(id)>=0)return;
  var c=COMMESSE_3D.filter(function(x){return x.id===id;})[0]; if(!c)return;
  _commessa3dCorrente=c;
  if(!daIndietro){
    _p3dPila=[];
    // Livello "home commessa" (2026-fix86): Indietro da qui
    // chiude la pagina e torna all'elenco delle cartelle.
    _p3dSpingi(function(){ chiudiPagina3D(); });
  }
  occhioEvento('apri_commessa3d', { commessa:c.nome });
  apriPagina3D(c.nome);
  var body=document.getElementById('pagina3d-body');
  body.innerHTML=
    (c.src?'<button class="btn-primary btn-lg" style="width:100%;margin:8px 0" onclick="apriModello3D(\''+c.src+'\',\''+c.nome+'\')">🧊 3D</button>':'')
    +(c.schema?'<button class="btn-primary btn-lg" style="width:100%;margin:8px 0" onclick="mostraSchemaCommessa()">⚡ Schema</button>':'<button class="btn-primary btn-lg" style="width:100%;margin:8px 0" onclick="mostraAvviso(\'Nessuno schema caricato per questa commessa\')">⚡ Schema</button>')
    +'<button class="btn-primary btn-lg" style="width:100%;margin:8px 0" onclick="mostraModificaCommessa()">✏️ Modifica</button>'
    +'<div id="commessa3d-dettaglio" style="margin-top:10px"></div>';
}

// ── Modifica commessa: righe lavoro fuori preventivo (2026-fix76) ──
// Ogni riga: descrizione del lavoro + ore impiegate. Salvate in
// dati/main, campo modificheCommesse: { <idCommessa>: [ {id, desc,
// ore} ] } (coperto dalle regole attuali di dati/main: lettura e
// scrittura solo autenticati, nessuna nuova collezione).
// - Admin: aggiunge, modifica, cancella righe e vede il TOTALE ore.
// - Dipendenti: vedono SOLO descrizione e ore di ogni riga, in sola
//   lettura. Niente totale, niente pulsanti di gestione.
let _modificheCommesseCache = null;

function _modificheOreValore(testo){
  var v = parseFloat(String(testo == null ? '' : testo).replace(',', '.'));
  if (isNaN(v) || v < 0) return null;
  return Math.round(v * 100) / 100;
}
function _modificheOreTesto(ore){
  var v = Number(ore) || 0;
  var s = (Math.round(v * 100) / 100).toFixed(2).replace(/\.?0+$/, '');
  return s.replace('.', ',');
}
async function _modificheCarica(){
  if (_modificheCommesseCache) return _modificheCommesseCache;
  var mappa = {};
  try {
    var doc = await db.collection('dati').doc('main').get();
    if (doc.exists && doc.data().modificheCommesse) mappa = doc.data().modificheCommesse;
  } catch (e) {}
  _modificheCommesseCache = mappa;
  return mappa;
}
async function _modificheSalva(commessaId, righe){
  var mappa = Object.assign({}, _modificheCommesseCache || {});
  mappa[commessaId] = righe;
  await db.collection('dati').doc('main').set({ modificheCommesse: mappa }, { merge: true });
  _modificheCommesseCache = mappa;
}
function _modificheRighe(){
  if (!_commessa3dCorrente) return [];
  var mappa = _modificheCommesseCache || {};
  return (mappa[_commessa3dCorrente.id] || []).slice();
}

async function mostraModificaCommessa(){
  var det=document.getElementById('commessa3d-dettaglio'); if(!det||!_commessa3dCorrente)return;
  // 2026-fix83: Indietro da Modifica torna alla home commessa.
  _p3dSpingi(function(){ det.innerHTML=''; });
  det.innerHTML='<h3>Modifica · '+nmEscapaHtml(_commessa3dCorrente.nome)+'</h3><p class="subtitle">Caricamento lavori...</p>';
  await _modificheCarica();
  renderModificaCommessa();
}

function renderModificaCommessa(){
  var det=document.getElementById('commessa3d-dettaglio'); if(!det||!_commessa3dCorrente)return;
  var admin=utenteCorrente&&utenteCorrente.ruolo==='admin';
  var righe=_modificheRighe();
  var html='<h3>Modifica · '+nmEscapaHtml(_commessa3dCorrente.nome)+'</h3>'
    +'<p class="subtitle">Lavori eseguiti fuori preventivo, con le ore impiegate.</p>';
  // TOTALE ore: solo admin.
  if (admin) {
    var totale=righe.reduce(function(a,r){return a+(Number(r.ore)||0);},0);
    html+='<div style="background:#e8f5ec;border:2px solid #1b7a3e;border-radius:14px;padding:12px;margin:0 0 12px">Totale ore modifiche: <strong>'+_modificheOreTesto(totale)+' h</strong></div>';
  }
  if (!righe.length) {
    html+='<p>Nessun lavoro registrato.</p>';
  } else {
    html+=righe.map(function(r){
      var base='<div style="display:flex;gap:8px;align-items:center;background:#fff;border:1px solid #cfe0d4;border-radius:12px;padding:10px;margin:0 0 8px">'
        +'<span style="flex:1">'+nmEscapaHtml(r.desc||'')+'</span>'
        +'<strong style="white-space:nowrap">'+_modificheOreTesto(r.ore)+' h</strong>';
      if (admin) {
        base+='<button class="btn-primary" style="margin:0;padding:6px 10px" onclick="modificaRigaModifica(\''+r.id+'\')">✏️</button>'
          +'<button class="btn-danger" style="margin:0;padding:6px 10px" onclick="cancellaRigaModifica(\''+r.id+'\')">🗑️</button>';
      }
      return base+'</div>';
    }).join('');
  }
  if (admin) {
    html+='<div style="background:#fff;border:1px solid #cfe0d4;border-radius:12px;padding:10px;margin-top:10px">'
      +'<input type="text" id="mod-nuova-desc" placeholder="Descrizione del lavoro..." style="width:100%;box-sizing:border-box;margin:0 0 8px">'
      +'<div style="display:flex;gap:8px;align-items:center"><input type="text" id="mod-nuova-ore" inputmode="decimal" placeholder="Ore (es. 1,5)" style="flex:1;box-sizing:border-box;margin:0">'
      +'<button class="btn-primary" style="margin:0;white-space:nowrap" onclick="aggiungiRigaModifica()">➕ Aggiungi</button></div></div>'
      +'<div style="margin-top:14px"><p>Gestione commessa:</p>'
      +'<label class="btn-primary" style="cursor:pointer;margin:0 8px 8px 0">➕ Aggiungi 3D (GLB)<input type="file" accept=".glb" style="display:none" onchange="caricaFile3D(this)"></label>'
      +'<label class="btn-primary" style="cursor:pointer;margin:0 8px 8px 0">➕ Aggiungi schema (PDF)<input type="file" accept=".pdf" style="display:none" onchange="caricaSchemaPdf(this)"></label>'
      +(_commessa3dCorrente.src?'<button class="btn-danger" onclick="cancellaModello3D(\''+_commessa3dCorrente.id+'\')">Cancella 3D dalla lista</button>':'')
      +'</div>';
  }
  det.innerHTML=html;
}

async function aggiungiRigaModifica(){
  if(!utenteCorrente||utenteCorrente.ruolo!=='admin'||!_commessa3dCorrente)return;
  var descEl=document.getElementById('mod-nuova-desc');
  var oreEl=document.getElementById('mod-nuova-ore');
  var desc=(descEl&&descEl.value||'').trim();
  var ore=_modificheOreValore(oreEl&&oreEl.value);
  if(!desc){ mostraAvviso('❌ Scrivi la descrizione del lavoro'); return; }
  if(ore===null||ore<=0){ mostraAvviso('❌ Inserisci le ore (es. 1,5)'); return; }
  var righe=_modificheRighe();
  righe.push({ id:'m'+Date.now().toString(36), desc:desc, ore:ore });
  try{ await _modificheSalva(_commessa3dCorrente.id, righe); }
  catch(e){ mostraAvviso('❌ Errore salvataggio: '+e.message); return; }
  occhioEvento('modifica_riga_aggiunta', { commessa:_commessa3dCorrente.nome, ore:ore });
  mostraAvviso('✅ Lavoro aggiunto');
  renderModificaCommessa();
}

function modificaRigaModifica(rigaId){
  if(!utenteCorrente||utenteCorrente.ruolo!=='admin')return;
  var det=document.getElementById('commessa3d-dettaglio'); if(!det)return;
  // 2026-fix83: Indietro dalla modifica riga torna all'elenco righe.
  _p3dSpingi(function(){ renderModificaCommessa(); });
  var r=_modificheRighe().filter(function(x){return x.id===rigaId;})[0]; if(!r)return;
  det.innerHTML='<h3>Modifica riga · '+nmEscapaHtml(_commessa3dCorrente.nome)+'</h3>'
    +'<input type="text" id="mod-edit-desc" value="'+nmEscapaHtml(r.desc||'')+'" style="width:100%;box-sizing:border-box;margin:0 0 8px">'
    +'<input type="text" id="mod-edit-ore" inputmode="decimal" value="'+_modificheOreTesto(r.ore)+'" style="width:100%;box-sizing:border-box;margin:0 0 10px">'
    +'<div style="display:flex;gap:8px"><button class="btn-primary" style="flex:1;margin:0" onclick="salvaRigaModifica(\''+r.id+'\')">💾 Salva</button>'
    +'<button class="btn-danger" style="flex:1;margin:0" onclick="renderModificaCommessa()">Annulla</button></div>';
}

async function salvaRigaModifica(rigaId){
  if(!utenteCorrente||utenteCorrente.ruolo!=='admin'||!_commessa3dCorrente)return;
  var desc=(document.getElementById('mod-edit-desc')||{}).value||'';
  desc=desc.trim();
  var ore=_modificheOreValore((document.getElementById('mod-edit-ore')||{}).value);
  if(!desc){ mostraAvviso('❌ Scrivi la descrizione del lavoro'); return; }
  if(ore===null||ore<=0){ mostraAvviso('❌ Inserisci le ore (es. 1,5)'); return; }
  var righe=_modificheRighe().map(function(r){ return r.id===rigaId?{id:r.id,desc:desc,ore:ore}:r; });
  try{ await _modificheSalva(_commessa3dCorrente.id, righe); }
  catch(e){ mostraAvviso('❌ Errore salvataggio: '+e.message); return; }
  occhioEvento('modifica_riga_modificata', { commessa:_commessa3dCorrente.nome, ore:ore });
  mostraAvviso('✅ Riga aggiornata');
  renderModificaCommessa();
}

async function cancellaRigaModifica(rigaId){
  if(!utenteCorrente||utenteCorrente.ruolo!=='admin'||!_commessa3dCorrente)return;
  if(!await confermaInApp('Cancellare questa riga di lavoro?'))return;
  var righe=_modificheRighe().filter(function(r){return r.id!==rigaId;});
  try{ await _modificheSalva(_commessa3dCorrente.id, righe); }
  catch(e){ mostraAvviso('❌ Errore: '+e.message); return; }
  occhioEvento('modifica_riga_cancellata', { commessa:_commessa3dCorrente.nome });
  renderModificaCommessa();
}

function caricaFile3D(input){
  var f=input&&input.files&&input.files[0]; input.value='';
  if(!f)return;
  if(!/\.glb$/i.test(f.name)){ mostraAvviso('❌ Serve un file .glb'); return; }
  mostraAvviso('File scelto: '+f.name+' ('+Math.round(f.size/1048576*10)/10+' MB). Per pubblicarlo serve Firebase Storage attivo o il caricamento nella cartella dell\u2019app: il file NON è stato pubblicato.');
  occhioEvento('carica_3d_tentativo', { file:f.name, mb:Math.round(f.size/1048576*10)/10 });
}
function caricaSchemaPdf(input){
  var f=input&&input.files&&input.files[0]; input.value='';
  if(!f)return;
  if(!/\.pdf$/i.test(f.name)){ mostraAvviso('❌ Serve un file .pdf'); return; }
  mostraAvviso('Schema scelto: '+f.name+'. La divisione in zone viene fatta dalle pagine del PDF: per pubblicarlo serve Firebase Storage attivo o il caricamento nella cartella dell\u2019app: il file NON è stato pubblicato.');
  occhioEvento('carica_schema_tentativo', { file:f.name, mb:Math.round(f.size/1048576*10)/10 });
}

function mostraSchemaCommessa(saltaPila){
  var det=document.getElementById('commessa3d-dettaglio'); if(!det)return;
  // 2026-fix83: Indietro dallo Schema torna alla home commessa.
  if(!saltaPila) _p3dSpingi(function(){ det.innerHTML=''; });
  occhioEvento('apri_schema', { commessa:_commessa3dCorrente?_commessa3dCorrente.nome:'' });
  var motoriHtml='<div style="background:#e8f5ec;border:2px solid #1b7a3e;border-radius:14px;padding:12px;margin:0 0 12px"><strong>Motori nello schema: '+SCHEMA_CC1899_MOTORI.reduce(function(a,z){return a+z.motori.length;},0)+'</strong>'
    +SCHEMA_CC1899_MOTORI.map(function(z){return '<div style="margin-top:6px"><strong>'+z.zona+':</strong> '+z.motori.join(', ')+'</div>';}).join('')
    +'<div style="margin-top:8px">Collegamento stella/triangolo: <strong>da verificare</strong> — non è scritto nel PDF, va letto dai simboli sulle pagine di potenza.</div></div>';
  det.innerHTML='<h3>Schema · Zone</h3>'+motoriHtml
    +'<div style="display:flex;gap:8px;margin:0 0 6px"><input type="text" id="schema-cerca" placeholder="🔎 Cerca componente: es. FP1M4 o FP1B1" autocapitalize="characters" style="flex:1;box-sizing:border-box;padding:12px;border:2px solid #1b7a3e;border-radius:10px;font-size:16px" oninput="cercaComponenteSchema(\'schema-cerca\',\'schema-cerca-ris\')">'
    +'</div><div id="schema-cerca-ris" style="margin:0 0 8px"></div>'
    +SCHEMA_CC1899_ZONE.map(function(z){
    return '<button class="btn-primary btn-lg" style="width:100%;margin:6px 0" onclick="apriZonaSchema(\''+z.id+'\',\''+z.nome.replace(/'/g,"\\'")+'\','+z.pagine+')">📁 '+z.nome+' · '+z.pagine+' pagine</button>';
  }).join('')+'<div id="schema-zona-box" style="margin-top:10px"></div>';
}

// ── Ricerca componenti nello schema CC1899 (2026-fix84, proposta
// P3 approvata ed estesa da Adem) ────────────────────────────────
// Indice codici componente per pagina, estratto dal livello testo
// del PDF EDPC1379 (regola cartiglio di Adem: zona = casella sotto,
// a sinistra di "Foglio successivo"). File dati:
// schemi/cc1899/indice-componenti.json — funziona anche se le
// immagini delle pagine non sono ancora online: la ricerca trova
// comunque zona e pagina del componente e lo dichiara.
let _schemaIndice = null;
async function _schemaCaricaIndice(){
  if(_schemaIndice) return _schemaIndice;
  try{
    var r = await fetch('schemi/cc1899/indice-componenti.json');
    _schemaIndice = await r.json();
  }catch(e){ _schemaIndice = { codici:{} }; }
  return _schemaIndice;
}
function _schemaZonaNome(zid){
  var z = SCHEMA_CC1899_ZONE.filter(function(x){return x.id===zid;})[0];
  return z ? z.nome : zid.toUpperCase();
}
async function cercaComponenteSchema(inputId, risId){
  var inp = document.getElementById(inputId);
  var ris = document.getElementById(risId);
  if(!inp || !ris) return;
  var q = (inp.value||'').toUpperCase().replace(/[\s\-]/g,'');
  if(q.length < 3){ ris.innerHTML=''; return; }
  var idx = await _schemaCaricaIndice();
  if(!idx.codici || !Object.keys(idx.codici).length){
    ris.innerHTML='<p class="error">Indice componenti non disponibile.</p>'; return;
  }
  var codici = Object.keys(idx.codici).filter(function(c){ return c.indexOf(q)===0; }).sort();
  if(!codici.length){
    ris.innerHTML='<p style="background:#fff3e0;border:2px solid #e65100;border-radius:10px;padding:10px">Nessun componente trovato per <strong>'+nmEscapaHtml(q)+'</strong>.</p>';
    return;
  }
  try{ occhioEvento('cerca_componente_schema', { cerca:q }); }catch(e){}
  var html = codici.slice(0,6).map(function(c){
    var occ = idx.codici[c].slice();
    // prima le pagine della zona del componente, poi le altre zone
    occ.sort(function(a,b){
      var za = a.z.toUpperCase()===c.match(/^[A-Z]+\d/)[0] ? 0 : 1;
      var zb = b.z.toUpperCase()===c.match(/^[A-Z]+\d/)[0] ? 0 : 1;
      return za-zb || a.p-b.p;
    });
    return '<div style="background:#e8f5ec;border:2px solid #1b7a3e;border-radius:10px;padding:10px;margin:0 0 8px"><strong>'+c+'</strong> trovato in:'
      + occ.slice(0,8).map(function(o){
          return '<button class="btn-primary" style="margin:6px 6px 0 0" onclick="vaiAPaginaComponente(\''+o.z+'\','+o.p+','+o.x+','+o.y+','+o.w+','+o.h+')">'
            + o.z.toUpperCase()+' · pagina '+o.p+'</button>';
        }).join('')
      + (occ.length>8 ? '<div style="margin-top:6px">…e altre '+(occ.length-8)+' pagine</div>' : '')
      + '</div>';
  }).join('');
  ris.innerHTML = html;
}
function vaiAPaginaComponente(zonaId, pagina, x, y, w, h){
  var z = SCHEMA_CC1899_ZONE.filter(function(v){return v.id===zonaId;})[0];
  if(!z) return;
  apriZonaSchema(z.id, z.nome, z.pagine, { pagina:pagina, x:x, y:y, w:w, h:h });
  try{ occhioEvento('vai_componente_schema', { zona:zonaId, pagina:pagina }); }catch(e){}
}
function _schemaEvidenzia(zonaId, target){
  if(!target) return;
  var wrap = document.getElementById('schema-pag-'+zonaId+'-'+target.pagina);
  if(!wrap) return;
  wrap.scrollIntoView({ behavior:'smooth', block:'center' });
  var ov = document.createElement('div');
  ov.style.cssText='position:absolute;border:4px solid #e53935;background:rgba(229,57,53,.22);border-radius:6px;pointer-events:none;z-index:3'
    +'left:'+(target.x/10)+'%;top:'+(target.y/10)+'%;width:'+Math.max(target.w/10,4)+'%;height:'+Math.max(target.h/10,2.5)+'%;';
  ov.id='schema-evidenzia';
  wrap.appendChild(ov);
  var togli = function(){ var e=document.getElementById('schema-evidenzia'); if(e) e.remove(); document.removeEventListener('pointerdown', togli); };
  setTimeout(togli, 8000);
  setTimeout(function(){ document.addEventListener('pointerdown', togli); }, 300);
}

function apriZonaSchema(zonaId, zonaNome, pagine, target){
  var box=document.getElementById('schema-zona-box'); if(!box)return;
  // 2026-fix83: Indietro dalla zona torna all'elenco zone.
  _p3dSpingi(function(){ mostraSchemaCommessa(true); });
  occhioEvento('apri_zona_schema', { zona:zonaId });
  var imgs='';
  for(var i=1;i<=pagine;i++){
    var n=('0'+i).slice(-2);
    imgs+='<div id="schema-pag-'+zonaId+'-'+i+'" style="position:relative;margin:0 0 10px"><img loading="lazy" src="schemi/cc1899/'+zonaId+'/p'+n+'.jpg" alt="'+zonaNome+' pagina '+i+'" style="width:100%;display:block;border:1px solid #cfe0d4;border-radius:8px;background:#fff" onerror="this.style.display=\'none\';var a=document.getElementById(\'schema-avviso\');if(a)a.style.display=\'block\';"></div>';
  }
  box.innerHTML='<h3>'+zonaNome+'</h3><p class="subtitle">Pagine una sotto l\u2019altra: scorri per cablarla.</p>'
    +'<div style="display:flex;gap:8px;margin:0 0 6px"><input type="text" id="schema-cerca-zona" placeholder="🔎 Cerca componente: es. FP1M4 o FP1B1" autocapitalize="characters" style="flex:1;box-sizing:border-box;padding:12px;border:2px solid #1b7a3e;border-radius:10px;font-size:16px" oninput="cercaComponenteSchema(\'schema-cerca-zona\',\'schema-cerca-ris-zona\')"></div>'
    +'<div id="schema-cerca-ris-zona" style="margin:0 0 8px"></div>'
    +'<p id="schema-avviso" class="error" style="display:none">Pagine schema non ancora pubblicate nell\u2019app: vanno caricate nella cartella schemi/cc1899.</p>'+imgs;
  if(target && target.pagina){
    setTimeout(function(){ _schemaEvidenzia(zonaId, target); }, 350);
  } else {
    box.scrollIntoView({behavior:'smooth'});
  }
}
async function cancellaModello3D(id){
  if(!utenteCorrente||utenteCorrente.ruolo!=='admin')return;
  if(!await confermaInApp('Cancellare questo modello 3D dalla lista?'))return;
  try{
    var ref=db.collection('dati').doc('main');var doc=await ref.get();
    var nascosti=(doc.exists&&doc.data().modelli3dNascosti)||[];
    if(nascosti.indexOf(id)<0)nascosti.push(id);
    await ref.set({modelli3dNascosti:nascosti},{merge:true});
  }catch(e){mostraAvviso('❌ Errore cancellazione: '+e.message);return;}
  caricaModelli3D();
}
async function ruotaSchermo3D(){
  // 2026-fix82: Orizzontale = rotazione VERA del telefono (scelta di
  // Adem): fullscreen vero sul viewer + blocco orizzontale. Il toast
  // di sistema Android che compare è accettato. La rotazione CSS di
  // fix80 è stata tolta: invertiva i comandi touch.
  // Errori e rifiuti (lock non disponibile, es. iPhone Safari) vengono
  // ignorati in silenzio: MAI alert o dialoghi dell'app, nemmeno nel
  // percorso di uscita (vecchio bug: alert "Gira il telefono...").
  var rot=document.getElementById('viewer3d-rot');
  if(!rot)return;
  var inFs=document.fullscreenElement||document.webkitFullscreenElement;
  try{ if(typeof occhioEvento==='function')occhioEvento('ruota_3d',{orizzontale:!inFs}); }catch(e){}
  if(inFs){
    try{ if(screen.orientation&&screen.orientation.unlock)screen.orientation.unlock(); }catch(e){}
    try{ if(document.exitFullscreen)await document.exitFullscreen(); else if(document.webkitExitFullscreen)document.webkitExitFullscreen(); }catch(e){}
    _viewer3dLayout();
    return;
  }
  try{
    if(rot.requestFullscreen){ var p=rot.requestFullscreen(); if(p&&p.catch)p.catch(function(){}); await p; }
    else if(rot.webkitRequestFullscreen){ rot.webkitRequestFullscreen(); }
  }catch(e){}
  try{
    if(screen.orientation&&screen.orientation.lock)await screen.orientation.lock('landscape');
  }catch(e){}
  _viewer3dLayout();
}

// Ripristina a scelta (2026-fix76): rimette visibile UN solo modello.
async function ripristinaModello3D(id){
  if(!utenteCorrente||utenteCorrente.ruolo!=='admin')return;
  try{
    var ref=db.collection('dati').doc('main');var doc=await ref.get();
    var nascosti=(doc.exists&&doc.data().modelli3dNascosti)||[];
    nascosti=nascosti.filter(function(x){return x!==id;});
    window._modelli3dNascosti=nascosti;
    await ref.set({modelli3dNascosti:nascosti},{merge:true});
  }catch(e){mostraAvviso('❌ Errore: '+e.message);return;}
  occhioEvento('ripristina_3d', { modello:id });
  caricaModelli3D();
}
