[![Wifora: your PC, heard from your phone](website/share-en.png)](https://gabryosas.github.io/Wifora/)

# Wifora

Listen to your Windows PC from any phone on the same Wi-Fi. The phone needs no app: it opens a page and plays.

[![Latest version](https://img.shields.io/github/v/release/GabryOsas/Wifora?label=version&color=1547f0)](https://github.com/GabryOsas/Wifora/releases/latest)
[![Tests](https://github.com/GabryOsas/Wifora/actions/workflows/ci.yml/badge.svg)](https://github.com/GabryOsas/Wifora/actions/workflows/ci.yml)

[**Download for Windows**](https://github.com/GabryOsas/Wifora/releases/latest/download/Wifora-windows.zip) ·
[Site](https://gabryosas.github.io/Wifora/) · [Wiki](https://gabryosas.github.io/Wifora/wiki/) ·
[Leggi in italiano](docs/README.it.md)

## Start

1. [Download the zip](https://github.com/GabryOsas/Wifora/releases/latest/download/Wifora-windows.zip) and extract it.
2. Double-click **`Avvia Wifora.bat`**. If Windows asks whether Node.js may use the network, choose **Allow**.
3. Press **Start**, scan the QR code with the phone and tap **Listen**.

Close the black window to turn Wifora off. Up to 8 phones can listen together.

![The PC page while two phones are listening](website/pc-en.webp)

## Made for bad Wi-Fi

Wi-Fi loses pieces of sound all the time. Wifora fights that in four ways, and adjusts them twice a second for each phone:

1. **Copies.** Every packet also carries older ones, from one copy up to five when the network is terrible.
2. **Second requests.** What is still missing is asked for again, many times if there is time.
3. **Time.** The phone keeps some sound aside before playing it: more on a bad network, less on a good one.
4. **Less traffic when the network is full.** If packets get lost because too many are sent, Wifora sends less.

This is how much sound was missing in our tests, on a simulated Wi-Fi between two Chrome tabs:

| What the Wi-Fi does                              | Automatic    | Weak Wi-Fi |
| ------------------------------------------------ | ------------ | ---------- |
| 5% of the packets lost                           | 0%           | **0%**     |
| 10% lost                                         | 0.08 – 0.13% | **0%**     |
| 20% lost                                         | 0 – 0.14%    | **0%**     |
| 30% lost                                         | 0.15 – 0.45% | **0%**     |
| Signal gone for 0.1 s at a time, 15% of the time | 0.12 – 0.20% | **0%**     |
| Stops of up to 0.2 s, once a second              | 0 – 0.09%    | **0%**     |
| Both of these, with 20% lost                     | 0.50 – 0.83% | **0%**     |

"Automatic" needs a few seconds to understand a bad network, so the table starts after the first ten: before that it lost up
to 6% on the worst ones. Version 1 lost 3.2 – 8.4% of the sound when 10% of the packets were lost. You can repeat the
test with `npm run test:loss`. It is a simulation, not a measurement on real phones.

## Settings

| Setting      | Choices                                                                                                                                                                                |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mode         | **Automatic**: a short delay that grows only if needed. **Films and games**: the shortest delay, about 0.1 s, for good Wi-Fi. **Weak Wi-Fi**: about 0.6 s of delay and almost no gaps. |
| Sound        | **Normal**, **Clearer voices** for films and calls, **Night** to bring whispers up and explosions down.                                                                                |
| What to send | The whole PC, or a tab or screen that you choose.                                                                                                                                      |
| Volume       | The volume on the phones. The PC speakers are not touched.                                                                                                                             |
| Recording    | Saves what you are sending to a file.                                                                                                                                                  |

The [wiki](https://gabryosas.github.io/Wifora/wiki/) explains everything, including
[what to do when something goes wrong](https://gabryosas.github.io/Wifora/wiki/#problems).

## Privacy

The sound goes straight from the PC to the phone, encrypted, and never leaves your network. A phone needs the
six-character code shown on the PC, new at every start.

## For developers

With [Node.js](https://nodejs.org) 20 or newer: `npm install`, then `npm start`.

```
server/            pages, pairing between PC and phones, sound from Windows
web/pc/            the page on the PC
web/phone/         the page on the phone
web/shared/        what both pages use: connection, texts in two languages, style
capture/           the small C++ program that takes the sound from Windows
test/              automatic tests
tools/             the simulated Wi-Fi, and the script that prepares the download
website/           the public site and the wiki
```

Read [How it works inside](docs/how-it-works.md) for the technical part, [Contributing](.github/CONTRIBUTING.md) to
change something and the [Changelog](CHANGELOG.md) for what is new.

## License

[MIT](LICENSE). If Wifora is useful to you, you can [buy me a coffee](https://buymeacoffee.com/gabryosas).
