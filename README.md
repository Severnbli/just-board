# Just Board

Draw shapes and connect them with lines.

## Local editor

With Go 1.24 or newer and Make installed, run `make local` and open [the local editor](http://127.0.0.1:8766/). It rebuilds the editor and serves it on loopback without an account, database or environment settings. Stop it with Ctrl+C.

The editor saves one board in this browser profile at this exact origin. Reloading or restarting the server restores the drawing. Clearing site data removes it. Use one tab at a time because the last edit wins across tabs.
