# Cabbage

Cabbage is an open source, browser-based 3D modeler for people who design and
build their own cabinets.

You draw with direct controls: draw a rectangle, pull it to size, type an exact
measurement, and snap to corners, edges, midpoints, and guides. Everything you
draw is a board with a thickness, a material, and a grain direction, so the cut
list is always correct.

## Status

Early development. Nothing here is usable for real projects yet.

## Roadmap

The first usable version is a board modeler with a correct cut list:

1. **Viewport.** 3D view with a floor grid, orbit, pan, zoom, and units. Done.
2. **Draw boards.** Board tool, typed measurements, snapping, undo. Done.
3. **Edit boards.** Pull, move and copy, rotate, guides, measuring, box select.
   Done.
4. **Cut list.** Materials, grain, edge banding, a cut list with CSV export and
   printing, and saving to a file. Done.

The second phase is parametric cabinets, where a few sizes make all the boards:

5. **First cabinets.** Place base, wall, and tall cabinets, change their sizes,
   toe kick, shelves, and material, and unlock one into plain boards. Done.
6. **Doors and drawers.** Rows of full overlay doors, drawers, and open
   space on each cabinet, with drawer boxes sized for stock slides, and a
   switch to hide the fronts and see inside. In review. Fixed dividers come
   later.
7. **Build styles.** Joinery, backs, and toe kick rules shared across cabinets.
8. **Face frames.**

Later phases add sheet layout for track saw cutting, cost estimates, rooms,
shop drawings, and exchange with Blender and SketchUp.

## Development

Cabbage is a static TypeScript site built with Vite, React, and Three.js. It
needs Node 22 or newer.

```sh
npm install
npm run dev        # start a local server
npm run check      # type check, lint, test, and build
```

To try a build without a server, run `npm run build:standalone`. It writes
`dist-standalone/cabbage.html`, a single file that opens with a double-click.

The code is layered so the parts that matter most can be tested without a
browser:

- `src/core` holds the model: exact units, boards, cabinets and the recipe
  that turns one into boards, the rows of doors and drawers on a cabinet, materials, guides, the document, undo history,
  typed measurement parsing, the math for moving, pulling, and turning, the
  cut list, and the editor that ties them together.
- `src/inference` decides what the cursor snaps to: corners, midpoints, edges,
  guides, faces, and the floor, and notices when the cursor follows an axis.
- `src/tools` holds the tools: Select, Board, Cabinet, Pull, Move, Rotate, and
  Tape. Each one is a small state machine that is fed pointer and key events
  and never touches the screen.
- `src/viewport` holds the 3D view. Camera math lives in `camera-math.ts`, apart
  from the code that listens to the mouse and touch screen.
- `src/app` holds the panels and controls around the view, and the reading and
  writing of project files.

The model is kept in the browser's own storage as you work, and can be saved to
a `.cabbage` file, which is plain JSON.

Notes on how the controls should feel, and why, are kept in
[docs/feel-notes.md](docs/feel-notes.md).

## License

[MIT](LICENSE)

The interface is set in [Archivo](https://github.com/Omnibus-Type/Archivo) by
Omnibus-Type, which is built into the app under the
[SIL Open Font License 1.1](https://openfontlicense.org).
