import { createContext, useContext } from 'react'
import type { MemberRole } from '@/types'

/** 'master' = the shared manager password; the rest come from the member record. */
export type Role = 'master' | MemberRole

export const ROLE_LABELS: Record<Role, string> = {
  master: 'Admin',
  member: 'Normal member',
  chairperson: 'Chairperson',
  secretary: 'Secretary',
  accountant: 'Accountant',
}

export const CLOUD_SESSION_REPLACED_EVENT = 'kikundi-cloud-session-replaced'

export interface AuthCtx {
  role: Role
  memberId?: string // set when a member (not the manager) logged in
  memberName: string
  logout: () => void
}

/** Normal members are view-only — everything else has full permission. */
export function isElevated(role: Role): boolean {
  return role !== 'member'
}

const AuthContext = createContext<AuthCtx | null>(null)

export const AuthProvider = AuthContext.Provider

export function useAuth(): AuthCtx {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside PasswordGate')
  return ctx
}

export async function sha256(text: string): Promise<string> {
  const data = new TextEncoder().encode(text)
  const digest = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

const SESSION_KEY = 'kikundi-auth-v2'

export interface StoredSession {
  role: Role
  memberId?: string
  accountId?: string // which group account this session belongs to
  cloudToken?: string // cloud sync session token (multi-device mode)
}

export function loadSession(): StoredSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY)
    if (raw) return JSON.parse(raw) as StoredSession
    // sessions created by the old single-password gate still count as manager
    if (sessionStorage.getItem('kikundi-auth') === 'yes') return { role: 'master' }
    return null
  } catch {
    return null
  }
}

export function saveSession(s: StoredSession): void {
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(s))
  sessionStorage.removeItem('kikundi-auth')
}

export function clearSession(): void {
  sessionStorage.removeItem(SESSION_KEY)
  sessionStorage.removeItem('kikundi-auth')
}
