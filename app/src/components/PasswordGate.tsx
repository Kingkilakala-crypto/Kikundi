import { useEffect, useState, type ReactNode } from 'react'
import { Lock, MailCheck, Sprout, UserRoundCog } from 'lucide-react'
import { useStore, freshDb, DEFAULT_GENERAL_SETTINGS, DEFAULT_MICRO_SETTINGS } from '@/lib/store'
import { findLoginTarget, findPhone, dbKey, loadRegistry, newAccountId, registerAccount } from '@/lib/accounts'
import {
  cloudHash,
  cloudLogin,
  cloudLookup,
  cloudRegister,
  cloudTest,
  getCloudConfig,
  isCloudOn,
  newSalt,
  setCloudConfig,
} from '@/lib/cloud'
import {
  AuthProvider,
  CLOUD_SESSION_REPLACED_EVENT,
  clearSession,
  loadSession,
  saveSession,
  sha256,
  type Role,
  type StoredSession,
} from '@/lib/auth'
import { todayISO } from '@/lib/format'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

const emptySetup = {
  fullName: '',
  groupName: '',
  phone: '',
  email: '',
  startDate: todayISO(),
  password: '',
  confirm: '',
  logo: '',
}

export default function PasswordGate({ children }: { children: ReactNode }) {
  const { db, setupGroup, accountId, switchAccount, recordAuthEvent } = useStore()
  const [session, setSession] = useState<StoredSession | null>(loadSession)
  const [mode, setMode] = useState<'login' | 'setup'>('login')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)
  const [showCloudSetup, setShowCloudSetup] = useState(false)
  const [cloudForm, setCloudForm] = useState(() => {
    const config = getCloudConfig()
    return { url: config?.url ?? '', anonKey: config?.anonKey ?? '' }
  })

  // setup wizard state
  const [setup, setSetup] = useState(emptySetup)
  const [setupStep, setSetupStep] = useState<'form' | 'verify'>('form')
  const [sentCode, setSentCode] = useState('')
  const [codeInput, setCodeInput] = useState('')

  useEffect(() => {
    const handleSessionReplaced = () => {
      const currentSession = loadSession()
      if (!currentSession?.cloudToken) return
      recordAuthEvent('logout', currentSession)
      clearSession()
      setSession(null)
      setMode('login')
      setPhone('')
      setPassword('')
      setError('This account was signed in on another device. This device has been signed out.')
    }

    window.addEventListener(CLOUD_SESSION_REPLACED_EVENT, handleSessionReplaced)
    return () => window.removeEventListener(CLOUD_SESSION_REPLACED_EVENT, handleSessionReplaced)
  }, [recordAuthEvent])

  if (session) {
    const member = session.memberId
      ? db.members.find((m) => m.id === session.memberId)
      : undefined
    return (
      <AuthProvider
        value={{
          role: session.role,
          memberId: session.memberId,
          memberName:
            session.role === 'master'
              ? (db.admin?.fullName ?? 'Admin')
              : (member?.name ?? 'Member'),
          logout: () => {
            recordAuthEvent('logout', session)
            clearSession()
            setSession(null)
            setMode('login')
            setPhone('')
            setPassword('')
            setSetup(emptySetup)
            setSetupStep('form')
            setSentCode('')
            setCodeInput('')
            setError('')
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
    if (isCloudOn()) {
      await submitCloud()
      return
    }
    // the phone number decides which group account to enter
    const target = findLoginTarget(phone)
    if (!target) {
      setError(
        loadRegistry().length === 0
          ? 'No account is saved on this device. To use an account from another device, set up Cloud Sync and publish it from the original device.'
          : 'No account found with this phone number.',
      )
      setChecking(false)
      return
    }
    const enter = (s: StoredSession) => {
      if (target.accountId !== accountId) switchAccount(target.accountId)
      saveSession(s)
      setSession(s)
      recordAuthEvent('login', s)
    }
    const hash = await sha256(password)
    // admin login — phone + password from the group account created on the setup page
    if (target.kind === 'admin') {
      if (hash === target.admin!.password) {
        enter({ role: 'master', accountId: target.accountId })
      } else {
        setError('Wrong password, try again.')
      }
      setChecking(false)
      return
    }
    // member login — phone number + password set on the member record
    const member = target.member!
    if (!member.active) {
      setError('This member account is inactive — ask the admin to activate it.')
      setChecking(false)
      return
    }
    if (!member.password) {
      setError('No password is set for this member — ask the admin to set one.')
      setChecking(false)
      return
    }
    if (hash === member.password) {
      enter({ role: member.role, memberId: member.id, accountId: target.accountId })
    } else {
      setError('Wrong password, try again.')
    }
    setChecking(false)
  }

  /** Multi-device login: the cloud decides which account this phone belongs to. */
  const submitCloud = async () => {
    const phoneNorm = phone.replace(/\s+/g, '')
    try {
      const hit = await cloudLookup(phoneNorm)
      if (!hit) {
        setError(
          'No account found in the connected cloud. If this account was created before Cloud Sync was enabled, publish it from the original device first.',
        )
        setChecking(false)
        return
      }
      if (hit.kind === 'member' && !hit.active) {
        setError('This member account is inactive — ask the admin to activate it.')
        setChecking(false)
        return
      }
      const hash = await cloudHash(hit.salt, password)
      const res = await cloudLogin(phoneNorm, hash)
      if (!res) {
        setError('Wrong password, try again.')
        setChecking(false)
        return
      }
      if (res.error === 'inactive') {
        setError('This member account is inactive — ask the admin to activate it.')
        setChecking(false)
        return
      }
      // cache the shared data on this device, then enter the account
      if (!loadRegistry().some((a) => a.id === res.account_id)) {
        registerAccount({ id: res.account_id, name: res.account_name, createdAt: todayISO() })
      }
      localStorage.setItem(dbKey(res.account_id), JSON.stringify(res.data))
      const s: StoredSession = {
        role: res.role as Role,
        memberId: res.member_id ?? undefined,
        accountId: res.account_id,
        cloudToken: res.token,
      }
      saveSession(s)
      switchAccount(res.account_id) // reloads from the cache written above
      setSession(s)
      recordAuthEvent('login', s)
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Cannot reach the cloud server.')
    }
    setChecking(false)
  }

  const setField = (key: keyof typeof emptySetup) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setSetup((s) => ({ ...s, [key]: e.target.value }))
    setError('')
  }

  const pickLogo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setError('The logo must be an image file.')
      return
    }
    const reader = new FileReader()
    reader.onload = () => setSetup((s) => ({ ...s, logo: String(reader.result) }))
    reader.readAsDataURL(file)
  }

  const sendCode = (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (setup.password.length < 4) {
      setError('Password must be at least 4 characters.')
      return
    }
    if (setup.password !== setup.confirm) {
      setError('Passwords do not match.')
      return
    }
    // no e-mail server is connected, so the code is shown on screen instead of being sent
    const code = String(Math.floor(100000 + Math.random() * 900000))
    setSentCode(code)
    setCodeInput('')
    setSetupStep('verify')
  }

  const createAccount = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (codeInput.trim() !== sentCode) {
      setError('Wrong verification code, try again.')
      return
    }
    setChecking(true)
    if (isCloudOn()) {
      await createCloudAccount()
      return
    }
    // one phone number can belong to only one group account on this device
    const taken = findPhone(setup.phone)
    if (taken) {
      setError(`This phone number is already used in the account "${taken.accountName}".`)
      setChecking(false)
      return
    }
    const hash = await sha256(setup.password)
    const id = setupGroup(
      {
        fullName: setup.fullName.trim(),
        phone: setup.phone.trim(),
        email: setup.email.trim(),
        password: hash,
        createdAt: todayISO(),
      },
      {
        orgName: setup.groupName.trim(),
        phone: setup.phone.trim(),
        email: setup.email.trim(),
        foundedAt: setup.startDate,
        logo: setup.logo || undefined,
      },
    )
    const s: StoredSession = { role: 'master', accountId: id }
    saveSession(s)
    setSession(s)
    recordAuthEvent('login', s)
    setChecking(false)
  }

  /** Create the group account in the cloud so it works on every device. */
  const createCloudAccount = async () => {
    const phoneNorm = setup.phone.replace(/\s+/g, '')
    try {
      const localHash = await sha256(setup.password) // used if cloud is ever disconnected
      const data = {
        ...freshDb(),
        settings: {
          general: {
            ...DEFAULT_GENERAL_SETTINGS,
            orgName: setup.groupName.trim(),
            phone: setup.phone.trim(),
            email: setup.email.trim(),
            foundedAt: setup.startDate,
            logo: setup.logo || undefined,
          },
          microfinance: DEFAULT_MICRO_SETTINGS,
        },
        admin: {
          fullName: setup.fullName.trim(),
          phone: setup.phone.trim(),
          email: setup.email.trim(),
          password: localHash,
          createdAt: todayISO(),
        },
      }
      const salt = newSalt()
      const hash = await cloudHash(salt, setup.password)
      let id = newAccountId()
      let res = await cloudRegister({
        accountId: id,
        name: setup.groupName.trim(),
        email: setup.email.trim(),
        phone: phoneNorm,
        salt,
        hash,
        data,
      })
      if (res.error === 'id-taken') {
        id = newAccountId()
        res = await cloudRegister({
          accountId: id,
          name: setup.groupName.trim(),
          email: setup.email.trim(),
          phone: phoneNorm,
          salt,
          hash,
          data,
        })
      }
      if (res.error === 'phone-taken') {
        setError('This phone number is already used by another account.')
        setChecking(false)
        return
      }
      if (!res.token || !res.account_id) {
        setError('Could not create the account in the cloud — try again.')
        setChecking(false)
        return
      }
      // cache on this device too, then enter
      registerAccount({ id: res.account_id, name: setup.groupName.trim(), createdAt: todayISO() })
      localStorage.setItem(dbKey(res.account_id), JSON.stringify(data))
      const s: StoredSession = { role: 'master', accountId: res.account_id, cloudToken: res.token }
      saveSession(s)
      switchAccount(res.account_id)
      setSession(s)
      recordAuthEvent('login', s)
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Cannot reach the cloud server.')
    }
    setChecking(false)
  }

  const connectCloudOnThisDevice = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!cloudForm.url.trim() || !cloudForm.anonKey.trim()) {
      setError('Enter the Supabase Project URL and anon public key.')
      return
    }
    setChecking(true)
    setError('')
    const previousConfig = getCloudConfig()
    setCloudConfig({ url: cloudForm.url.trim(), anonKey: cloudForm.anonKey.trim() })
    try {
      await cloudTest()
      setShowCloudSetup(false)
      setError('Cloud connected on this device. Enter your phone number and password to sign in.')
    } catch (err) {
      setCloudConfig(previousConfig)
      setError(err instanceof Error ? err.message : 'Could not connect to the cloud.')
    }
    setChecking(false)
  }

  const brand = (
    <div className="mb-6 flex flex-col items-center gap-3 text-center">
      {db.settings.general.logo ? (
        <img
          src={db.settings.general.logo}
          alt={db.settings.general.orgName}
          className="size-12 rounded-xl object-cover"
        />
      ) : (
        <span className="flex size-12 items-center justify-center rounded-xl bg-primary text-primary-foreground">
          <Sprout className="size-6" />
        </span>
      )}
      <div>
        <h1 className="text-lg font-extrabold tracking-tight">
          {db.settings.general.orgName || 'Kikundi Microfinance System'}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {mode === 'login'
            ? 'Sign in with your phone number and password'
            : setupStep === 'form'
              ? 'Create an account for your group'
              : 'Confirm your e-mail address'}
        </p>
      </div>
    </div>
  )

  if (mode === 'setup') {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-sidebar px-4 py-8">
        <div className="w-full max-w-md rounded-2xl bg-card p-8 shadow-xl">
          {brand}
          {setupStep === 'form' ? (
            <form onSubmit={sendCode} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="su-name">Full name of admin</Label>
                <Input
                  id="su-name"
                  value={setup.fullName}
                  onChange={setField('fullName')}
                  placeholder="e.g. Juma Abdallah"
                  autoFocus
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="su-group">Name of group (kikundi)</Label>
                <Input
                  id="su-group"
                  value={setup.groupName}
                  onChange={setField('groupName')}
                  placeholder="e.g. Umoja Group"
                  required
                />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="su-phone">Admin phone (login)</Label>
                  <Input
                    id="su-phone"
                    type="tel"
                    value={setup.phone}
                    onChange={setField('phone')}
                    placeholder="+255 ..."
                    autoComplete="username"
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="su-date">Group start date</Label>
                  <Input
                    id="su-date"
                    type="date"
                    value={setup.startDate}
                    onChange={setField('startDate')}
                    required
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="su-email">E-mail (for verification code)</Label>
                <Input
                  id="su-email"
                  type="email"
                  value={setup.email}
                  onChange={setField('email')}
                  placeholder="admin@example.com"
                  required
                />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="su-pw">Admin password</Label>
                  <Input
                    id="su-pw"
                    type="password"
                    value={setup.password}
                    onChange={setField('password')}
                    placeholder="••••••••"
                    autoComplete="new-password"
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="su-pw2">Confirm password</Label>
                  <Input
                    id="su-pw2"
                    type="password"
                    value={setup.confirm}
                    onChange={setField('confirm')}
                    placeholder="••••••••"
                    autoComplete="new-password"
                    required
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="su-logo">Group logo (optional)</Label>
                <div className="flex items-center gap-3">
                  {setup.logo && (
                    <img
                      src={setup.logo}
                      alt="Group logo preview"
                      className="size-10 rounded-lg object-cover"
                    />
                  )}
                  <Input id="su-logo" type="file" accept="image/*" onChange={pickLogo} />
                </div>
                <p className="text-xs text-muted-foreground">
                  Shown in the sidebar brand of the system.
                </p>
              </div>
              {error && <p className="text-sm font-medium text-destructive">{error}</p>}
              <Button type="submit" className="w-full">
                <MailCheck className="size-4" />
                Send verification code
              </Button>
              <p className="text-center text-xs text-muted-foreground">
                Starting a new group account begins with empty data.
              </p>
            </form>
          ) : (
            <form onSubmit={createAccount} className="space-y-4">
              <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
                <p>
                  A verification code was sent to <strong>{setup.email}</strong>.
                </p>
                <p className="mt-1 text-muted-foreground">
                  Demo mode: no e-mail server is connected, so your code is shown here —{' '}
                  <strong className="tracking-widest text-foreground">{sentCode}</strong>
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="su-code">Verification code</Label>
                <Input
                  id="su-code"
                  inputMode="numeric"
                  value={codeInput}
                  onChange={(e) => {
                    setCodeInput(e.target.value)
                    setError('')
                  }}
                  placeholder="6-digit code"
                  autoFocus
                  required
                />
                {error && <p className="text-sm font-medium text-destructive">{error}</p>}
              </div>
              <Button type="submit" className="w-full" disabled={checking || !codeInput.trim()}>
                <Lock className="size-4" />
                {checking ? 'Creating…' : 'Create account'}
              </Button>
              <button
                type="button"
                onClick={() => {
                  setSetupStep('form')
                  setError('')
                }}
                className="w-full text-center text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                Back to edit details
              </button>
            </form>
          )}
          <div className="mt-5 text-center">
            <button
              type="button"
              onClick={() => {
                setMode('login')
                setError('')
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              Back to sign in
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-sidebar px-4">
      <div className="w-full max-w-sm rounded-2xl bg-card p-8 shadow-xl">
        {brand}
        <form onSubmit={submit} className="space-y-4">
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
              autoComplete="current-password"
            />
            {error && <p className="text-sm font-medium text-destructive">{error}</p>}
          </div>
          <Button type="submit" className="w-full" disabled={checking || !password || !phone.trim()}>
            <Lock className="size-4" />
            {checking ? 'Checking…' : 'Log in'}
          </Button>
        </form>
        {showCloudSetup && (
          <form onSubmit={connectCloudOnThisDevice} className="mt-4 space-y-3 rounded-lg border p-4">
            <p className="text-xs text-muted-foreground">
              Enter the same Supabase Project URL and anon public key used by the original device.
            </p>
            <div className="space-y-2">
              <Label htmlFor="login-cloud-url">Supabase Project URL</Label>
              <Input
                id="login-cloud-url"
                value={cloudForm.url}
                onChange={(e) => setCloudForm((f) => ({ ...f, url: e.target.value }))}
                placeholder="https://abcdefgh.supabase.co"
                autoComplete="url"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="login-cloud-key">Anon (public) key</Label>
              <Input
                id="login-cloud-key"
                value={cloudForm.anonKey}
                onChange={(e) => setCloudForm((f) => ({ ...f, anonKey: e.target.value }))}
                autoComplete="off"
              />
            </div>
            <Button type="submit" className="w-full" disabled={checking}>
              {checking ? 'Connecting…' : 'Connect cloud'}
            </Button>
          </form>
        )}
        <div className="mt-5 text-center">
          <button
            type="button"
            onClick={() => {
              setShowCloudSetup((show) => !show)
              setError('')
            }}
            className="mb-3 block w-full text-center text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            {showCloudSetup ? 'Hide cloud setup' : 'Set up Cloud Sync on this device'}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('setup')
              setSetupStep('form')
              setError('')
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            <UserRoundCog className="size-3.5" /> New group? Set up an account
          </button>
        </div>
      </div>
    </div>
  )
}
