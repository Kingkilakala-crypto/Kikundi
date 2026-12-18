import type { AdminAccount, Database, Member } from '@/types'

/** One registered group account (kikundi) on this device. */
export interface AccountMeta {
  id: string // public account ID, e.g. KND-4F8K2Q
  name: string // group name
  createdAt: string // ISO date
}

const REGISTRY_KEY = 'kikundi-accounts-v1'
const LEGACY_DB_KEY = 'kikundi-db-v1'

export function dbKey(accountId: string): string {
  return `kikundi-db-${accountId}`
}

export function loadRegistry(): AccountMeta[] {
  try {
    const raw = localStorage.getItem(REGISTRY_KEY)
    return raw ? (JSON.parse(raw) as AccountMeta[]) : []
  } catch {
    return []
  }
}

function saveRegistry(list: AccountMeta[]): void {
  localStorage.setItem(REGISTRY_KEY, JSON.stringify(list))
}

/** A short, human-readable account ID that is unique on this device. */
export function newAccountId(): string {
  const taken = new Set(loadRegistry().map((a) => a.id))
  for (;;) {
    const id = `KND-${Math.random().toString(36).slice(2, 8).toUpperCase()}`
    if (!taken.has(id)) return id
  }
}

export function registerAccount(meta: AccountMeta): void {
  saveRegistry([...loadRegistry(), meta])
}

export function renameAccount(accountId: string, name: string): void {
  saveRegistry(loadRegistry().map((a) => (a.id === accountId ? { ...a, name } : a)))
}

function readDb(accountId: string): Partial<Database> | null {
  try {
    const raw = localStorage.getItem(dbKey(accountId))
    return raw ? (JSON.parse(raw) as Partial<Database>) : null
  } catch {
    return null
  }
}

export const normalizePhone = (p: string): string => p.replace(/\s+/g, '')

export interface PhoneHit {
  accountId: string
  accountName: string
  kind: 'admin' | 'member'
}

/** Find a phone number in any registered account (admin or member). */
export function findPhone(
  phone: string,
  opts?: { excludeAccountId?: string; excludeMemberId?: string },
): PhoneHit | null {
  const p = normalizePhone(phone)
  if (!p) return null
  for (const meta of loadRegistry()) {
    if (meta.id === opts?.excludeAccountId) continue
    const db = readDb(meta.id)
    if (!db) continue
    if (db.admin && normalizePhone(db.admin.phone) === p) {
      return { accountId: meta.id, accountName: meta.name, kind: 'admin' }
    }
    const member = (db.members ?? []).find(
      (m) =>
        m.id !== opts?.excludeMemberId &&
        m.phone.trim() !== '' &&
        normalizePhone(m.phone) === p,
    )
    if (member) return { accountId: meta.id, accountName: meta.name, kind: 'member' }
  }
  return null
}

export interface LoginTarget {
  accountId: string
  accountName: string
  kind: 'admin' | 'member'
  admin?: AdminAccount
  member?: Member
}

/** Resolve a login phone number to its account and the matching admin or member record. */
export function findLoginTarget(phone: string): LoginTarget | null {
  const p = normalizePhone(phone)
  if (!p) return null
  for (const meta of loadRegistry()) {
    const db = readDb(meta.id)
    if (!db) continue
    if (db.admin && normalizePhone(db.admin.phone) === p) {
      return { accountId: meta.id, accountName: meta.name, kind: 'admin', admin: db.admin }
    }
    const member = (db.members ?? []).find(
      (m) => m.phone.trim() !== '' && normalizePhone(m.phone) === p,
    )
    if (member) {
      return { accountId: meta.id, accountName: meta.name, kind: 'member', member }
    }
  }
  return null
}

/** Move the pre-accounts single database into a registered account (runs once). */
export function migrateLegacyDb(): string | null {
  if (loadRegistry().length > 0) return null
  const raw = localStorage.getItem(LEGACY_DB_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<Database>
    const id = newAccountId()
    registerAccount({
      id,
      name: parsed?.settings?.general?.orgName || 'Kikundi Microfinance',
      createdAt: new Date().toISOString().slice(0, 10),
    })
    localStorage.setItem(dbKey(id), raw)
    localStorage.removeItem(LEGACY_DB_KEY)
    return id
  } catch {
    return null
  }
}
