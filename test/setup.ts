// Test preload: isolate all disk paths into a throwaway temp HOME so tests never
// touch the real ~/.config/ccx or ~/.claude-profiles. Also clears ambient auth
// vars so buildChildEnv tests are deterministic.
import { mkdtempSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

const home = mkdtempSync(join(tmpdir(), "ccx-test-"));
process.env.HOME = home;
process.env.XDG_CONFIG_HOME = join(home, ".config");

for (const k of [
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "CLAUDE_CODE_OAUTH_TOKEN",
  "CLAUDE_CONFIG_DIR",
  "CCX_CLAUDE_BIN",
]) {
  delete process.env[k];
}
