# turks-head-knot

[Open the Turk’s Head Knot Generator](https://luomein.github.io/turks-head-knot/)

## Editing translations and craft terminology

Edit `translations.json`, then run `node sync-translations.mjs` and commit both
`translations.json` and `index.html`. The site reads the copy embedded in
`index.html`, so the glossary works without an extra request.

Add interface strings under `locales` and craft terminology under `cultures`.
The glossary displays a reviewed term or the sourced example for an entry marked
`attested-in-example`. Entries awaiting community review stay out of the public
glossary.
