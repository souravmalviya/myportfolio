# Sourav Malviya, portfolio

One page, set in my room: me at the desk, my projects explained as 3D diagrams on the monitor, and a form that opens a ready message. Live at https://myportfolio-delta-pearl-92.vercel.app

Things to try: click me and I say something, click the lamp for night, press `Ctrl K` to jump anywhere, and type in the contact form and watch the laptop.

## How it's built

Plain HTML, CSS and JavaScript. No framework, no 3D library, no build step.

| File | What it does |
| --- | --- |
| `index.html` | All the text. The page is complete without the 3D room. |
| `styles.css` | Layout for phone, tablet and desktop, by day and by night, and a one-page print version. |
| `app.js` | The camera that follows the scroll, what the figure does and says, the project diagrams, the form and the jump box. |
| `scene.js` | The renderer: WebGL2 shaders for skin, hair, cloth, glass and light, live shadows, and the reader for `room.bin`. |
| `figure.webp` | Me from the front, cut out of a picture. The glasses are a layer of their own below it. |
| `turned.webp` | The same head from five more sides: half left, half right, left, right and behind. |
| `room.bin` | The room and a 3D model of me: about 67,000 triangles in 365 KB. The loose hair at the edge is grown on arrival. |
| `model/` | The scripts and the two pictures that make the three files above: shapes as distance functions, turned into meshes, with the soft light worked out ahead of time. |
| `Sourav-Malviya-Resume.pdf` | My résumé on one page, for the download buttons. Its source is `resume/resume.html`. |
| `sounds/` | What the figure says on the first screen, one short recording for each line. Loaded when it's needed. |
| `stills/` | Pictures of the room: two for browsers that can't draw it, and two that a phone shows while it builds the room. |
| `check.js` | Loaded at `/?check` only: tells on a phone itself what works there. It sends nothing anywhere. |

Measured on a laptop with Intel UHD graphics: 60 frames per second. A slower chip gets fewer pixels, and a phone draws only the part of the room that can be seen. Many phones come with an older browser, so the page is written for engines from 2018 on and does itself what they lack, such as unpacking `room.bin`. The room rests when nobody is looking, moves less for people who ask for reduced motion (one press brings all of it back), and can be paused.

## The figure

I'm one solid 3D figure, painted from pictures. When you look at me from the front, you see the picture itself, with its own outline, down to the single hairs. From any other side, every place on my head mixes what the nearest of the six views shows of it. That's why the camera can fly past me, behind me and over me without a break.

The picture is alive as well. The head turns, the chest breathes and the arms move with the typing. Inside the picture the shader does the rest: the eyes follow the pointer, the lids close, the brows and the corners of the mouth go up, and the jaw opens for talking. By night the same picture is lit again, by the lamp and the laptop.

To use other pictures, replace `model/front.webp` and `model/views.webp`, change the places of the eyes, the nose, the mouth and the glasses in `model/shape.mjs`, `model/views.mjs`, `model/glasses.mjs` and `scene.js`, and build again. They are pixels of the pictures.

## The voice

Only the first screen has sound: click the figure there and it speaks, and the lamp clicks. In the other sections its words are in the bubble, without a voice. Nothing plays before the first click, and the speaker button turns the sound off. The figure's mouth opens as far as the recording is loud at that moment.

The voice is a computer's, made with [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) (Apache 2.0). To use a real one, record the three lines of `top` under `LINES` in `app.js` and save them in `sounds/` under the same names.

## Run it

Any static file server works:

```
npx serve .
```

## Change the room or the 3D model

```
cd model
npm install
npm run build
```

This takes about half a minute, most of it for the light, and writes `room.bin`, `figure.webp` and `turned.webp` again. After a build, `npm run draft` makes a rougher `room.bin` in `model/out/`.

## Change the résumé

Edit `resume/resume.html`, open it in Chrome and print it as a PDF: A4, no margins, with background graphics. Save it as `Sourav-Malviya-Resume.pdf`.

## Licence

The text is set in [Mona Sans](https://github.com/github/mona-sans). The painted name and the code on the laptop are [Recursive](https://www.recursive.design), cut down to the letters they need. Both are under the SIL Open Font License (`fonts/OFL.txt`).
