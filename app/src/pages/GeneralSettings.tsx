import { useRef, useState } from 'react'
import { Cloud, CloudOff, DatabaseBackup, Download, Save, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { useStore } from '@/lib/store'
import {
  cloudHash,
  cloudRegister,
  cloudTest,
  getCloudConfig,
  isCloudConfiguredByEnv,
  isCloudOn,
  newSalt,
  setCloudConfig,
} from '@/lib/cloud'
import { dbKey, newAccountId, registerAccount } from '@/lib/accounts'
import { loadSession, saveSession, sha256 } from '@/lib/auth'
import { todayISO } from '@/lib/format'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ConfirmDialog, PageHeader } from '@/components/common'

export default function GeneralSettings() {
  const { db, accountId, switchAccount, updateGeneralSettings, importDb, resetAll } = useStore()
  const g = db.settings.general

  // ---- Kikundi profile (local state, committed on Save) ----
  const [form, setForm] = useState({ ...g })
  const [dirty, setDirty] = useState(false)
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm((f) => ({ ...f, [key]: e.target.value }))
    setDirty(true)
  }

  const save = (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.orgName.trim()) return toast.error('Organisation name is required')
    updateGeneralSettings({
      ...form,
      orgName: form.orgName.trim(),
      phone: form.phone.trim(),
      email: form.email.trim(),
      address: form.address.trim(),
      regNumber: form.regNumber.trim(),
      tin: form.tin.trim(),
      chairperson: form.chairperson.trim(),
    })
    setDirty(false)
    toast.success('Kikundi settings saved')
  }

  // ---- Cloud sync (multi-device) ----
  const cfg = getCloudConfig()
  const cloudConfiguredByEnv = isCloudConfiguredByEnv()
  const [cloudForm, setCloudForm] = useState({ url: cfg?.url ?? '', anonKey: cfg?.anonKey ?? '' })
  const [cloudOn, setCloudOn] = useState(isCloudOn())
  const [testing, setTesting] = useState(false)
  const [migrationPassword, setMigrationPassword] = useState('')
  const currentSession = loadSession()
  const needsCloudMigration = Boolean(
    db.admin && currentSession?.role === 'master' && !currentSession.cloudToken,
  )

  const migrateLocalAccount = async () => {
    const session = loadSession()
    if (!db.admin || session?.role !== 'master' || session.cloudToken) {
      throw new Error('Sign in as the admin on the original device to migrate this account.')
    }
    if (!migrationPassword) {
      throw new Error('Enter the current admin password to migrate this account.')
    }
    if ((await sha256(migrationPassword)) !== db.admin.password) {
      throw new Error('The admin password is incorrect.')
    }

    const salt = newSalt()
    const hash = await cloudHash(salt, migrationPassword)
    const name = db.settings.general.orgName.trim() || 'Kikundi Microfinance'
    const phone = db.admin.phone.replace(/\s+/g, '')
    let cloudAccountId = accountId
    let result = await cloudRegister({
      accountId: cloudAccountId,
      name,
      email: db.admin.email,
      phone,
      salt,
      hash,
      data: db,
    })
    if (result.error === 'id-taken') {
      cloudAccountId = newAccountId()
      result = await cloudRegister({
        accountId: cloudAccountId,
        name,
        email: db.admin.email,
        phone,
        salt,
        hash,
        data: db,
      })
    }
    if (result.error === 'phone-taken') {
      throw new Error(
        'This phone number is already registered in this cloud project. No local data was changed.',
      )
    }
    if (!result.token || !result.account_id) {
      throw new Error('Could not publish the account to the cloud. Please try again.')
    }

    if (result.account_id !== accountId) {
      registerAccount({ id: result.account_id, name, createdAt: todayISO() })
      localStorage.setItem(dbKey(result.account_id), JSON.stringify(db))
    }
    saveSession({
      ...session,
      accountId: result.account_id,
      cloudToken: result.token,
    })
    if (result.account_id !== accountId) switchAccount(result.account_id)
  }

  const saveCloud = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!cloudForm.url.trim() || !cloudForm.anonKey.trim()) {
      return toast.error('Enter the Supabase URL and anon key')
    }
    setTesting(true)
    setCloudConfig({ url: cloudForm.url.trim(), anonKey: cloudForm.anonKey.trim() })
    try {
      await cloudTest()
      setCloudOn(true)
    } catch (err) {
      setCloudConfig(null)
      setCloudOn(false)
      toast.error(err instanceof Error ? err.message : 'Could not connect to the cloud')
      setTesting(false)
      return
    }

    if (needsCloudMigration && migrationPassword) {
      try {
        await migrateLocalAccount()
        setMigrationPassword('')
        toast.success('Cloud connected and existing account data published.')
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Could not publish the existing account')
      }
    } else if (needsCloudMigration) {
      toast.success('Cloud connected. Confirm the admin password below to publish this account.')
    } else {
      toast.success(
        'Cloud connected. The admin must publish this local account before it can be used on other devices.',
      )
    }
    setTesting(false)
  }

  const publishLocalAccount = async () => {
    setTesting(true)
    try {
      await migrateLocalAccount()
      setMigrationPassword('')
      toast.success('Existing account data published to the cloud.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not publish the existing account')
    }
    setTesting(false)
  }

  const disconnectCloud = () => {
    setCloudConfig(null)
    setCloudOn(false)
    setCloudForm({ url: '', anonKey: '' })
    toast.success('Cloud disconnected — data stays on this device only')
  }

  // ---- Backup ----
  const downloadBackup = () => {
    const payload = {
      app: 'kikundi-microfinance',
      version: 1,
      exportedAt: new Date().toISOString(),
      data: db,
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `kikundi-backup-${todayISO()}.json`
    a.click()
    URL.revokeObjectURL(url)
    toast.success('Backup downloaded — store this file somewhere safe')
  }

  // ---- Restore ----
  const fileRef = useRef<HTMLInputElement>(null)
  const [restoreConfirm, setRestoreConfirm] = useState<string | null>(null) // file text waiting for confirm

  const pickFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => setRestoreConfirm(String(reader.result))
    reader.onerror = () => toast.error('Could not read the file')
    reader.readAsText(file)
  }

  const doRestore = () => {
    if (!restoreConfirm) return
    try {
      const ok = importDb(JSON.parse(restoreConfirm))
      if (ok) toast.success('Backup restored — all data was replaced with the backup')
      else toast.error('This file is not a valid Kikundi backup')
    } catch {
      toast.error('This file is not a valid Kikundi backup')
    }
    setRestoreConfirm(null)
  }

  // ---- Delete all data ----
  const [deleteConfirm, setDeleteConfirm] = useState(false)

  return (
    <div>
      <PageHeader
        title="General Settings"
        description="Kikundi profile, data backup, restore and danger zone."
      />

      {/* Kikundi settings */}
      <Card className="mb-6 max-w-3xl">
        <CardHeader>
          <CardTitle className="text-base">Kikundi Settings</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={save} className="space-y-5">
            <div className="grid gap-5 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="gs-accid">Account ID</Label>
                <Input id="gs-accid" value={accountId} readOnly disabled />
                <p className="text-xs text-muted-foreground">
                  Unique ID of this group account on this device.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="gs-name">Kikundi / organisation name *</Label>
                <Input id="gs-name" value={form.orgName} onChange={set('orgName')} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="gs-chair">Chairperson</Label>
                <Input
                  id="gs-chair"
                  value={form.chairperson}
                  onChange={set('chairperson')}
                  placeholder="e.g. Amina Juma"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="gs-phone">Phone</Label>
                <Input id="gs-phone" value={form.phone} onChange={set('phone')} placeholder="+255 …" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="gs-email">Email</Label>
                <Input id="gs-email" type="email" value={form.email} onChange={set('email')} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="gs-address">Address</Label>
                <Input
                  id="gs-address"
                  value={form.address}
                  onChange={set('address')}
                  placeholder="P.O. Box, street, city"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="gs-founded">Date founded</Label>
                <Input id="gs-founded" type="date" value={form.foundedAt} onChange={set('foundedAt')} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="gs-reg">Registration number</Label>
                <Input
                  id="gs-reg"
                  value={form.regNumber}
                  onChange={set('regNumber')}
                  placeholder="e.g. SACCOS reg. no."
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="gs-tin">TIN (tax identification number)</Label>
                <Input id="gs-tin" value={form.tin} onChange={set('tin')} placeholder="e.g. 123-456-789" />
              </div>
            </div>
            <div className="flex items-center gap-3">
              <Button type="submit" disabled={!dirty}>
                <Save className="size-4" /> Save settings
              </Button>
              {dirty && <span className="text-sm text-amber-600">Unsaved changes</span>}
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Cloud sync (multi-device) */}
      <Card className="mb-6 max-w-3xl">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Cloud className="size-4" /> Cloud Sync — use the system on many devices
          </CardTitle>
        </CardHeader>
        <CardContent>
          {cloudOn ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary/5 p-4">
              <div>
                <p className="text-sm font-semibold text-primary">Cloud sync is ON</p>
                <p className="text-sm text-muted-foreground">
                  {cloudConfiguredByEnv
                    ? 'Configured by deployment environment variables and available on all devices.'
                    : 'This device is connected. Other devices need the same Supabase project settings before signing in.'}
                </p>
                {!cloudConfiguredByEnv && (
                  <div className="mt-3 space-y-1 break-all text-xs text-muted-foreground">
                    <p>Project URL: {getCloudConfig()?.url}</p>
                    <p>Anon public key: {getCloudConfig()?.anonKey}</p>
                  </div>
                )}
              </div>
              {!cloudConfiguredByEnv && (
                <Button variant="outline" onClick={disconnectCloud}>
                  <CloudOff className="size-4" /> Disconnect
                </Button>
              )}
              {needsCloudMigration && (
                <div className="w-full space-y-3 rounded-lg border p-4">
                  <p className="text-sm text-muted-foreground">
                    This account was created on this device and is not yet in the cloud. Enter the
                    current admin password to publish its records and enable sign-in on other
                    devices. Existing member login passwords must be reset by the admin after
                    publishing.
                  </p>
                  <div className="space-y-2">
                    <Label htmlFor="cloud-migration-password">Current admin password</Label>
                    <Input
                      id="cloud-migration-password"
                      type="password"
                      autoComplete="current-password"
                      value={migrationPassword}
                      onChange={(e) => setMigrationPassword(e.target.value)}
                    />
                  </div>
                  <Button
                    type="button"
                    onClick={publishLocalAccount}
                    disabled={testing || !migrationPassword}
                  >
                    {testing ? 'Publishing…' : 'Publish account to cloud'}
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <form onSubmit={saveCloud} className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Connect your Supabase project so accounts, members and all records are shared
                between every phone and computer. First run the included supabase-schema.sql in
                Supabase SQL Editor, then paste the Project URL and anon public key from your
                project settings.
              </p>
              <div className="grid gap-5 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="cloud-url">Supabase Project URL</Label>
                  <Input
                    id="cloud-url"
                    value={cloudForm.url}
                    onChange={(e) => setCloudForm((f) => ({ ...f, url: e.target.value }))}
                    placeholder="https://abcdefgh.supabase.co"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="cloud-key">Anon (public) key</Label>
                  <Input
                    id="cloud-key"
                    value={cloudForm.anonKey}
                    onChange={(e) => setCloudForm((f) => ({ ...f, anonKey: e.target.value }))}
                    placeholder="eyJhbGciOi…"
                  />
                </div>
              </div>
              {needsCloudMigration && (
                <div className="space-y-2">
                  <Label htmlFor="cloud-migration-password">Current admin password</Label>
                  <Input
                    id="cloud-migration-password"
                    type="password"
                    autoComplete="current-password"
                    value={migrationPassword}
                    onChange={(e) => setMigrationPassword(e.target.value)}
                    placeholder="Required to publish your existing account"
                  />
                </div>
              )}
              <Button type="submit" disabled={testing}>
                <Cloud className="size-4" /> {testing ? 'Testing connection…' : 'Connect cloud'}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>

      {/* Data & backup */}
      <Card className="mb-6 max-w-3xl">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <DatabaseBackup className="size-4" /> Data &amp; Backup
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
            <div>
              <p className="text-sm font-semibold">Save data as backup</p>
              <p className="text-sm text-muted-foreground">
                Download all records (members, loans, shares, accounts, journal, settings) as a
                backup file you can keep in external storage.
              </p>
            </div>
            <Button variant="outline" onClick={downloadBackup}>
              <Download className="size-4" /> Download backup (.json)
            </Button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
            <div>
              <p className="text-sm font-semibold">Restore from backup</p>
              <p className="text-sm text-muted-foreground">
                Choose a Kikundi backup file (.json) to put the saved data back. This replaces all
                current records.
              </p>
            </div>
            <Button variant="outline" onClick={() => fileRef.current?.click()}>
              <Upload className="size-4" /> Choose backup file…
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={pickFile}
            />
          </div>
        </CardContent>
      </Card>

      {/* Danger zone */}
      <Card className="max-w-3xl border-destructive/40">
        <CardHeader>
          <CardTitle className="text-base text-destructive">Danger Zone</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold">Delete all data</p>
              <p className="text-sm text-muted-foreground">
                Permanently erase every record in this system — members, loans, shares, accounts,
                journal entries and settings. Download a backup first if you may need the data
                again.
              </p>
            </div>
            <Button variant="destructive" onClick={() => setDeleteConfirm(true)}>
              <Trash2 className="size-4" /> Delete all data…
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Restore confirmation */}
      <ConfirmDialog
        open={restoreConfirm !== null}
        onOpenChange={(o) => !o && setRestoreConfirm(null)}
        title="Restore this backup?"
        description="All current records will be replaced by the data in the backup file. This cannot be undone."
        onConfirm={doRestore}
        confirmLabel="Restore backup"
        destructive={false}
      />

      {/* Delete-all confirmation */}
      <ConfirmDialog
        open={deleteConfirm}
        onOpenChange={setDeleteConfirm}
        title="Delete ALL data?"
        description="Every member, loan, share record, account, journal entry and setting will be permanently erased. This cannot be undone. Consider downloading a backup first."
        onConfirm={() => {
          resetAll()
          setDeleteConfirm(false)
          toast.success('All data has been deleted')
        }}
      />
    </div>
  )
}
