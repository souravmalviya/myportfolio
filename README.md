# Sourav Malviya, portfolio

One page, set in my room: me at the desk, my projects explained as 3D diagrams on the monitor, and a form that opens a ready message. Live at https://www.souravmalviya.com

Things to try: click me, then ask me something about my work, click the lamp for night, press `Ctrl K` to jump anywhere, and type in the contact form and watch the laptop.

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
| `room.bin` | The room and a 3D model of me: about 71,000 triangles in 397 KB. The loose hair at the edge is grown on arrival. |
| `model/` | The scripts and the two pictures that make the three files above: shapes as distance functions, turned into meshes, with the soft light worked out ahead of time. |
| `Sourav-Malviya-Resume.pdf` | My résumé on one page, for the download buttons. Its source is `resume/resume.html`. |
| `sounds/` | What the figure says, one short recording for each line. Loaded when it's needed. |
| `api/ask.mjs` | Hears a visitor's question, answers it and speaks, on the server. `api/_notes.mjs` holds what the figure knows and how it may answer. |
| `stills/` | Pictures of the room: two for browsers that can't draw it, and two that a phone shows while it builds the room. |
| `check.js` | Loaded at `/?check` only: tells on a phone itself what works there. It sends nothing anywhere. |

Measured on a laptop with Intel UHD graphics: 60 frames per second. A slower chip gets fewer pixels, and a phone draws only the part of the room that can be seen. Many phones come with an older browser, so the page is written for engines from 2018 on and does itself what they lack, such as unpacking `room.bin`. The room rests when nobody is looking, moves less for people who ask for reduced motion (one press brings all of it back), and can be paused.

## The figure

I'm one solid 3D figure, painted from pictures. When you look at me from the front, you see the picture itself, with its own outline, down to the single hairs. From any other side, every place on my head mixes what the nearest of the six views shows of it. That's why the camera can fly past me, behind me and over me without a break.

The picture is alive as well. The head turns, the chest breathes and the arms move with the typing. Inside the picture the shader does the rest: the eyes follow the pointer, the lids close, the brows and the corners of the mouth go up, and the jaw opens for talking. By night the same picture is lit again, by the lamp and the laptop.

To use other pictures, replace `model/front.webp` and `model/views.webp`, change the places of the eyes, the nose, the mouth and the glasses in `model/shape.mjs`, `model/views.mjs`, `model/glasses.mjs` and `scene.js`, and build again. They are pixels of the pictures.

## The voice

The figure speaks on the whole page: click it, or go on to the next section after the first click. It finishes a sentence while the visitor scrolls. Nothing plays before the first click, and the speaker button at the top mutes everything until it's pressed again. The figure's mouth opens as far as the recording is loud at that moment.

The voice is a computer's: "Dhruv" of Microsoft's MAI-Voice 2.1, in Indian English, and in Hindi if a visitor speaks Hindi. The lines in `sounds/` have the same voice as the answers. To use another one, change `VOICE` in `api/ask.mjs`, and record the files in `sounds/` again, under the same names. The words are in `app.js`.

## Talking with the figure

After the first click on the figure, a card with the button "Talk to me" appears below it. A visitor presses it and asks. The figure listens until there is a pause of a second, says something like "Let me think" while the answer is on its way, answers aloud, and listens again, until nobody says anything. Without a microphone, or in a quiet place, one can type.

The microphone is on only after a press, and off while the figure speaks. The browser sends one short recording per question to `api/ask.mjs`, a small function on Vercel. From there it goes through [OpenRouter](https://openrouter.ai): one model writes down what was said, Claude Haiku answers, and one speaks the answer, sentence by sentence. Silence isn't sent at all.

The model answers only from `api/_notes.mjs`, which repeats what the page says. **When the page changes, change the notes too.** What isn't in them, the figure doesn't know, and it says so.

It needs one setting on the host: `OPENROUTER_API_KEY`. Without it the card never appears, and the rest of the page is the same. A thousand spoken questions cost about $3. Give that key a monthly credit limit on OpenRouter: that is what caps the cost. The function also counts questions, 15 in five minutes and 50 in twelve hours for each visitor, but only in memory. It stores and logs nothing that visitors say or type.

## Run it

Any static file server works:

```
npx serve .
```

The card for questions needs the function as well: put the key in `.env.local`, which Git ignores, and run `npx vercel dev`.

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
