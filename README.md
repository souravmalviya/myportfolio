# Portfolio

Personal portfolio for Sourav Malviya. Selected work in AP automation, AI
pipelines, and RAG systems.

## What is here

A single self-contained `index.html`. No build step, no dependencies, no
framework. Styles and scripts are inline; the only external requests are three
Google Fonts (Bricolage Grotesque, Newsreader, JetBrains Mono).

## Running it

Open `index.html` in a browser. That is the whole workflow.

To serve it over HTTP instead:

```
python -m http.server 4173
```

## Deploying

Any static host works, since it is one file.

- **GitHub Pages:** Settings > Pages > deploy from branch `main`, folder `/`.
- **Vercel:** `npx vercel` from this folder.
- **Netlify:** drag the folder onto the dashboard.

## Notes

- Light and dark themes are defined as CSS custom properties on `:root`, with
  the dark set repeated under both `prefers-color-scheme` and
  `[data-theme="dark"]` so the manual toggle wins in either direction.
- The theme choice is stored in `localStorage`. Every read and write is wrapped
  in try/catch, so the page still renders where storage is blocked.
- The toggle is labelled with the theme you get by pressing it, not the one you
  are currently in. A `MutationObserver` keeps that label correct if something
  outside the page changes `data-theme`.
