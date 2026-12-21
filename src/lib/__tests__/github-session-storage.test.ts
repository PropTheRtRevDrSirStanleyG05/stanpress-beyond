import { describe, expect, it } from "vitest";
import { GitHubSessionStore, MemorySecretStore, SECRET_KEYS, TauriSecretStore } from "../storage";

function persistentTauriSecrets() {
  const data = new Map<string, string>();
  const invoke = async (command: string, args: Record<string, unknown> = {}) => {
    const key = String(args.key ?? "");
    if (command === "secret_get") return data.get(key) ?? null;
    if (command === "secret_set") {
      data.set(key, String(args.value ?? ""));
      return undefined;
    }
    if (command === "secret_delete") return data.delete(key);
    throw new Error(`Unexpected Tauri command: ${command}`);
  };
  return { data, createStore: () => new TauriSecretStore(invoke) };
}

describe("GitHub secure session storage", () => {
  it("restores the token and cached profile through a fresh vault after an app cold start", async () => {
    const backend = persistentTauriSecrets();
    const firstRun = new GitHubSessionStore(backend.createStore());
    const profile = {
      login: "stanley",
      name: "Stanley Garland",
      avatarUrl: "https://avatars.githubusercontent.com/u/1",
      htmlUrl: "https://github.com/stanley",
    };

    await firstRun.save("gho_example_token", profile);
    const afterRestart = new GitHubSessionStore(backend.createStore());

    expect(await afterRestart.load()).toEqual({ token: "gho_example_token", user: profile });
    expect(backend.data.get(SECRET_KEYS.githubToken)).toBe("gho_example_token");
    expect(backend.data.get(SECRET_KEYS.githubUser)).not.toContain("gho_example_token");
  });

  it("disconnect cleanup removes token and profile so the next cold start is signed out", async () => {
    const backend = persistentTauriSecrets();
    await new GitHubSessionStore(backend.createStore()).save("gho_example_token", { login: "stanley" });

    await new GitHubSessionStore(backend.createStore()).clear();

    expect(await new GitHubSessionStore(backend.createStore()).load()).toBeNull();
    expect(backend.data.has(SECRET_KEYS.githubToken)).toBe(false);
    expect(backend.data.has(SECRET_KEYS.githubUser)).toBe(false);
  });

  it("keeps a valid token when cached profile metadata is malformed", async () => {
    const secrets = new MemorySecretStore();
    const session = new GitHubSessionStore(secrets);
    await secrets.set(SECRET_KEYS.githubToken, "gho_example_token");
    await secrets.set(SECRET_KEYS.githubUser, "not valid JSON");

    expect(await session.load()).toEqual({ token: "gho_example_token", user: null });
  });
});
