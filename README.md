# semrebayrak.com

A scroll-driven 3D page. 240 lines are drawn by one point cloud on the graphics card. As you scroll they
change from a face into a tunnel, a globe, an antenna, a chain, a cable, a database, a contactless sign, a roulette wheel, a phone, and so on, and back into the face.

Vite, TypeScript, three.js and Lenis. No UI framework.

```
npm install
npm run dev
npm run build     # writes build/
```

## Where things are

| File | What it does |
|---|---|
| `index.html` | All the text. The page reads fine without WebGL or JavaScript. |
| `src/world/beats.ts` | One row per stop: shape, colours, camera, side of the text, timing. Start here to change the look. |
| `src/world/forms.ts` | How the lines are laid out for each shape |
| `src/world/lines.ts` | The shader that bends one shape into the next |
| `src/world/props.ts` | The solid objects at each stop |
| `src/world/world.ts` | Renderer, camera flight, lights, glow, and the quality steps for slow machines |
| `src/main.ts` | Smooth scrolling, text, navigation |
| `src/contact.ts` | The contact form (EmailJS) |
| `tools/build_assets.py` | Rebuilds the portrait, land map and letter files in `public/world` |

To add a stop, add a section to `index.html`, a row to `beats.ts` with the same id, and optionally a prop.

## Settings

The form needs `REACT_APP_SERVICE_ID`, `REACT_APP_TEMPLATE_ID` and `REACT_APP_PUBLIC_KEY` at build time.
