# mec-roy2026 — MEC-ROY srls, gestione lavoro

App web (GitHub Pages + Firebase Firestore) per registrazione ore,
richieste, dipendenti, commesse, calendario e "Numeri Mancanti"
(stampa numeri/etichette). La sezione **Numeri Mancanti resta aperta
senza login** per decisione aziendale; tutto il resto richiede
l'accesso.

## Un solo logo apertura (2026-fix54)

Rimossa splash interna: resta solo logo di sistema, icona Home grande.
Cache `mecroy-cache-v63-fix54`.

## Icona massima e apertura 2,5s (2026-fix53)

Logo fino al bordo icona Home; apertura app installata con cerchio
bianco visibile 2,5 secondi. Cache `mecroy-cache-v62-fix53`.

## Logo icona più grande (2026-fix52)

Logo più grande nel cerchio bianco, Home e apertura.
Cache `mecroy-cache-v61-fix52`.

## Icona cerchio bianco (2026-fix51)

Icona Home e apertura: cerchio bianco con logo glossy al centro,
niente contorno verde. Cache `mecroy-cache-v60-fix51`.

## Pulsante Installa app corretto (2026-fix50)

Corretto `prompt.prompt()` nel pulsante Installa app e manifest con
versione per evitare cache vecchia. Cache `mecroy-cache-v59-fix50`.

## Icone installazione glossy (2026-fix49)

Manifest con icone PNG glossy 192/512 incorporate, oltre all'icona
SVG, per installazione Chrome/Android. Cache `mecroy-cache-v58-fix49`.

## Benvenuto forzato sopra foto (2026-fix48)

Stile Benvenuto anche nel CSS critico inline, così non resta il verde
pieno se style.css è ancora in cache. Cache `mecroy-cache-v57-fix48`.

## Benvenuto su foto aziendale (2026-fix47)

La schermata Benvenuto usa lo stesso sfondo foto scorrevole di login
e app, con velo verde verso il basso; foto utente e nome restano al
centro. Cache `mecroy-cache-v56-fix47`.

## Icona apertura glossy (2026-fix46)

Manifest con sola icona glossy verde, senza fallback PNG vecchio.
Cache `mecroy-cache-v55-fix46`.

## Accesso senza scritta connessione (2026-fix45)

Durante il login non compare più «Connessione in corso» sotto Numeri
Mancanti: il pulsante Entra mostra «Accesso…» e si disattiva fino a
fine controllo. Cache `mecroy-cache-v54-fix45`.

## Logo glossy ovunque (2026-fix44)

Logo glossy approvato da Adem nel login senza cornice e piu piccolo,
nell'header admin/dipendente, nelle finestre, in export/PDF, nelle
notifiche e nelle icone app/apertura verde. Cache
`mecroy-cache-v53-fix44`.

## Titoli commesse leggibili (2026-fix43)

Corretto bianco su bianco in Aggiungi/Analizza Commessa. Cache `mecroy-cache-v52-fix43`.

## Sfondo foto dentro app (2026-fix42)

Foto aziendali scorrevoli ogni 4 secondi dietro tutta l'app, senza quadrato bianco, misure invariate e bottoni/caselle in bianco pulito. Cache `mecroy-cache-v51-fix42`.

## Login ridotto del 15% (2026-fix41)

Schermata login ridotta del 15%, piu stretta ai lati e scritta "Cablaggio impianti industriali" spostata piu in alto per non restare coperta dalla freccia indietro del telefono. Cache `mecroy-cache-v50-fix41`.

## Nuovo login e regola ore a mezz'ore (2026-fix40)

Login approvato da Adem: foto aziendali a tutto schermo in ordine
mischiato, cambio ogni 4 secondi, foto pulita in alto e verde verso
il basso; logo piu' grande in badge bianco, campi Username/Password
piu' grandi, Ricordami a sinistra e Impronta piccola a destra,
Entra verde stretto e centrato, spazio prima di Numeri Mancanti
bianco con cornice verde spessa, Installa app e scritta in fondo
"Cablaggio impianti industriali".

Regola ore: senza flag Straordinario contano solo le fasce normali
08:00-12:00 e 13:00-17:00 (08:00-12:01 e 13:00-17:01 = 4 ore).
Con flag Straordinario contano solo mezz'ore intere con tolleranza
di 3 minuti: da 27 minuti oltre l'orario normale conta mezz'ora
(13:00-17:26 = 4 ore; 13:00-17:27 = 4,5 ore). La regola e'
centralizzata in `calcolaOreLavoro`/`oreRegistrazione` e vale per
salvataggio dipendente, inserimento manuale admin, modifica,
Recupero Ore approvato, calendario, totali, export e backup.
Cache-busting `?v=2026-fix40`, cache service worker
`mecroy-cache-v49-fix40`.

## Solo logo sistema Android (2026-fix39)

Adem ha confermato di togliere la splash interna quadrata: rimossi
completamente DOM, CSS e JS splash su tutti i dispositivi. Resta solo
il primo logo di sistema Android/Chrome in app installata; iPhone e
browser aprono direttamente login/app. Manifest con icona quadrata
`images/logo-512.png`, purpose `any`, nessuna icona `maskable`.
Cache-busting `?v=2026-fix39`, cache service worker
`mecroy-cache-v48-fix39`.

## Controllo completo e logo quadrato (2026-fix38)

Audit statico completo admin/dipendente (sintassi, handler, id,
traduzioni, dialoghi nativi, riferimenti locali, funzioni duplicate):
nessun handler o id mancante reale, nessuna chiave traduzione mancante,
nessun dialogo nativo. Corretti messaggi di errore non escapati in
innerHTML. Splash: rimossa icona maskable rotonda dal manifest, resta
icona quadrata `any`; splash interna solo logo in quadrato bianco su
#00695C, niente scritte, circa 3 secondi totali all'apertura fredda.
Android puo' conservare vecchia splash nativa finche' app non viene
disinstallata e reinstallata da Chrome. Cache-busting `?v=2026-fix38`,
cache service worker `mecroy-cache-v47-fix38`.

## Splash circa 3 secondi (2026-fix37)

Adem ha approvato circa 3 secondi totali anche con splash interna:
ripristinata identica alla nativa Android/Chrome (sfondo #00695C, solo
logo in cerchio bianco, niente scritte, stessa posizione centrata).
Su Android in app installata dura 2500ms dopo il caricamento pagina
(totale circa 3 secondi con la nativa); su iPhone e browser 3000ms.
Solo apertura fredda (sessionStorage): niente a refresh interno,
reload o back/forward. Cache-busting `?v=2026-fix37`, cache service
worker `mecroy-cache-v46-fix37`.

## Niente splash interna (2026-fix36)

Rimossa completamente la splash interna (DOM, CSS e JS) su tutti i
dispositivi: Adem vedeva ancora due loghi in sequenza. Resta solo la
splash nativa Android/Chrome in app installata, che il codice web non
puo' eliminare; su iPhone e browser si apre direttamente login/app.
Cache-busting `?v=2026-fix36`, cache service worker
`mecroy-cache-v45-fix36`.

## Splash prolungata circa 2 secondi (2026-fix35)

Adem ha chiesto piu' tempo: la splash spariva troppo velocemente. La
durata della splash nativa Android/Chrome non e' controllabile dal
codice web, quindi su Android in app installata la splash interna
identica alla nativa (sfondo #00695C, solo logo in cerchio bianco
centrato 192px, niente scritte) viene ripristinata per 1600ms dopo il
caricamento pagina, prolungando il totale a circa 2 secondi senza
cambio di tipo, dimensione o posizione. Su iPhone e browser la splash
interna dura 2000ms. Solo apertura fredda (sessionStorage): niente a
refresh interno, reload o back/forward. Cache-busting `?v=2026-fix35`,
cache service worker `mecroy-cache-v44-fix35`.

## Splash unica (2026-fix34)

Una sola splash visibile, mai due tipi in sequenza. Su Android in app
installata Android/Chrome mostra gia' la sua splash nativa (solo logo
tondo su #00695C, senza scritte) prima che la pagina si carichi e il
codice web non puo' eliminarla: li' la splash interna non viene piu'
mostrata e resta solo quella nativa. Su iPhone e browser, dove la
nativa non c'e', compare solo la nostra per circa 1 secondo, identica
alla nativa: sfondo #00695C, solo logo in cerchio bianco centrato da
192px, niente scritte, rimozione secca senza dissolvenza. Cache-busting
`?v=2026-fix34`, cache service worker `mecroy-cache-v43-fix34`.

## Logo unico splash (2026-fix33)

Corretto il doppio logo all'apertura: prima Android/Chrome mostrava la
splash nativa con icona ritagliata tonda, poi la splash interna
rettangolare fix32. Ora icone maskable vere (logo centrato in cerchio
bianco con margine di sicurezza su sfondo #00695C, SVG scalabile, logo nel cerchio sicuro) e
splash interna identica alla nativa: sfondo #00695C pieno, logo in
cerchio bianco, niente scheda rettangolare, circa 1 secondo totale.
Per aggiornare anche icona/splash nativa Android puo' servire
disinstallare e reinstallare l'app da Chrome. Cache-busting
`?v=2026-fix33`, cache service worker `mecroy-cache-v42-fix33`.

## Splash logo apertura (2026-fix32)

All'apertura fredda dell'app compare per 1 secondo una schermata pulita
con logo MEC-ROY grande al centro e scritta "MEC-ROY srls", poi login o
app gia' caricati sotto. Solo prima apertura della sessione
(sessionStorage): niente splash a refresh interno, reload o
back/forward, e il caricamento sotto non viene bloccato. Cache-busting
`?v=2026-fix32`, cache service worker `mecroy-cache-v41-fix32`.

## Refresh senza ritorno al login (2026-fix31)

Corretto il ritorno alla schermata di login al refresh con Ricordami
attivo: niente piu' `setPersistence` all'avvio/durante il ripristino
(race col restore della sessione salvata), un evento Auth nullo
transitorio all'avvio non cancella piu' cache e hint di sessione ma
viene ricontrollato per qualche secondo, il login non ricompare
durante un ripristino lento e il ritorno da Numeri Mancanti riprova
l'ingresso se un ripristino e' gia' in corso. Logout esplicito e
sessione davvero scaduta portano comunque al login; impronta e
Numeri Mancanti pubblico invariati. Cache-busting `?v=2026-fix31`,
cache service worker `mecroy-cache-v40-fix31`.

## Ho stampato sopra Condividi (2026-fix30)

Nel popup cartella Numeri Mancanti, per tutte le categorie, il pulsante
"Ho stampato" è ora sopra "Condividi". Cache-busting `?v=2026-fix30`,
cache service worker `mecroy-cache-v39-fix30`.

## Condividi e Ho stampato per tutti (2026-fix29)

In Numeri Mancanti, "Condividi" e "Ho stampato" sono ora visibili e
funzionanti per tutti in tutte le cartelle, anche senza login, inclusi
"Condividi / Stampa Commessa" e "Ho stampato tutto" nella schermata
cartelle. Restano protette le altre azioni: duplica/modifica/cancella
numero e cancellazione commessa solo admin loggato. Cache-busting
`?v=2026-fix29`, cache service worker `mecroy-cache-v38-fix29`.

## Tab admin complete e azioni Numeri Mancanti (2026-fix28)

Corrette insieme due sparizioni collegate al ritorno da Numeri Mancanti
aperto dal login: (1) Condividi/Ho stampato admin ricordato, con verifica
profilo Auth senza entrare nella main; (2) GESTIONE e OPERATIVITA, i cui
pulsanti interni restavano nascosti e lasciavano solo Calendario/Numeri
Mancanti. Ora le tab per ruolo vengono ripristinate a ogni ingresso e
cambio tab: admin sempre tab complete, dipendente senza GESTIONE/
OPERATIVITA, Numeri Mancanti pubblico invariato. Cache-busting
`?v=2026-fix28`, cache service worker `mecroy-cache-v37-fix28`.

## Condividi e Ho stampato admin ricordato (2026-fix27)

Aprendo Numeri Mancanti dalla schermata di login con sessione admin
ricordata, ora il profilo Firebase Auth viene verificato senza entrare
nella main: Condividi, Ho stampato e azioni righe ricompaiono in tutte
le cartelle. Numeri Mancanti resta pubblico senza login; dipendente e
visitatore senza login restano senza azioni admin. Cache-busting
`?v=2026-fix27`, cache service worker `mecroy-cache-v36-fix27`.

## Numeri Mancanti solo TXT e Solo Nuovi (2026-fix26)

Nel popup cartella Numeri Mancanti sono stati rimossi i pulsanti
"Scarica CSV" e "Copia tabella". Restano "Scarica .TXT" e
"Solo Nuovi" affiancati, con "Condividi" e "Ho stampato"
invariati. Cache-busting `?v=2026-fix26`, cache service worker
`mecroy-cache-v35-fix26`.

## Login box impronta meta (2026-fix25)

Nel login, il box "Attiva accesso con impronta" e circa meta
rispetto a fix24: piu stretto, basso e centrato, ma ancora
leggibile e toccabile. Logo doppio, Entra stretto, Numeri
Mancanti e foto restano invariati. Cache-busting
`?v=2026-fix25`, cache service worker `mecroy-cache-v34-fix25`.

## Login logo doppio e pulsanti compatti (2026-fix24)

Nel login, logo ingrandito il doppio su telefono (156x114 px),
box "Attiva accesso con impronta" rimpicciolito e pulsante
"Entra" piu stretto e centrato, senza barra verde lunga.
Numeri Mancanti con cornice verde e foto abbassata restano
invariati. Cache-busting `?v=2026-fix24`, cache service worker
`mecroy-cache-v33-fix24`.

## Login foto abbassata senza OPPURE (2026-fix23)

Nel login, le immagini slideshow sono abbassate ancora rispetto
al pulsante Numeri Mancanti e la parola "OPPURE" con il suo
separatore e stata rimossa. Cornice verde e scritta in grassetto
di Numeri Mancanti restano invariate. Cache-busting
`?v=2026-fix23`, cache service worker `mecroy-cache-v32-fix23`.

## Login Numeri Mancanti visibile (2026-fix22)

Nel login, la foto slideshow e distaccata di piu dal pulsante
Numeri Mancanti. Il pulsante ha cornice verde spessa e scritta
in grassetto ben visibile, anche in tema scuro. Cache-busting
`?v=2026-fix22`, cache service worker `mecroy-cache-v31-fix22`.

## Foto azienda login (2026-fix21)

Nel login, sotto i pulsanti, slideshow con 8 foto aziendali scelte
da Adem, solo immagini senza logo ne scritte sopra. Ordine
mischiato casualmente a ogni apertura, cambio ogni 4 secondi con
dissolvenza (costante `LOGIN_FOTO_SLIDE_MS` in `index.html` per
modificare il tempo). Foto ottimizzate e caricate in modo asincrono
in `login-foto.js`, senza bloccare il login. Cache-busting `?v=2026-fix21`, cache service
worker `mecroy-cache-v30-fix21`.

## Intestazione tabella ore simmetrica (2026-fix20)

Nel PDF "Esporta tabella ore", logo e scritta "MEC-ROY srls"
sono ulteriormente ridotti e il blocco sinistro ha stessa
larghezza e altezza minima del blocco studio Elena Roberti a
destra, con mese centrato. Cache-busting `?v=2026-fix20`, cache
service worker `mecroy-cache-v29-fix20`.

## Scritta azienda colore logo (2026-fix19)

Nel PDF "Esporta tabella ore", la scritta "MEC-ROY srls" sotto
il logo usa lo stesso verde vivo del logo (`#22b14c`, campionato
dal file logo) ed è più vicina al logo, con spazio verticale
ridotto. Cache-busting `?v=2026-fix19`, cache service worker
`mecroy-cache-v28-fix19`.

## Scritta azienda sotto logo tabella ore (2026-fix18)

Nel PDF "Esporta tabella ore", sotto il logo in alto a sinistra,
leggermente ridotto rispetto a fix17 per equilibrio intestazione,
compare la scritta verde "MEC-ROY srls", chiara ed
elegante, proporzionata al logo e senza spingere la tabella fuori
pagina A4 orizzontale. Cache-busting `?v=2026-fix18`, cache
service worker `mecroy-cache-v27-fix18`.

## Logo grande in Esporta tabella ore (2026-fix17)

Nel PDF "Esporta tabella ore" il logo MEC-ROY in alto a sinistra
è ingrandito parecchio con una misura dedicata all'export
(250 px nel contenitore di stampa, circa 44 mm in A4 orizzontale),
senza ereditare l'altezza piccola dell'header telefono e senza
spingere la tabella fuori pagina. Cache-busting `?v=2026-fix17`,
cache service worker `mecroy-cache-v26-fix17`.

## Vero backup ZIP (2026-fix16)

"Scarica Backup" (solo admin) genera uno ZIP vero con quattro
opzioni: backup completo ripristinabile (JSON per collezioni:
utenti senza password/token, registrazioni, richieste, commesse,
aziende, notifiche, Numeri Mancanti e metadati dati/main, più
cartelle leggibili Dipendenti con ore per mese e Commesse divise);
solo dipendente scelto (sua cartella con profilo senza segreti,
ore per mese, richieste e JSON); solo commessa scelta; tutte le
commesse divise un file per commessa. Foto profilo incluse come
file separati quando presenti; password e token FCM mai inclusi.
Nessun ripristino automatico: JSON strutturato e README nello ZIP
per un futuro ripristino controllato. Cache-busting
`?v=2026-fix16`, cache service worker `mecroy-cache-v25-fix16`.

## Esporta tabella ore (2026-fix15)

Il pulsante PDF è rinominato "Esporta tabella ore": tabella con
nomi dipendenti, legenda in alto (Lavorato, F Ferie, P Permessi,
M Malattia, stella Straordinari, A Assente), colori/lettere nei
giorni e nessuna colonna o riga di totale ore. Rimosso il
pulsante "Esporta Ore Mese (Excel)". Cache-busting
`?v=2026-fix15`, cache service worker `mecroy-cache-v24-fix15`.

## Coda offline evidenziata (2026-fix14)

In Registra Ore, "Registrazioni di oggi" mostra insieme le ore
salvate sul server (badge verde "Salvata") e quelle ancora in coda
offline sul telefono, evidenziate giallo/arancio con badge
"In attesa di rete — non ancora salvata", Riprova ora e cancella
dalla coda. Quando l'invio riesce la riga diventa salvata senza
doppioni. Anche il Recupero Ore in coda è evidenziato in
"Le Mie Richieste". Pannello coda ridotto a riepilogo per non
duplicare le righe. Cache-busting `?v=2026-fix14`, cache service
worker `mecroy-cache-v23-fix14`.

## Coda offline registrazioni (2026-fix13)

Se Registra Ore o Recupero Ore non hanno rete, la registrazione viene
salvata sul telefono (memoria locale per username, senza password o
token) e inviata automaticamente al ritorno della rete, alla
riapertura dell'app, al ritorno in primo piano e con retry periodico
mentre l'app è aperta. Indicatore in Registra Ore con elenco,
Riprova ora e cancellazione dalla coda. Id client deterministico e
controllo sovrapposizioni evitano doppioni. Android/Chrome può usare
Background Sync per risvegliare l'app; iPhone invia a riapertura o
ritorno online. Cache-busting `?v=2026-fix13`, cache service worker
`mecroy-cache-v22-fix13`.

## Pulsante migrazione rimosso (2026-fix12)

Rimosso dall'interfaccia il pulsante una tantum di migrazione dati
(statico e iniettato dinamicamente), ormai non più necessario e a
rischio tocco accidentale. La funzione resta nel codice come riserva
nascosta, senza alcun pulsante visibile. Cache-busting
`?v=2026-fix12`, cache service worker `mecroy-cache-v21-fix12`.

## Commesse ore: formato PRIMO-A-SECONDO (2026-fix11)

Creazione e modifica nome commessa ore usano due caselle con `-A-`
fisso in mezzo, come Numeri Mancanti: si scrive in minuscolo e
l'app converte subito in maiuscolo, con anteprima del codice
completo. Viene salvato sempre `PRIMO-A-SECONDO` maiuscolo e i
doppioni sono bloccati anche con maiuscole/minuscole diverse.
Rinominare una commessa aggiorna solo il nome: le registrazioni
restano collegate tramite `commessa_id`, senza perdere ore.
Commesse vecchie fuori formato (es. `Union14 srls`) non vengono
migrate automaticamente: in modifica si possono salvare solo in
maiuscolo lasciando vuota la seconda casella, oppure convertirle
compilandola. I doppioni storici con case diverso restano finché
non viene decisa un'unione manuale.

## Sicurezza: passaggio a Firebase Authentication

Prima le regole Firestore erano completamente pubbliche
(`allow read, write: if true`) e le password degli utenti stavano in
Firestore (hash SHA-256 o testo in chiaro). Ora:

- Il login usa **Firebase Authentication** (Email/Password), ma
  l'interfaccia chiede sempre il **nome utente** di sempre. Il nome
  utente viene convertito in un'email sintetica su dominio riservato:
  es. `Mario.Rossi` → `mario.rossi@mec-roy.example.com`
  (normalizzazione: minuscole, accenti rimossi, caratteri non validi
  sostituiti da `-`). Nel profilo Firestore (`utenti/<username>`)
  vengono salvati `authUid` e `authEmail`; **la password non viene
  più salvata in Firestore**.
- **Migrazione graduale automatica**: al primo login con il nuovo
  codice, se l'account Auth non esiste ancora, l'app verifica la
  vecchia password in Firestore e, se corretta, crea l'account
  Firebase Auth con quella password e rimuove il campo `password`
  dal profilo. Se la vecchia password è più corta di 6 caratteri
  (minimo Firebase), l'utente sceglie una nuova password in una
  finestra dedicata.
- Nuovi dipendenti: l'admin li crea dal pannello Dipendenti; l'app
  crea l'account Auth con un'istanza secondaria di Firebase (l'admin
  non viene sloggato) e salva solo il profilo. Password minima 6
  caratteri. Nomi utente nuovi: solo lettere, numeri, `.` `_` `-`
  (2–40 caratteri), perché diventano l'email sintetica di accesso.
- Cambio password: ogni utente può cambiare la propria (icona
  chiave) inserendo la password attuale (riauthentication Firebase).
  L'admin **non** può cambiare la password Auth di un altro utente
  dall'app: o la cambia l'utente stesso, o si reimposta dalla
  console Firebase. Per un utente non ancora migrato, invece,
  l'admin può impostare una nuova password dal pannello Dipendenti:
  questo crea subito il suo account Auth.
- Rimossa la password admin predefinita di riserva dal codice.
  Rimossa la password in chiaro salvata in `localStorage`
  ("Ricordami"): ora "Ricordami" usa la persistenza di Firebase Auth
  (sessione mantenuta sul dispositivo) e in locale resta solo il
  nome utente. Senza "Ricordami" la sessione dura solo la scheda.
- **Impronta (WebAuthn)**: non usa più la password salvata.
  L'impronta sblocca una sessione Firebase Auth già presente sul
  dispositivo (quindi richiede "Ricordami" attivo). Dopo un logout
  esplicito serve di nuovo la password una volta; poi l'impronta
  torna a funzionare. Nota: la verifica WebAuthn avviene solo sul
  dispositivo, senza verifica lato server.
- Campi password con `type="password"` e autocomplete appropriato.
- Lista Numeri Mancanti protetta da XSS (escape di codice/id
  commessa, niente interpolazione in `onclick`).
- Cancellazione commessa in Numeri Mancanti: conferma identità con
  riautenticazione Firebase Auth dell'admin loggato.
- I dati dell'app si caricano solo dopo il login (prima venivano
  letti tutti da sloggati, inclusi gli utenti).

## Passi manuali in console Firebase (ordine importante!)

Progetto: **mec-roy-2026** — https://console.firebase.google.com

1. **Prima di pubblicare il nuovo codice**: Authentication →
   "Inizia" (se richiesto) → scheda *Sign-in method* → abilita
   **Email/Password** e salva. (Se il codice venisse pubblicato
   prima, l'app entra temporaneamente con la vecchia password e
   mostra un avviso, ma la migrazione non avviene.)
2. **Pubblica il nuovo codice** su GitHub (GitHub Pages si aggiorna
   da solo). Le regole Firestore restano per ora quelle vecchie.
3. **Migrazione utenti**: ogni collega (admin incluso) deve fare
   almeno un login con nome utente e password di sempre. Al primo
   login l'account viene migrato automaticamente. Chi ha una
   password più corta di 6 caratteri ne sceglie una nuova.
   Nel pannello Dipendenti, la colonna accesso mostra
   "🔐 Firebase" per i migrati e "⚠️ Da migrare" per gli altri.
4. **Verifica**: console Firebase → Authentication → Utenti:
   devono esserci tutti i colleghi (email `...@mec-roy.example.com`).
   Controlla anche che nessun profilo in Firestore → `utenti` abbia
   ancora il campo `password`.
5. **Solo ora pubblica le regole chiuse**: Firestore Database →
   Regole → incolla il contenuto di `firestore.rules` → Pubblica.
   Da questo momento solo gli utenti autenticati accedono ai dati;
   `numeri_mancanti_commesse` resta pubblica in lettura/creazione/
   aggiornamento (cancellazione solo da autenticati).
   ⚠️ Chi non ha fatto il login di migrazione prima di questo passo
   resterà fuori: andrà creato a mano in Authentication → Utenti
   con email `<nome-utente-normalizzato>@mec-roy.example.com` e una
   password da comunicargli, oppure andranno riaperte
   temporaneamente le regole per fargli fare il primo login.
6. **Pulizia consigliata**: in Firestore, documento `dati/main`,
   elimina eventuali vecchi campi array `utenti`, `registrazioni`,
   `richieste`, `notifiche` se ancora presenti (l'app li rimuove da
   sola al primo salvataggio se la vecchia migrazione dati risulta
   fatta). Contenevano anche le vecchie password.
7. Consigliato: cambia le password che erano in chiaro o deboli,
   perché finché le regole erano pubbliche chiunque poteva leggerle.
   In particolare la password admin.

## Limiti residui noti

- **Ruoli**: admin/dipendente sono ancora basati sul campo `ruolo`
  del profilo Firestore, non su custom claims Firebase. Un utente
  autenticato tecnicamente potrebbe modificare il proprio profilo
  via API e promuoversi admin. Per chiuderlo servono custom claims
  (Cloud Function / Admin SDK) e regole che li controllano.
- **Dati condivisi tra autenticati**: le regole consentono a ogni
  utente autenticato di leggere/scrivere le collezioni di lavoro
  (l'app carica tutti i dati per calendario, select, ecc.). Non c'è
  isolamento per singolo dipendente a livello di regole.
- **Numeri Mancanti pubblico**: chiunque abbia il link può vedere,
  creare e modificare commesse/numeri (decisione aziendale). Non
  può però cancellare commesse né accedere agli altri dati, una
  volta pubblicate le regole chiuse.
- **Eliminazione dipendente**: dall'app si eliminano profilo e
  dati, ma l'account Firebase Auth va eliminato a mano in console
  (Authentication → Utenti), perché dal browser non si può
  cancellare l'account di un altro utente.
- **Nome utente non modificabile**: è collegato a email sintetica,
  documento profilo e riferimenti (ore, richieste). Per cambiarlo
  serve creare un nuovo utente.
- **Password dimenticata**: le email sintetiche non ricevono posta,
  quindi il recupero via email non funziona. L'admin reimposta la
  password dalla console Firebase (Authentication → Utenti →
  menu dell'utente) oppure, se l'utente non è ancora migrato, dal
  pannello Dipendenti.
- La configurazione Firebase nel codice (`apiKey` ecc.) non è un
  segreto: la protezione vera sono Authentication + regole
  Firestore. Valutare in futuro anche Firebase App Check.

## Velocità di caricamento (2026-perf1)

- La schermata di login si disegna subito con CSS critico inline:
  non aspetta più JavaScript, Firebase Auth, style.css o Font Awesome
  (caricati in modo asincrono/`defer`).
- JSZip, jsPDF, html2canvas, Firebase Messaging e `logo.js` (logo
  base64 per i PDF) non vengono scaricati all'apertura: li carica
  `caricaLibreriaLazy()` in `script.js` alla prima funzione che li
  richiede (export PDF, backup ZIP, stampa Numeri Mancanti,
  notifiche dopo il login). In caso di errore di rete compare un
  messaggio chiaro e il pulsante si può riprovare.
- Chi ha "Ricordami" attivo vede un breve "Caricamento…" invece del
  login che lampeggia prima dell'ingresso automatico.
- Cache-busting aggiornato a `?v=2026-compact1` (vedi sotto).

## Grafica responsive compatta (2026-compact1)

- Su telefono il layout resta vicino all'originale e compatto:
  header in una riga bassa con controlli icona da 36px (la select
  azienda, se presente, va su una seconda riga bassa), logout
  sottile, tab in griglia densa a 3 colonne basse, tutte visibili
  senza scorrere tanto per scendere.
- Pulsanti azione compatti (36-40px), paddings ridotti, input a
  16px (niente zoom automatico su iPhone), testi leggibili.
- Niente elementi fuori schermo o sovrapposti da 320px in su; le
  tabelle scorrono orizzontalmente solo dentro il loro contenitore,
  la pagina non scorre mai di lato.
- Modali dentro lo schermo con chiusura 38x38; Numeri Mancanti con
  commesse 2 colonne e cartelle 3 colonne.
- Desktop quasi invariato; supporto RTL per l'arabo.
- Cache-busting `?v=2026-compact1`, cache service worker
  `mecroy-cache-v6-compact`.

## Correzione calendario e grafica piccola (2026-fix1)
- Calendario: match registrazioni/dipendente robusto a maiuscole, spazi, accenti e formati data diversi; le ore con `richiesta_id` non vengono più escluse se sono le uniche del giorno (deduplicati solo i doppioni veri); eventuali registrazioni legacy in `dati/main` vengono unite a quelle in collezione; totale mese coerente con le celle.
- `salvaDati` non cancella più gli array legacy di registrazioni/richieste/notifiche (backup), solo quello utenti con le vecchie password.
- Grafica mobile più piccola, vicino all'originale; colonna nome dipendente fissa nel calendario, apertura sulla settimana corrente, filtri che aggiornano subito.

## Telefono piccolo e bello (2026-small1)
- Tutte le schermate mobile compattate e rifinite: schede con bordi/ombre leggere, tab e selettore vista a pillola verde petrolio, titoli/etichette/input/pulsanti ridotti, form a due colonne, filtri Calendario in griglia 2x2 con etichette inline, totale mese su una riga. Poco scroll, niente overflow da 320px.

## Numeri Mancanti compatto + vista dipendente (2026-nm1)
- Lista commesse: card basse e dense a 2 colonne, codice su una riga, cestino come piccola icona discreta (niente fascia rossa), pulsante Crea Nuova Commessa compatto; dettaglio cartelle, popup numeri e modale crea commessa compatti e coerenti col resto.
- Vista dipendente rifinita: Registra Ore e Richiedi con campi affiancati dove sensato, textarea e pulsanti compatti, poco scroll da telefono.

## Installa app + notifiche affidabili (2026-inst1)
- Pulsante "Installa app" al login e nell'header (solo se installabile; su iPhone istruzioni Condividi → Aggiungi alla schermata Home; nascosto se già installata).
- Service worker cache registrato sempre (serve per installazione/offline).
- FCM: service worker messaging con scope dedicato (prima condivideva lo scope con quello cache e le push a app chiusa arrivavano a intermittenza), token salvato in `token_fcm` + `tokens_fcm` (più dispositivi), notifiche mostrate anche ad app aperta (onMessage + avviso in-app), pulsante "Attiva notifiche" se il permesso manca.
- Le push restano inviate dalle Cloud Function esistenti tramite `richieste_trigger` / `notifiche_manuali_trigger` (trigger richieste saltati nel weekend).

## Ricordami, notifiche e installa (2026-fix1)
- "Ricordami": persistenza LOCAL riaffermata all'avvio e al ripristino; il ripristino sessione non fa più signOut su profilo non letto/errori transitori (rete debole all'avvio distruggeva la sessione ricordata), riprova fino a 3 volte e al ritorno della rete; ritorno da Numeri Mancanti al login ritenta il ripristino. Logout con Ricordami attivo chiede conferma (chiudere l'app senza Logout rientra senza password).
- "Attiva notifiche": permesso chiesto subito nel click (niente prompt automatico senza gesto dopo il login), feedback chiaro a ogni esito (attive/bloccate/permesso negato/non supportate/iPhone da installare/errore con codice), pulsante con stato di attesa.
- "Installa app": nascosto se app già installata/standalone (display-mode, navigator.standalone, getInstalledRelatedApps, flag locale; beforeinstallprompt azzera il flag se disinstallata); tocco senza prompt disponibile mostra istruzioni, mai silenzio.

## Attiva notifiche mai appeso (2026-fix2)
- Timeout su ogni passo dell'attivazione notifiche (permesso, caricamento messaging, registrazione service worker FCM, getToken, salvataggio token) con scadenza totale ~18s: mai più pulsante fermo su "Attivazione..." (in PWA Chrome può nascondere il prompt permesso e la promise non si risolveva).
- Messaggio chiaro col passo bloccato e pulsante "Riprova notifiche" sempre cliccabile; cache messaging azzerata dopo un timeout così il riprova riparte da capo.
- Pulsante visibile finché permesso concesso E token salvato (flag locale): se il token fallisce si può riprovare.

## Diagnostica notifiche (2026-fix4)
- Pulsante admin "Diagnostica" accanto ad "Attiva notifiche": mostra versione app, telefono (Android/iPhone), app installata o browser, permesso, token salvato sì/no (mai il token intero), service worker registrati con scope/stato e ultimo errore con passo e codice esatto.
- Ogni fallimento di attivazione viene salvato sul telefono e mostrato con passo/codice/messaggio; pulsante "Prova notifica su questo telefono" (notifica locale) per distinguere permesso/SW da FCM/Cloud Function.
- getToken aspetta che il service worker FCM sia attivo; salvataggio token con fallback creazione profilo in merge se il documento manca (permission-denied resta visibile: controllare campo password residuo/username nel profilo).
- Controllo aggiornamenti service worker cache all'avvio con avviso "nuova versione, tocca per ricaricare".
- Permesso chiesto una volta sola (2026-fix5): se `Notification.permission` è `granted`, niente pulsante "Attiva notifiche" e niente `requestPermission`; token rinnovato in silenzio al login. Guardia anti doppia attivazione (login automatico + tocco manuale). Diagnostica mostra anche origin e quando il permesso è stato chiesto su quel contesto (app installata e browser sono contesti separati: il permesso va dato una volta in ciascuno, poi resta).

## Niente salto visivo al refresh e dark mode armonizzata (2026-fix6)
- CSS critico inline allineato alla grafica compatta finale (misure login identiche prima/dopo style.css a 390px); modali nascoste già nel critico.
- Con sessione ricordata resta "Caricamento…" senza lampo del login; la main compare già configurata (ruolo/tab, tema, lingua, calendario), niente cambio dopo 400ms.
- Tema scuro e pulsanti Installa/impronta decisi prima del primo disegno; "Entra con impronta" non resta più visibile per un display:flex !important.
- Dark mode armonizzata nella stessa fix6: palette unica verde petrolio molto scuro, superfici appena più chiare, accento MEC-ROY desaturato, rosso polveroso solo per Logout/Admin/pericolo, niente ciano acceso né legenda bianca; celle e legenda calendario scure con colori semantici morbidi. Solo colori, tema chiaro e misure invariati.

## Apertura immediata senza attesa (2026-fix7)
- Con Ricordami attivo e senza impronta, al refresh la schermata principale compare subito già configurata (ruolo/tab, tema, lingua) con profilo e ultimi dati salvati sul telefono; niente schermata "Caricamento…" di circa 2 secondi.
- Sessione Auth e dati freschi si aggiornano in sottofondo con un piccolo indicatore "Aggiornamento…"; le letture Firestore sono in parallelo e la sostituzione è atomica: i dati freschi rimpiazzano la cache solo se tutte le letture riescono, senza doppioni né mezze collezioni.
- Se l'aggiornamento fallisce, compare "Dati non aggiornati: controlla la connessione": i dati vecchi non sono mascherati da nuovi.
- Sicurezza: la cache di avvio non contiene password né token FCM, vale solo per l'ultimo utente ricordato su quel telefono (max 30 giorni), viene cancellata al logout e se la sessione non risulta valida; con impronta attiva non viene mai mostrata prima dello sblocco. Primo accesso senza cache: comportamento precedente. Numeri Mancanti senza login invariato.

## Refresh visivamente fermo (2026-fix8)
- Se i dati freschi sono identici alla cache di avvio, nessun re-render: la schermata resta ferma, valori inclusi. Anche gli snapshot realtime iniziali identici vengono ignorati e più cambiamenti insieme producono un solo aggiornamento silenzioso.
- Totale mese disegnato insieme alla tabella Calendario (prima inserito dopo 50ms, spingeva giù i valori); scroll orizzontale del calendario preservato nei re-render; tab, filtri e scroll pagina preservati quando i dati cambiano davvero.
- Indicatore "Aggiornamento…" mostrato solo se l'aggiornamento dura più di circa 800ms: nei refresh normali non compare nemmeno. Errori sempre immediati.
- Cifre tabulari e spazi riservati per badge, totale mese, celle calendario e pulsanti header; niente transizioni/animazioni sui valori; pulsanti Attiva notifiche/Diagnostica/Installa/impronta decisi subito, non all'evento load.

## Anomalie registrazioni/login/cancellazioni (2026-fix9)
- Doppioni e sovrapposizioni (Registra Ore, Recupero Ore, aggiunta manuale admin e Modifica Ore) vengono bloccati con messaggio chiaro tradotto in 6 lingue con data e orari già presenti; mai più blocco in silenzio né confirm nativo per aggiungere comunque.
- Riga doppione fantasma in Modifica Ore corretta: gli id registrazione/richiesta sono normalizzati a stringa ovunque e gli inserimenti locali sono upsert per id (prima listener realtime con id stringa + push locale con id numero mostravano la stessa registrazione due volte, totale gonfiato fino al refresh).
- Login più robusto: dopo signIn si attende/aggiorna il token e le letture profilo con permission-denied transitorio vengono ritentate con backoff, senza signOut distruttivo; password errata/account già migrato non mostra più il messaggio fuorviante sulle regole Firestore. Ripristino sessione: permission-denied non è più trattato come sessione invalida.
- Cancellazione registrazione/dipendente con conferma in-app compatta (niente confirm() nativo annullabile in silenzio in PWA), esito chiaro e lista aggiornata subito.
- Commessa obbligatoria anche per aggiunta manuale admin e modifica registrazione lavoro/recupero, come per il dipendente. Regola ore mattutine dopo le 13:00 invariata.
- Cache-busting `?v=2026-fix9`, cache service worker `mecroy-cache-v18-fix9`.

## Anomalie simulazione completa (2026-fix10)
- Tutti i dialoghi nativi confirm/prompt/alert sostituiti da modali/toast in-app, inclusi rifiuto con motivo, Numeri Mancanti, commesse, installazione ed export.
- Export Ore Mese Excel/CSV con input in-app e download robusto; azioni Numeri Mancanti riservate admin nascoste ai dipendenti; notifica manuale salvata anche in inbox.
- Traduzioni header/calendario completate nelle 6 lingue, contrasto Modifica Ore, toast unico auto-dismiss, totale calendario filtrato, cancellazione propria richiesta in attesa.
- Cache-busting `?v=2026-fix10`, cache service worker `mecroy-cache-v19-fix10`.
