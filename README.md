# Whiteboard

Run `docker compose up --build -d` and open http://127.0.0.1:8765/?board=ideas. If that port is occupied, use `WHITEBOARD_PORT=8766 docker compose up --build -d`. Stop with `docker compose down`.

For local development, install Go 1.24 or later and run `make run`. Run `make test` after building. Rebuild and restart after changes to the embedded assets.

The Go server embeds the HTML and assets. The browser runs the Go geometry and history code from `internal/board` through the WebAssembly bridge in `cmd/board`. Browser events, rendering and local storage use `assets/app.js`.

## Outline

Use [Outline's embed command](https://docs.getoutline.com/s/guide/doc/embeds-bqUBtgpqR0) and paste the full board URL including the board name. The browser must be able to reach it. For an HTTPS wiki, configure an HTTPS reverse proxy to the local Compose port and use its public HTTPS URL. Allow framing by your Outline origin. The local address works only on the machine running the board.

Each viewer edits their own browser copy. Embedding the same URL does not synchronize changes across users.

## Controls

Choose Circle or Square to add a shape. Drag it to move it. Drag the selected shape's lower-right handle to resize it. Click blank space to deselect.

Choose Link and click two figures to draw a straight link between the closest points on their borders. In Move, drag the line to slide both endpoints along their borders and randomize the curve once per drag. Randomized curves meet each figure at an angle of at least 30° to its surface. Select the link and drag either white endpoint with a blue border along a border or onto another figure. Drag either orange control point to bend the link. The bend scales and turns as the endpoints move. Moving a figure reconnects and randomizes any link that falls below the 30° minimum. The new endpoints follow the direction between the figure centers. Select a link and click the reset arrow to straighten it and reconnect the nearest borders, or the die to place the control points on opposite sides of the link. Click the line and press Delete to remove it, or press Escape to cancel linking. Copy both shapes together to copy their link.

Hold the left mouse button still for 350 ms in Move or Pan to use Select until you release it. Use Select to click a shape or left-drag a box around shapes. The box selects any shape whose bounds it touches. Switch to Move to drag the selection together. Use Move to edit shapes or Pan to drag the board. Hold the middle mouse button and drag to pan temporarily in either mode. Ctrl+wheel zooms around the pointer from 20% to 400%. Use − and + in the toolbar to zoom around the center in 10% steps. Click the percentage to reset zoom to 100%. Reloading resets the view.

Use Ctrl+C to copy a selection, Ctrl+V to paste, and Delete to remove it. On macOS, use Command for copy and paste. The clipboard lasts until you reload the board. Right-click for Undo, Redo, Select All, Copy, Paste and Delete. Use Ctrl+Z, Ctrl+Shift+Z and Ctrl+A for the first three commands. Reloading clears history.

The board saves in browser local storage. Use a different `board` query value for each board. Storage depends on the browser profile, origin and embedding site. An embedded board may have separate storage from the standalone page. Changes stay on the device.
