import { useState, type ReactNode } from 'react'
import { KeyRound, Lock, Sprout, UserRound } from 'lucide-react'
import { useStore } from '@/lib/store'
import {
  AuthProvider,
  clearSession,
  loadSession,
  saveSession,
  sha256,
  type StoredSession,
} from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

// SHA-256 hash of the manager password. The plain password is never stored in the code.
const PASSWORD_HASH = '981b0b0d55b2e0d476b1b6251ec2629ee36508804764ed8f43fff509e72d4c7f'

export default function PasswordGate({ children }: { children: ReactNode }) {
  const { db } = useStore()
  const [session, setSession] = useState<StoredSession | null>(loadSession)
  const [mode, setMode] = useState<'member' | 'manager'>('member')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)

  if (session) {
    const member = session.memberId
      ? db.members.find((m) => m.id === session.memberId)
      : undefined
    return (
      <AuthProvider
        value={{
          role: session.role,
          memberId: session.memberId,
          memberName: session.role === 'master' ? 'Manager' : (member?.name ?? 'Member'),
          logout: () => {
            clearSession()
            setSession(null)
          },
        }}
      >
        {children}
      </AuthProvider>
    )
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setChecking(true)
    setError('')
    if (mode === 'manager') {
      const hash = await sha256(password)
      if (hash === PASSWORD_HASH) {
        const s: StoredSession = { role: 'master' }
        saveSession(s)
        setSession(s)
      } else {
        setError('Wrong password, try again.')
      }
      setChecking(false)
      return
    }
    // member login — phone number + password set on the member record
    const member = db.members.find(
      (m) => m.phone.trim() !== '' && m.phone.replace(/\s+/g, '') === phone.replace(/\s+/g, ''),
    )
    if (!member) {
      setError('No member found with this phone number.')
      setChecking(false)
      return
    }
    if (!member.active) {
      setError('This member account is inactive — ask the manager to activate it.')
      setChecking(false)
      return
    }
    if (!member.password) {
      setError('No password is set for this member — ask the manager to set one.')
      setChecking(false)
      return
    }
    const hash = await sha256(password)
    if (hash === member.password) {
      const s: StoredSession = { role: member.role, memberId: member.id }
      saveSession(s)
      setSession(s)
    } else {
      setError('Wrong password, try again.')
    }
    setChecking(false)
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-sidebar px-4">
      <div className="w-full max-w-sm rounded-2xl bg-card p-8 shadow-xl">
        <div className="mb-6 flex flex-col items-center gap-3 text-center">
          <span className="flex size-12 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <Sprout className="size-6" />
          </span>
          <div>
            <h1 className="text-lg font-extrabold tracking-tight">Kikundi Microfinance System</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {mode === 'member'
                ? 'Sign in with your phone number and password'
                : 'Manager sign in'}
            </p>
          </div>
        </div>
        <form onSubmit={submit} className="space-y-4">
          {mode === 'member' && (
            <div className="space-y-2">
              <Label htmlFor="lg-phone">Phone number</Label>
              <Input
                id="lg-phone"
                type="tel"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value)
                  setError('')
                }}
                placeholder="+255 ..."
                autoFocus
                autoComplete="username"
              />
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="lg-pw">Password</Label>
            <Input
              id="lg-pw"
              type="password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value)
                setError('')
              }}
              placeholder="••••••••"
              autoFocus={mode === 'manager'}
              autoComplete="current-password"
            />
            {error && <p className="text-sm font-medium text-destructive">{error}</p>}
          </div>
          <Button
            type="submit"
            className="w-full"
            disabled={checking || !password || (mode === 'member' && !phone.trim())}
          >
            <Lock className="size-4" />
            {checking ? 'Checking…' : 'Log in'}
          </Button>
        </form>
        <div className="mt-5 text-center">
          <button
            type="button"
            onClick={() => {
              setMode(mode === 'member' ? 'manager' : 'member')
              setError('')
              setPassword('')
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            {mode === 'member' ? (
              <>
                <KeyRound className="size-3.5" /> Sign in as manager instead
              </>
            ) : (
              <>
                <UserRound className="size-3.5" /> Back to member sign in
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
