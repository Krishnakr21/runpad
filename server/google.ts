import { createHash, randomBytes } from 'node:crypto';

export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
  /** This site's own address, such as https://runpad.example.com */
  publicUrl: string;
  authorizeUrl?: string;
  tokenUrl?: string;
}

export function googleFromEnv(env: NodeJS.ProcessEnv): GoogleConfig | undefined {
  const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret, PUBLIC_URL: publicUrl } = env;
  return clientId && clientSecret && publicUrl ? { clientId, clientSecret, publicUrl } : undefined;
}

const redirectUri = (config: GoogleConfig) => new URL('/api/google/callback', config.publicUrl).href;

/** Where to send the person, and the secrets to check when they come back. */
export function startGoogleLogin(config: GoogleConfig) {
  const state = randomBytes(16).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  const url = new URL(config.authorizeUrl ?? 'https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: redirectUri(config),
    response_type: 'code',
    scope: 'openid email',
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString();
  return { url: url.href, state, verifier };
}

export async function finishGoogleLogin(config: GoogleConfig, code: string, verifier: string) {
  const response = await fetch(config.tokenUrl ?? 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: redirectUri(config),
      grant_type: 'authorization_code',
      code_verifier: verifier,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Google refused the login code (${response.status})`);
  // The token comes straight from Google over HTTPS, so its signature adds nothing.
  const { id_token: token } = (await response.json()) as { id_token: string };
  const claims = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString());
  if (claims.aud !== config.clientId || !claims.sub || !claims.email || claims.email_verified !== true) {
    throw new Error('Google sent an unexpected login token');
  }
  return { googleId: String(claims.sub), email: String(claims.email) };
}
