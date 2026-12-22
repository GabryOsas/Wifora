[![Wifora: il PC, ascoltato dal telefono](../website/share-it.png)](https://gabryosas.github.io/Wifora/it/)

# Wifora

Ascolta il PC Windows da qualsiasi telefono sulla stessa rete Wi-Fi. Sul telefono non serve nessuna app: apre una pagina
e suona.

[**Scarica per Windows**](https://github.com/GabryOsas/Wifora/releases/latest/download/Wifora-windows.zip) ·
[Sito](https://gabryosas.github.io/Wifora/it/) · [Wiki](https://gabryosas.github.io/Wifora/it/wiki/) ·
[Read in English](../README.md)

## Per iniziare

1. [Scarica lo zip](https://github.com/GabryOsas/Wifora/releases/latest/download/Wifora-windows.zip) ed estrailo.
2. Fai doppio clic su **`Avvia Wifora.bat`**. Se Windows chiede se Node.js può usare la rete, scegli **Consenti**.
3. Premi **Avvia**, inquadra il QR con il telefono e tocca **Ascolta**.

Per spegnere Wifora chiudi la finestra nera. Possono ascoltare fino a 8 telefoni insieme.

![La pagina sul PC mentre due telefoni ascoltano](../website/pc-it.webp)

## Fatto per il Wi-Fi che va male

Il Wi-Fi perde di continuo pezzetti di suono. Wifora lo combatte in quattro modi, e li regola due volte al secondo per ogni
telefono:

1. **Copie.** Ogni pacchetto porta anche quelli più vecchi: una copia di solito, fino a cinque se la rete è pessima.
2. **Seconde richieste.** Quello che manca ancora viene richiesto, anche molte volte se c'è tempo.
3. **Tempo.** Il telefono tiene da parte un po' di suono prima di farlo sentire: di più su una rete che va male, di meno
   su una buona.
4. **Meno traffico quando la rete è piena.** Se i pacchetti si perdono perché sono troppi, Wifora ne manda di meno.

Questa è la parte di suono mancante nelle nostre prove, su un Wi-Fi simulato tra due schede di Chrome:

| Cosa fa il Wi-Fi                                       | Automatica   | Wi-Fi debole |
| ------------------------------------------------------ | ------------ | ------------ |
| 5% dei pacchetti persi                                 | 0%           | **0%**       |
| 10% persi                                              | 0,08 – 0,13% | **0%**       |
| 20% persi                                              | 0 – 0,14%    | **0%**       |
| 30% persi                                              | 0,15 – 0,45% | **0%**       |
| Segnale assente per 0,1 s alla volta, il 15% del tempo | 0,12 – 0,20% | **0%**       |
| Blocchi fino a 0,2 s, una volta al secondo             | 0 – 0,09%    | **0%**       |
| Tutti e due, con il 20% perso                          | 0,50 – 0,83% | **0%**       |

"Automatica" ha bisogno di qualche secondo per capire una rete che va male, quindi la tabella parte dopo i primi dieci: prima
ha perso fino al 6% su quelle peggiori. La versione 1 perdeva il 3,2 – 8,4% del suono con il 10% dei pacchetti persi. È una
simulazione, non una misura su telefoni veri.

## Impostazioni

| Impostazione     | Scelte                                                                                                                                                                                                          |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Modalità         | **Automatica**: ritardo breve, che cresce solo se serve. **Film e giochi**: il ritardo più corto, circa 0,1 s, per chi ha un buon Wi-Fi. **Wi-Fi debole**: circa 0,6 s di ritardo e quasi nessuna interruzione. |
| Suono            | **Normale**, **Voci più chiare** per film e chiamate, **Notte** per alzare i sussurri e abbassare le esplosioni.                                                                                                |
| Cosa trasmettere | Tutto il PC, oppure una scheda o uno schermo che scegli tu.                                                                                                                                                     |
| Volume           | Il volume sui telefoni. Le casse del PC restano come sono.                                                                                                                                                      |
| Registrazione    | Salva in un file quello che stai trasmettendo.                                                                                                                                                                  |

Il resto è nella [wiki](https://gabryosas.github.io/Wifora/it/wiki/), compreso
[cosa fare se qualcosa non va](https://gabryosas.github.io/Wifora/it/wiki/#problems).

## Privacy

Il suono va dritto dal PC al telefono, cifrato, e non esce mai dalla tua rete. Al telefono serve il codice di sei
caratteri che vedi sul PC, nuovo a ogni avvio.
