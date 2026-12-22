# Changelog

What changed in each version. The numbers follow [Semantic Versioning](https://semver.org).

## [Unreleased]

## [2.0.0] - 2026-12-22

Written again from scratch to be smaller, clearer and much stronger on bad Wi-Fi. Phones have to pair again.

### Added

- A new protection against lost packets: up to five copies inside every packet, second requests that arrive in time, and an
  amount of sound kept aside that adapts to each phone.
- Three modes: Automatic, Films and games with the shortest delay, Weak Wi-Fi with almost no gaps.
- Night, which brings whispers up and explosions down.
- A download that runs without installing Node.js.
- The program that takes the sound from Windows is included, and follows the default output device.
- Both pages say how many lost packets were recovered.
- A new logo, and a QR code drawn in the same style.

### Changed

- One page on the PC and one on the phone, both redrawn. The control center and the terminal menu are gone.
- One broadcast with one six-character code, instead of rooms, host keys and listener tokens.
- The mode replaces five quality tiers and four profiles.
- A new site, and a wiki that is one page per language instead of twenty-two.

### Fixed

- The sound was sent in mono although it was announced as stereo.
- Typing the code by hand was always refused.
- Over HTTPS or on localhost, Chrome played nothing.

### Removed

- Code that nothing used: AirPlay, the iOS package, the second adaptive engine, clock sync, Bonjour discovery.

## [1.0.0] - 2026-08-25

First public version: the sound of the PC in the browser of any device on the same network, through WebRTC, with a control
center, four sound profiles and pages in Italian and English. The
[release](https://github.com/GabryOsas/Wifora/releases/tag/v1.0.0) has the full list.

[Unreleased]: https://github.com/GabryOsas/Wifora/compare/v2.0.0...HEAD
[2.0.0]: https://github.com/GabryOsas/Wifora/releases/tag/v2.0.0
[1.0.0]: https://github.com/GabryOsas/Wifora/releases/tag/v1.0.0
