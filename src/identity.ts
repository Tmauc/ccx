// Non-interactive read of a profile's logged-in identity, via
// `claude auth status` (native JSON output). This is the "list accounts" primitive.
import type { Profile } from "./config";
import { buildChildEnv, claudeBin } from "./env";

export interface Identity {
  loggedIn: boolean;
  email?: string;
  orgName?: string;
  subscriptionType?: string; // "max", "pro", ...
  authMethod?: string; // "claude.ai", "apiKey", ...
  apiProvider?: string;
  error?: string;
}

export async function getIdentity(profile: Profile): Promise<Identity> {
  try {
    const proc = Bun.spawn([claudeBin(), "auth", "status"], {
      env: buildChildEnv(profile),
      stdout: "pipe",
      stderr: "pipe",
      stdin: "ignore",
    });
    const [out, code] = await Promise.all([
      new Response(proc.stdout).text(),
      proc.exited,
    ]);
    const json = out.trim();
    if (!json) return { loggedIn: false, error: code === 0 ? "empty response" : `exit ${code}` };
    const parsed = JSON.parse(json);
    return {
      loggedIn: !!parsed.loggedIn,
      email: parsed.email,
      orgName: parsed.orgName,
      subscriptionType: parsed.subscriptionType,
      authMethod: parsed.authMethod,
      apiProvider: parsed.apiProvider,
    };
  } catch (e) {
    return { loggedIn: false, error: (e as Error).message };
  }
}
