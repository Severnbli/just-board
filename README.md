# Local whiteboard

Run `python3 -m http.server 8765 --bind 127.0.0.1` from this directory and open http://127.0.0.1:8765/?board=ideas.

In Outline, type `/embed` and paste the board URL. The browser viewing the wiki must be able to reach that address. For an HTTPS wiki, use an HTTPS address on your local network if the browser blocks the local HTTP frame.

Choose Circle or Square to add a shape. Drag it to move it. Drag the selected shape's lower-right handle to resize it. Click blank space to deselect.

Choose Link and click two figures to draw a straight link between the closest points on their borders. In Move, select the link and drag either white endpoint with a blue border along a border or onto another figure. Drag either orange control point to bend the link. Click the line and press Delete to remove it, or press Escape to cancel linking. Copy both shapes together to copy their link.

Hold the left mouse button still for 350 ms in Move or Pan to use Select until you release it. Use Select to click a shape or left-drag a box around shapes. The box selects any shape whose bounds it touches. Switch to Move to drag the selection together. Use Move to edit shapes or Pan to drag the board. Hold the middle mouse button and drag to pan temporarily in either mode. Ctrl+wheel zooms around the pointer from 20% to 400%. Use − and + in the toolbar to zoom around the center in 10% steps. Click the percentage to reset zoom to 100%. Reloading resets the view.

Use Ctrl+C to copy a selection, Ctrl+V to paste, and Delete to remove it. On macOS, use Command for copy and paste. The clipboard lasts until you reload the board. Right-click a shape for Copy, Paste and Delete, or right-click blank space to paste at the pointer.

The board saves in browser local storage. Use a different `board` query value for each board. Storage depends on the browser profile, origin and embedding site. An embedded board may have separate storage from the standalone page. Changes stay on the device.
