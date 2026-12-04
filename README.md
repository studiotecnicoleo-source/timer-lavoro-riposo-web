# Timer Lavoro / Riposo – web app (iPhone e Android)

Versione web dell'app Android *Timer Lavoro/Riposo*: stesse funzioni, stessa logica.

## Installazione su iPhone
1. Apri il link dell'app in **Safari**. Altri browser non permettono di aggiungerla alla schermata Home come app.
2. Tocca **Condividi** (il quadrato con la freccia in su) → **Aggiungi alla schermata Home** → **Aggiungi**.
3. Avvia l'app dall'icona **Timer L/R**: si apre a tutto schermo e funziona anche senza internet.

## Uso
- Imposta **Lavoro (s)**, **Riposo (s)** e, se vuoi, **Cicli**. Se lasci Cicli vuoto, il timer gira finché non premi Stop.
- **Avvia** → **Pausa** / **Riprendi** → **Stop**. Con Stop la sessione viene salvata nel registro e l'app chiede tipo di attività e note.
- **Registro**: sessioni raggruppate per giorno, con i totali. Tocca una sessione per modificarla o eliminarla.
- **Esporta CSV**: su iPhone si apre il menu di condivisione, da cui puoi salvare in File o inviare per Mail o WhatsApp. Il file si apre in Excel (separatore `;`).

### Segnali acustici
| Evento | Suono |
|---|---|
| Ultimi 4 s di LAVORO | 4 bip corti acuti a 4-3-2-1 s |
| Ultimi 4 s di RIPOSO | 4 bip corti gravi a 4-3-2-1 s |
| Inizio LAVORO / RIPOSO | bip lungo acuto / grave |
| Fine sessione (con cicli impostati) | 2 bip + 1 bip lungo |

## Limiti su iPhone (importante)
- **Non bloccare lo schermo durante l'allenamento.** L'app lo tiene acceso da sola, ma se blocchi il telefono o passi a un'altra app, iOS sospende la pagina: timer e bip si fermano. Quando torni nell'app, il tempo viene recuperato correttamente, ma i bip persi non suonano.
- **Volume**: alza il volume con i tasti laterali. Se l'iPhone è in modalità silenziosa e i bip non si sentono, sposta l'interruttore laterale su suono.
- **I dati restano solo su quel telefono.** Se cancelli i dati di Safari o elimini l'icona dell'app, il registro va perso: esporta ogni tanto il CSV come copia di sicurezza.
- Se iOS chiude l'app durante una sessione, alla riapertura la sessione viene recuperata nel registro con la nota "sessione recuperata".

## Convenzioni (uguali alla versione Android)
- 1 ciclo = 1 lavoro + 1 riposo. Con N cicli la sessione termina alla fine dell'N-esimo lavoro e l'ultimo riposo non si fa.
- I totali di oggi sono la somma delle sessioni del registro con la data di oggi, più la sessione in corso.
- Le sessioni più brevi di 1 s non vengono registrate.

## Aspetti tecnici
- Sito statico: `index.html`, `app.js`, `sw.js` (funzionamento offline), `manifest.webmanifest`, icone.
- Dati salvati nel `localStorage` del browser.
- Schermo acceso: Screen Wake Lock API; in riserva, un piccolo video muto in loop (`nosleep.mp4`).
- Pubblicazione: GitHub Pages dal ramo `main`, cartella principale.
- Dopo una modifica, aumenta il numero di versione in `sw.js` (`tlr-v1` → `tlr-v2`): così i telefoni scaricano i file aggiornati.
