# Contributing

Problems and ideas are welcome in the [issues](https://github.com/GabryOsas/Wifora/issues), in English or Italian.

## Try your changes

You need [Node.js](https://nodejs.org) 20 or newer.

```
npm install
npm start            start Wifora
npm test             automatic tests
npm run lint         check the code
npm run format       fix the layout of the code
npm run test:loss    how much sound survives on a bad Wi-Fi (needs Chrome, takes about a minute)
```

Changes inside `web/` only need the page to be reloaded. Changes inside `server/` need Wifora to be started again.
[How it works inside](../docs/how-it-works.md) explains who does what.

## Before a pull request

- `npm test`, `npm run lint` and `npm run format:check` must pass: GitHub runs them too.
- If you touch what protects the sound, run `npm run test:loss` before and after, and write both results.
- Add a line to the "Unreleased" part of [CHANGELOG.md](../CHANGELOG.md).

## New version

1. Change the version in `package.json` and give "Unreleased" its number and date in `CHANGELOG.md`.
2. Push a tag with the same number, such as `v2.1.0`.

GitHub then prepares the download and publishes the release by itself.
