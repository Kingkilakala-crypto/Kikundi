// Cloud sync for Kikundi — talks to Supabase PostgREST RPC with plain fetch (no SDK).
// The anon key is public by design; all access goes through security-definer
// functions (see supabase-schema.sql), so the tables themselves stay locked.
import type { Database } from '@/types'
import { sha256 } from '@/lib/auth'
import { uid } from '@/lib/format'

export interface CloudConfig {
  url: string // e.g. https://xyzcompany.supabase.co
  anonKey: string
}

const CONFIG_KEY = 'kikundi-cloud-config'

function getEnvCloudConfig(): CloudConfig | null {
  const url = import.meta.env.VITE_SUPABASE_URL?.trim()
  const anonKey = (
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
    import.meta.env.VITE_SUPABASE_ANON_KEY
  )?.trim()
  if (!url || !anonKey) return null
  return { url: url.replace(/\/+$/, ''), anonKey }
}

export function isCloudConfiguredByEnv(): boolean {
  return getEnvCloudConfig() !== null
}

export function getCloudConfig(): CloudConfig | null {
  const envConfig = getEnvCloudConfig()
  if (envConfig) return envConfig

  try {
    const raw = localStorage.getItem(CONFIG_KEY)
    if (!raw) return null
    const c = JSON.parse(raw) as CloudConfig
    if (!c.url || !c.anonKey) return null
    return { url: c.url.replace(/\/+$/, ''), anonKey: c.anonKey }
  } catch {
    return null
  }
}

export function setCloudConfig(config: CloudConfig | null): void {
  if (config) localStorage.setItem(CONFIG_KEY, JSON.stringify(config))
  else localStorage.removeItem(CONFIG_KEY)
}

export function isCloudOn(): boolean {
  return getCloudConfig() !== null
}

class CloudError extends Error {}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const c = getCloudConfig()
  if (!c) throw new CloudError('Cloud is not configured')
  let res: Response
  try {
    res = await fetch(`${c.url}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: {
        apikey: c.anonKey,
        Authorization: `Bearer ${c.anonKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(args),
    })
  } catch {
    throw new CloudError('Cannot reach the cloud server — check your internet connection')
  }
  if (!res.ok) throw new CloudError(`Cloud error ${res.status} — check the URL and anon key`)
  return (await res.json()) as T
}

/** The cloud hash of a password: sha256(salt:password). Never stored in plain text. */
export async function cloudHash(salt: string, password: string): Promise<string> {
  return sha256(`${salt}:${password}`)
}

export function newSalt(): string {
  return uid()
}

export interface CloudLookup {
  account_id: string
  account_name: string
  kind: 'admin' | 'member'
  member_id: string | null
  role: string
  active: boolean
  name: string
  salt: string
}

export function cloudTest(): Promise<string> {
  return rpc<string>('kikundi_ping', {})
}

export function cloudLookup(phone: string): Promise<CloudLookup | null> {
  return rpc<CloudLookup | null>('kikundi_lookup', { p_phone: phone })
}

export interface CloudLoginResult {
  token: string
  account_id: string
  account_name: string
  data: Partial<Database>
  role: string
  member_id: string | null
  display_name: string
  error?: string
}

export function cloudLogin(phone: string, hash: string): Promise<CloudLoginResult | null> {
  return rpc<CloudLoginResult | null>('kikundi_login', { p_phone: phone, p_hash: hash })
}

export interface CloudRegisterResult {
  token?: string
  account_id?: string
  error?: 'phone-taken' | 'id-taken'
}

export function cloudRegister(args: {
  accountId: string
  name: string
  email: string
  phone: string
  salt: string
  hash: string
  data: Partial<Database>
}): Promise<CloudRegisterResult> {
  return rpc<CloudRegisterResult>('kikundi_register', {
    p_account_id: args.accountId,
    p_name: args.name,
    p_email: args.email,
    p_phone: args.phone,
    p_salt: args.salt,
    p_hash: args.hash,
    p_data: args.data,
  })
}

export interface CloudLoadResult {
  account_id: string
  account_name: string
  data: Partial<Database>
}

export function cloudLoad(token: string): Promise<CloudLoadResult | null> {
  return rpc<CloudLoadResult | null>('kikundi_load', { p_token: token })
}

export function cloudSessionValid(token: string): Promise<boolean> {
  return rpc<boolean>('kikundi_session_valid', { p_token: token })
}

export function cloudSave(token: string, data: Database): Promise<boolean> {
  return rpc<boolean>('kikundi_save', { p_token: token, p_data: data })
}

// ---- debounced save: every local change reaches the cloud within ~2 seconds ----
let saveTimer: ReturnType<typeof setTimeout> | null = null
let pending: { token: string; data: Database } | null = null
let saveQueue: Promise<void> = Promise.resolve()

function enqueueCloudSave(p: { token: string; data: Database }): Promise<void> {
  const request = saveQueue.then(async () => {
    const saved = await cloudSave(p.token, p.data)
    if (!saved) throw new CloudError('Cloud rejected the save — sign in again and retry')
  })
  saveQueue = request.catch(() => {})
  return request
}

export function cloudSaveDebounced(token: string, data: Database): void {
  pending = { token, data }
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    saveTimer = null
    void cloudFlushPendingSave().catch((error: unknown) => {
      console.error('Could not save changes to the cloud.', error)
    })
  }, 2000)
}

export async function cloudFlushPendingSave(): Promise<void> {
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  while (pending) {
    const p = pending
    await enqueueCloudSave(p)
    if (pending === p) pending = null
  }
  await saveQueue
}

export interface CloudMemberResult {
  ok?: boolean
  error?: 'not-allowed' | 'phone-taken'
}

export function cloudMemberUpsert(
  token: string,
  member: {
    memberId: string
    phone: string
    salt: string
    hash: string
    role: string
    active: boolean
    name: string
  },
): Promise<CloudMemberResult> {
  return rpc<CloudMemberResult>('kikundi_member_upsert', {
    p_token: token,
    p_member_id: member.memberId,
    p_phone: member.phone,
    p_salt: member.salt,
    p_hash: member.hash,
    p_role: member.role,
    p_active: member.active,
    p_name: member.name,
  })
}

export function cloudMemberDelete(token: string, memberId: string): Promise<boolean> {
  return rpc<boolean>('kikundi_member_delete', { p_token: token, p_member_id: memberId })
}
