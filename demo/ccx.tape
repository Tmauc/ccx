# VHS tape for the README demo GIF.
# Prerequisites: `bun link` (so `ccx` is on PATH) and vhs (https://github.com/charmbracelet/vhs).
# Generate:  vhs demo/ccx.tape   (run from the repo root)
Output demo/ccx-ui.gif

Set Shell bash
Set FontSize 15
Set Width 1200
Set Height 720
Set Padding 20
Set Framerate 24

# Silent, anonymized demo setup.
Hide
Type "source demo/build-demo.sh" Enter
Sleep 1s
Show

Type "ccx ui" Enter
Sleep 2.5s

# Accounts view
Down@450ms 2
Sleep 1s

# Sessions view
Tab
Sleep 1.2s
Down@400ms 3
Sleep 1.2s

# Usage view (sparklines)
Tab
Sleep 2.5s

# Back to Accounts, then quit
Tab
Sleep 1s
Type "q"
Sleep 1s
