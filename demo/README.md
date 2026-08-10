# Demo GIF

The README GIF is generated from anonymized demo data — **no real accounts,
emails, or repos**. It uses an isolated config under `demo/.demo-home/` (gitignored)
and a fake `claude` (`demo/fake-claude.sh`) that returns placeholder identities.

## Regenerate

```sh
# once: make `ccx` available on PATH
bun link

# install vhs: https://github.com/charmbracelet/vhs  (brew install vhs)
vhs demo/ccx.tape        # writes demo/ccx-ui.gif
```

Then commit `demo/ccx-ui.gif`.

## Pieces

- `seed.ts` — writes the isolated demo config (profiles, layered MCP, 14-day
  usage history, anonymized sessions with varied ages).
- `fake-claude.sh` — emits placeholder `auth status` JSON per profile.
- `build-demo.sh` — sourced by the tape; seeds the config and exports
  `XDG_CONFIG_HOME` + `CCX_CLAUDE_BIN` for the demo.
- `ccx.tape` — the VHS script driving `ccx ui`.

## Preview the demo data (no GIF)

```sh
source demo/build-demo.sh
ccx accounts
ccx sessions
ccx usage
```
