# Just Board

Just Board is a self-hosted web app for making simple drawings with shapes and connecting lines.

## Self-hosting

Run `docker compose up --build -d` on your server. Configure a reverse proxy on the same host to forward HTTPS requests for your domain to port 8765. Set `WHITEBOARD_PORT` when starting Compose to use a different host port.

Open your domain in a browser. Use a different `board` query value for each drawing, such as `?board=ideas` or `?board=sketch`.

Drawings are saved in browser storage for the current browser profile and site. Each visitor has their own copy. The server serves the app and stores no drawings.

Stop the service with `docker compose down`.

## Development

Install Go 1.24 or later and run `make run`. Run `make test` after building. Rebuild and restart after changes to the embedded assets.

The Go server embeds the HTML and assets. The browser runs the Go geometry and history code from `internal/board` through the WebAssembly bridge in `cmd/board`. Browser events, rendering and local storage use `assets/app.js`.

## Controls

Choose Circle or Square to add a shape. Drag it to move it. Drag the selected shape's lower-right handle to resize it. Click blank space to deselect.

Choose Link and click two figures to draw a straight link between the closest points on their borders. In Move, drag the line to slide both endpoints along their borders and randomize the curve once per drag. Randomized curves meet each figure at an angle of at least 30° to its surface. Select the link and drag either white endpoint with a blue border along a border or onto another figure. Drag either orange control point to bend the link. The bend scales and turns as the endpoints move. Moving a figure reconnects and randomizes any link that falls below the 30° minimum. The new endpoints follow the direction between the figure centers. Select a link and click the reset arrow to straighten it and reconnect the nearest borders, or the die to place the control points on opposite sides of the link. Click the line and press Delete to remove it, or press Escape to cancel linking. Copy both shapes together to copy their link.

Hold the left mouse button still for 350 ms in Move or Pan to use Select until you release it. Use Select to click a shape or left-drag a box around shapes. The box selects any shape whose bounds it touches. Switch to Move to drag the selection together. Use Move to edit shapes or Pan to drag the board. Hold the middle mouse button and drag to pan temporarily in either mode. Ctrl+wheel zooms around the pointer from 20% to 400%. Use − and + in the toolbar to zoom around the center in 10% steps. Click the percentage to reset zoom to 100%. Reloading resets the view.

Press Z to fit the whole drawing or X to fit the selection. Press C to center the view on the cursor at the current zoom. Go to Cursor in the right-click menu centers the spot you right-clicked.

Use Ctrl+C to copy a selection, Ctrl+V to paste, and Delete to remove it. On macOS, use Command for copy and paste. The clipboard lasts until you reload the board. Right-click for Undo, Redo, Select All, Go to Cursor, Copy, Paste and Delete. Use Ctrl+Z, Ctrl+Shift+Z and Ctrl+A for the first three commands. Reloading clears history.
