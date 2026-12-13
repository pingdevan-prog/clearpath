// ---------------------------------------------------------------------------
// Firestore over REST, as the project's service account.
//
// The Firebase Admin SDK does not run on Workers, and this needs four things
// from it: read a document, run a query, and write a batch, in a transaction.
// These calls skip firestore.rules, so every check happens in reviews.ts.
// ---------------------------------------------------------------------------

export interface ServiceAccount {
  client_email: string
  private_key: string
  project_id: string
}

export interface Write {
  update?: { name: string; fields: Record<string, unknown> }
  updateMask?: { fieldPaths: string[] }
  delete?: string
}

export interface Doc {
  id: string
  data: any
}

// ----------------------------------- values -----------------------------------

export function encode(value: unknown): any {
  if (value === null || value === undefined) return { nullValue: null }
  if (typeof value === 'boolean') return { booleanValue: value }
  if (typeof value === 'number') {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value }
  }
  if (typeof value === 'string') return { stringValue: value }
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encode) } }
  return { mapValue: { fields: encodeFields(value as Record<string, unknown>) } }
}

function encodeFields(obj: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, encode(v)]))
}

export function decode(value: any): any {
  if ('integerValue' in value) return Number(value.integerValue)
  if ('doubleValue' in value) return value.doubleValue
  if ('booleanValue' in value) return value.booleanValue
  if ('stringValue' in value) return value.stringValue
  if ('timestampValue' in value) return value.timestampValue
  if ('arrayValue' in value) return (value.arrayValue.values || []).map(decode)
  if ('mapValue' in value) return decodeFields(value.mapValue.fields)
  return null
}

function decodeFields(fields: Record<string, any> = {}) {
  return Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, decode(v)]))
}

/** A field path whose parts can hold hyphens or start with a digit. */
export function fieldPath(...parts: string[]) {
  return parts.map((p) => `\`${p.replace(/([`\\])/g, '\\$1')}\``).join('.')
}

// ---------------------------------- client ----------------------------------

class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export class Firestore {
  root: string
  url: string
  token: () => Promise<string>

  constructor(opts: { project: string; token: () => Promise<string>; host?: string }) {
    this.root = `projects/${opts.project}/databases/(default)/documents`
    this.url = `${opts.host || 'https://firestore.googleapis.com'}/v1/${this.root}`
    this.token = opts.token
  }

  async call(suffix: string, init: { body: unknown }) {
    const res = await fetch(this.url + suffix, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await this.token()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(init.body),
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) throw new HttpError(res.status, `Firestore ${res.status}: ${(await res.text()).slice(0, 300)}`)
    return res.json() as Promise<any>
  }

  /**
   * One document's fields, or null. `only` limits which fields come back.
   * (A plain GET stalls inside a transaction on the emulator.)
   */
  async get(path: string, tx?: string, only?: string[]): Promise<any | null> {
    const [row] = await this.call(':batchGet', {
      body: {
        documents: [`${this.root}/${path}`],
        ...(tx ? { transaction: tx } : {}),
        ...(only ? { mask: { fieldPaths: only } } : {}),
      },
    })
    return row?.found ? decodeFields(row.found.fields) : null
  }

  /** Every document in a collection where all of these fields are equal. */
  async where(collectionId: string, equals: Record<string, unknown>, opts: { limit?: number; tx?: string } = {}): Promise<Doc[]> {
    const filters = Object.entries(equals).map(([path, value]) => ({
      fieldFilter: { field: { fieldPath: path }, op: 'EQUAL', value: encode(value) },
    }))
    const rows = await this.call(':runQuery', {
      body: {
        structuredQuery: {
          from: [{ collectionId }],
          where: { compositeFilter: { op: 'AND', filters } },
          ...(opts.limit ? { limit: opts.limit } : {}),
        },
        ...(opts.tx ? { transaction: opts.tx } : {}),
      },
    })
    return rows
      .filter((r: any) => r.document)
      .map((r: any) => ({ id: r.document.name.split('/').pop(), data: decodeFields(r.document.fields) }))
  }

  /** Write only the fields in `mask`. One that is in the mask and not in `data` is deleted. */
  set(path: string, data: Record<string, unknown>, mask?: string[]): Write {
    return {
      update: { name: `${this.root}/${path}`, fields: encodeFields(data) },
      ...(mask ? { updateMask: { fieldPaths: mask } } : {}),
    }
  }

  del(path: string): Write {
    return { delete: `${this.root}/${path}` }
  }

  commit(writes: Write[], tx?: string) {
    return this.call(':commit', { body: { writes, ...(tx ? { transaction: tx } : {}) } })
  }

  /**
   * Run `fn` in a transaction. It reads with the id it is given and returns
   * what to write and what to hand back. Another write in between means the
   * whole thing runs again on fresh data.
   */
  async transact<T>(fn: (tx: string) => Promise<{ writes: Write[]; result: T }>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const { transaction } = await this.call(':beginTransaction', { body: {} })
      try {
        const { writes, result } = await fn(transaction)
        await this.commit(writes, transaction)
        return result
      } catch (err) {
        await this.call(':rollback', { body: { transaction } }).catch(() => {})
        if (!(err instanceof HttpError && err.status === 409) || attempt >= 4) throw err
        await new Promise((r) => setTimeout(r, 60 * 2 ** attempt * (1 + Math.random())))
      }
    }
  }
}

// ------------------------------- service account -------------------------------

function b64url(data: string | ArrayBuffer) {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data)
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

let cached: { email: string; token: string; until: number } | null = null

/** A Google access token for the service account, kept until it is nearly out. */
export async function accessToken(sa: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000)
  if (cached && cached.email === sa.client_email && cached.until > now) return cached.token

  const pem = sa.private_key.replace(/-----[^-]+-----|\s/g, '')
  const key = await crypto.subtle.importKey(
    'pkcs8',
    Uint8Array.from(atob(pem), (c) => c.charCodeAt(0)),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  )
  const audience = 'https://oauth2.googleapis.com/token'
  const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/datastore',
      aud: audience,
      iat: now,
      exp: now + 3600,
    })
  )}`
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned))
  const res = await fetch(audience, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${b64url(signature)}`,
    }),
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) throw new Error(`Google refused the service account (${res.status}): ${(await res.text()).slice(0, 200)}`)
  const data: any = await res.json()
  cached = { email: sa.client_email, token: data.access_token, until: now + data.expires_in - 300 }
  return cached.token
}
