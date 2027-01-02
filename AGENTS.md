# Just Board

Just Board is a self-hosted web app for simple drawings. Keep drawings in browser storage and use the server to serve the app.

# Deployment privacy

Keep private deployment details out of tracked files, Git history, PRs, issues and other remote content. Never publish SSH targets, hostnames, usernames, IP addresses, server paths or credentials. Use generic placeholders in shared instructions and keep actual values in private local notes.

# Environment files

Use [.env.example](.env.example) as the layout for local `.env` files. Group related settings in the order used by the template and separate groups with one blank line. Write one `UPPER_SNAKE_CASE=value` assignment per line with no spaces around `=`. Use lowercase `true` and `false` for switches.

Place short `# ` comments above the settings they describe. Explain what each setting controls, when it is required, and how to choose a value. Include safe defaults, units, dependencies and relevant official documentation links. Keep existing reference links when editing comments.

Leave deployment-specific values blank in the template. When refreshing a private `.env`, back it up first and preserve existing assignments exactly. Check the result with `docker compose config -q` to avoid printing secrets.

# Branches and releases

Create a feature branch from `dev` for each change. Commit on the feature branch and push it. Never commit directly to `dev` or `main`.

Open a pull request only when the user explicitly asks for one. Target `dev` for feature branches and `main` for releases from `dev`. If a pull request for those branches is already open, use it.

Use the [pull request template](.github/PULL_REQUEST_TEMPLATE.md) when creating or updating a PR. Keep the title and description current with the full diff against the target branch. Remove the prompts before submitting.

# Verification

After changing the app, rebuild the embedded assets, restart the service and verify the affected behavior in a browser.

# Management UI

Use Boards in user-facing text. Keep existing drawing routes and storage keys compatible. In the signed-in editor, use the Just Board menu for Boards, Sharing and Account. Local mode has a single browser-local board.

Use the shared colors, typography, controls and `.panel` styles in [ui.css](internal/web/assets/ui.css). Use native popovers for menus and modal dialogs for Sharing and destructive confirmations. Give each control an accessible name. Keep keyboard focus in the active dialog and let Escape dismiss it. Keep editor shortcuts out of management controls.

Show feedback near the action in a `.notice` with `role="status"`. Use the fixed messages in [pages.go](cmd/just-board/pages.go) for redirects and update the same status region in place for popup submissions. Keep errors visible and preserve inputs on failure. Show the remaining resend delay on the disabled button without announcing every tick. Enforce permissions and limits on the server.

Keep users on the current management page after edits. Only first-time nickname setup should follow the validated return path. Check signed-in flows with a test account because local mode has no account, team or sharing controls.

# Inspector

Add read-only information to the inspector only when the user explicitly requests it.

# Editor controls

Use this reference when changing input handling or testing the editor. The toolbar and menu labels live in [index.html](internal/web/index.html). The event handlers, including `toolShortcuts` and `document.onkeydown`, live in [app.js](internal/web/assets/app.js).

## Tools

Editor shortcuts use physical key positions. The labels below refer to the US QWERTY layout and work with other input languages.

| Key | Tool | Pointer action |
| --- | --- | --- |
| 1 | Circle | Place a circle centered on the pointer. |
| 2 | Square | Place a square centered on the pointer. |
| 3 | Link | Click two points to place a link. |
| 4 | Text | Place a text figure centered on the pointer. |
| Q | Select | Click a shape or drag a selection box. |
| W | Move | Drag a shape, selection or link. |
| E | Pan | Drag the board. |

## Shapes and selection

In Move, Select or Pan, Ctrl+left-click a shape or link to toggle it in the selection. You can select any combination of shapes and links. Ctrl+left-click on blank space keeps the selection.

Click Circle, Square or Text in the toolbar or choose Plain or Note from the Square menu to place a shape immediately at the center of the screen on the front layer. Drag it to move it. Drag the lower-right handle to scale the selection and its fonts proportionally around the center. Click blank space to deselect.

Press 1, 2 or 4 to preview a shape at the pointer. While the preview follows the pointer, left-click or right-click to place it and return to Move. Escape cancels the preview. The initial size is up to 120 screen pixels. Placement converts the size and default font sizes to board units at the current zoom. Resizing a shape or group scales the title and description font sizes with each shape.

Hold the left mouse button still for 350 ms in Move or Pan to use Select until you release it. Use Select to click a shape or link or left-drag a selection box. The box selects shapes whose bounds it touches and links whose paths it crosses or contains. Switch to Move to drag the selection together. Use Move to edit shapes or Pan to drag the board. Hold the middle mouse button and drag to pan temporarily in either mode. Moving more than 4 screen pixels before the hold timer expires cancels temporary selection.

## Inspector and titles

- Closing the inspector or switching shapes saves the active field. Title and Description each have a separate font size control.
- Text opens the title editor on placement. Adjust Width and Height independently in the inspector or drag a side handle on a single Text figure. These adjustments preserve the font size. Use the chain button between Width and Height to scale both dimensions and the font proportionally in the inspector. Group dimensions stay linked. Use Color to change the lettering.
- Right-click Square to choose Plain or Note. The 2 shortcut uses the chosen variant. Note has a title above a divider and a multiline description below it. Edit either section in the inspector or double-click it on the board. In the description, Enter adds a line and Ctrl+Enter commits the text.
- Double-click a shape to edit its title inline. Two clicks on the same shape within 500 ms qualify. Enter or blur commits the title. Escape restores the previous title.
- Use Color to change figure fills and link strokes. Choose a preset or click the color circle for a custom color. Use the pipette to preview the color under the pointer and click to apply it. Shift+click the pipette to sample the screen in browsers with a native eyedropper. Escape cancels sampling. Randomize assigns each selected item its own color. Reset restores the original colors.
- The inspector edits title, font size, position and size. X and Y refer to the upper-left corner of a single shape or the center of the group bounds. X increases to the right and Y increases upward. Editing group width or height scales the group proportionally.
- Drag a numeric field horizontally to adjust it. At a horizontal screen edge, drag vertically to continue. Each pixel changes the value by 1, or by 0.1 with Shift and 0.01 with Ctrl. Escape cancels the drag.
- Editing fields capture keystrokes so typing shortcut letters stays local to the field.

## Links

Edit a link title and font size in the inspector. In Move, drag the title to reposition it. Double-click the line or its title to edit the title. The title keeps its offset from the line midpoint when the link moves or bends.

Use Link type in the inspector to switch selected links between Simple and Curved. Mixed means the selected links have different types. The inspector shows only fields shared by all selected items. X and Y move the whole selection and refer to the center of the bounds for links and mixed selections. The endpoints stay in place. Switching to Curved generates a new bend for each converted link.

Right-click Link in the toolbar to choose Simple or Curved. Simple is the default. The icon shows which variant the 3 shortcut activates. Click two figures to connect their borders along the line between their centers. Click empty space to place a free endpoint. Either or both ends can be free. Simple stays straight. Curved starts with a random bend. In Move, drag a link to move its attached figures and free ends together. Shared figures move once when you drag several links. The link keeps its bend and attachment points. Randomized curves meet each figure at an angle of at least 30° to its surface. Drag either white endpoint onto a figure or within 16 screen pixels of its border to snap it to the border. Drag farther away to detach it. Drag either orange control point to bend the link. The bend scales and turns as the endpoints move. Automatic links follow the direction between figure centers as a figure moves. Dragging an endpoint or control point switches the link to manual placement. Attached ends stay at their chosen spots on the figures, free ends stay at their board coordinates and the bend keeps its relative shape as figures move. Select a link and click the reset arrow for Simple or the die for Curved to restore automatic placement and reconnect the nearest borders. With one free end, reset moves the attached end to the nearest border point. The die also randomizes the bend. A fully free Simple link has no reset button. Click the line and press Delete to remove it, or press Escape to cancel linking. Copy both shapes together to copy their link. Copy a link by itself to paste it with two free ends.

## View and focus

Ctrl+wheel zooms around the pointer from 20% to 400%. Use − and + in the toolbar to zoom around the center in 10% steps. Click the percentage to reset zoom to 100%. Reloading restores the active tool and link variant in the current tab. Boards with drawings also restore zoom and position. The origin (0, 0) moves to the center of the screen when you open an empty board or remove the last shape.

Use All (Z) or Selection (X) in the toolbar to fit the whole drawing or the selection. Press C to center the view on the cursor at the current zoom. Go to Cursor in the right-click menu centers the spot you right-clicked.

Z and X fit the rendered bounds of shapes and link paths with a 10% margin on each side, subject to the zoom limits. An empty target leaves the view in place. With the menu open, C uses the original right-click coordinates.

## Menu, clipboard and history

Use Ctrl+C to copy a selection, Ctrl+V to paste, and Delete to remove selected items. On macOS, use Command for Ctrl shortcuts. The clipboard lasts until you reload the board. Right-click the board to see available actions. Use the top-left bar for Undo and Redo or press Ctrl+Z and Ctrl+Shift+Z. Reloading clears history.

Select All or Ctrl+A selects every figure and link and switches to Move. Deselect All or Ctrl+D clears the selection and keeps all items on the board.

- Right-click a figure and choose Bring to Front (Ctrl+F) or Send to Back (Ctrl+B). The shortcuts also work with the menu closed. Selected figures move together and keep their relative order. Links always appear below every figure.
- Right-click a selected item to keep the selection, another item to select it alone, or empty space to clear the selection.
- Keyboard paste offsets the copy by 24 screen pixels down and right. Menu paste centers the first copied item on the right-click point.
- Backspace also deletes the selection. Deleting a figure removes its attached links.
- Ctrl and Command both work for keyboard shortcuts handled by the editor. Escape closes the menu.
