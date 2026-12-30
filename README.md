# Portfolio

The personal site of Sourav Malviya, software engineer. It's a container port
you scroll through. To leave the port, a container needs a checked invoice, a
lorry receipt and a gate pass, and each of those is a project you can try on the
page: Verity, Bilty and Faregate.

Live at <https://myportfolio-delta-pearl-92.vercel.app>

## What is here

| File | What it does |
| --- | --- |
| `index.html` | All the words, in reading order. It reads fine with scripts off. |
| `styles.css` | Layout, day and night colours, and the printed résumé. |
| `rules.js` | The decision rules from the three projects, as plain functions. |
| `app.js` | Turns scrolling into camera moves, runs the demos and the contact form. |
| `scene.js` | The port itself, in hand-written WebGL2. |
| `fonts/` | Anek Latin, cut down to the characters the page uses, and its licence. |
| `stills/` | Pictures of the port for browsers that can't draw it. |
| `icon.svg`, `apple-touch-icon.png` | The browser tab icon, and the one iPhones use. |
| `og.png` | The card LinkedIn, Slack and X show when the link is shared. |

There is no build step, no framework and no 3D library, and the page asks no
other site for anything. The whole thing is about 120 KB to download.

## Running it

Open `index.html` in a browser. To serve it over HTTP instead:

```
python -m http.server 4173
```

## Deploying

It's a folder of static files, so any static host works. The live copy is on
Vercel.

## The demos are real

`rules.js` holds the same rules the three projects run: Verity's invoice
checks, Bilty's pricing and award policy, and Faregate's spending policy. In
December 2026 they were compared with the original TypeScript on 60,000 random
cases, and every answer was the same. The companies, track records and money in
the demos are made up. If a project's rules change, change them here too.

## How the port works

- `scene.js` builds everything from boxes, cylinders and wedges when the page
  loads, and draws the lettering on the containers with the page's own font.
- `STOPS` in `scene.js` lists the seven places the camera rests. A section of
  the page picks one with `data-stop`, and `app.js` flies between them as you
  scroll. On a wide screen the subject is framed in the half the panel leaves
  free. On a phone it shows through the gaps between panels.
- Demos tell the scene what happened with `Port.set(name, value)`, which is why
  a cleared invoice lowers the container and a refused one doesn't.
- The scene draws fewer pixels on a slow graphics chip, draws less often when
  nothing is moving, and stops when it's off screen.

## When something is missing

- **No WebGL2, or it runs in software:** a still picture stands in, and the
  demos keep working.
- **Scripts off:** the picture and all the text stay. The demos and the contact
  form are hidden.
- **Reduced motion:** the camera cuts between stops and nothing moves by itself.
- **Printing:** the page becomes a one-page A4 résumé, jobs first.

## Before you change things

- The fonts only contain basic Latin letters, digits and punctuation, plus
  `é × · – ‘ ’ “ ” … − ₹` and the word बिल्टी. Any other character falls back to
  a system font.
- Adding a job takes three edits: a `.role` and a column in the tools table in
  `index.html`, and a container in the job stack in `scene.js`.
- The email address is never written out whole in the markup, so scrapers find
  nothing address-shaped. `app.js` puts it together from two data attributes.
- The shift button is labelled with the shift you get by pressing it. The choice
  is kept in `localStorage`, and a small script in the `<head>` applies it before
  the first paint.
- `og.png` and `stills/` are screenshots of the scene. Take new ones if the port
  or the name changes.
- After changing `og.png`, run the link through LinkedIn's Post Inspector.
  LinkedIn keeps the old card for about a week otherwise.
