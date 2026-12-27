/**
 * Supabase returns the Discord `provider_token` only right after OAuth and drops it
 * on the next session refresh, so we keep our own copy (scopes: identify + guilds).
 */
type TokenSession = { provider_token?: string | null; user: { id: string } };

const TOKEN_KEY = "atlas-discord-token:v1";
const RELINK_KEY = "atlas-discord-relink";
// Discord access tokens live 7 days; renew a little earlier.
const TOKEN_MAX_AGE_MS = 6.5 * 24 * 60 * 60 * 1000;
export const RELINK_COOLDOWN_MS = 2 * 60 * 1000;

type Saved = { userId: string; token: string; savedAt: number };

function read(): Saved | null {
  try {
    return JSON.parse(localStorage.getItem(TOKEN_KEY) || "null") as Saved | null;
  } catch {
    return null;
  }
}

/** Saves a fresh token if the session carries one, otherwise restores the saved one. */
export function withDiscordToken<T extends TokenSession>(session: T | null, now = Date.now()): T | null {
  if (!session) return null;
  const saved = read();
  if (session.provider_token) {
    // Same token as before: keep its original age.
    if (saved?.token !== session.provider_token || saved.userId !== session.user.id) {
      try { localStorage.setItem(TOKEN_KEY, JSON.stringify({ userId: session.user.id, token: session.provider_token, savedAt: now } satisfies Saved)); } catch { /* storage is optional */ }
    }
    return session;
  }
  if (!saved || saved.userId !== session.user.id || now - saved.savedAt > TOKEN_MAX_AGE_MS) return session;
  return { ...session, provider_token: saved.token };
}

export function clearDiscordToken() {
  try { localStorage.removeItem(TOKEN_KEY); } catch { /* storage is optional */ }
}

export function clearRelinkGuard() {
  try { sessionStorage.removeItem(RELINK_KEY); } catch { /* storage is optional */ }
}

/** True at most once per cooldown, so a broken setup can never loop through Discord. */
export function claimSilentRelink(now = Date.now()) {
  try {
    const last = Number(sessionStorage.getItem(RELINK_KEY) || 0);
    if (last && now - last < RELINK_COOLDOWN_MS) return false;
    sessionStorage.setItem(RELINK_KEY, String(now));
    return true;
  } catch {
    return false;
  }
}

const CONSENT_KEY = "atlas-discord-consent";

/** After a failed silent login, ask Discord for its consent screen instead of looping on "none". */
export function discordPrompt(): "none" | "consent" {
  try { return localStorage.getItem(CONSENT_KEY) ? "consent" : "none"; } catch { return "consent"; }
}

export function needDiscordConsent(needed: boolean) {
  try {
    if (needed) localStorage.setItem(CONSENT_KEY, "1");
    else localStorage.removeItem(CONSENT_KEY);
  } catch { /* storage is optional */ }
}
