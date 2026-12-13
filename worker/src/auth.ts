// ---------------------------------------------------------------------------
// Who is calling. The browser sends the Firebase ID token it got from Google
// sign-in, and this checks Google really signed it, for this project, and that
// it has not run out. https://firebase.google.com/docs/auth/admin/verify-id-tokens
// ---------------------------------------------------------------------------

export interface Caller {
  uid: string
  name: string
}

const KEYS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
let keys: { list: any[]; until: number } | null = null

async function googleKey(kid: string) {
  const find = () => keys?.list.find((k) => k.kid === kid)
  if (!keys || keys.until < Date.now() || !find()) {
    const res = await fetch(KEYS_URL, { signal: AbortSignal.timeout(10_000) })
    if (!res.ok) throw new Error(`Could not load Google's signing keys (${res.status})`)
    keys = { list: ((await res.json()) as any).keys || [], until: Date.now() + 3600_000 }
  }
  return find()
}

const bytes = (part: string) =>
  Uint8Array.from(atob(part.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const read = (part: string) => JSON.parse(new TextDecoder().decode(bytes(part)))

/** The signed-in caller, or null if the token is missing, forged, stale or for another project. */
export async function verifyIdToken(token: string, project: string, findKey = googleKey): Promise<Caller | null> {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  let header: any
  let claims: any
  let signature: Uint8Array
  try {
    header = read(parts[0])
    claims = read(parts[1])
    signature = bytes(parts[2])
  } catch {
    return null
  }
  const now = Date.now() / 1000
  if (
    header?.alg !== 'RS256' ||
    claims?.aud !== project ||
    claims?.iss !== `https://securetoken.google.com/${project}` ||
    !(claims.exp > now) ||
    !(claims.iat <= now + 60) ||
    typeof claims.sub !== 'string' ||
    !claims.sub
  ) {
    return null
  }
  const jwk = await findKey(header.kid)
  if (!jwk) return null
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
  const ok = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    signature as BufferSource,
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
  )
  return ok ? { uid: claims.sub, name: typeof claims.name === 'string' ? claims.name : '' } : null
}
