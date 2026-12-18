import { useState } from 'react'
import { Eye, Pencil, Plus, Trash2, Users } from 'lucide-react'
import { toast } from 'sonner'
import { useStore } from '@/lib/store'
import { findPhone } from '@/lib/accounts'
import { useAuth, isElevated, ROLE_LABELS, sha256, loadSession } from '@/lib/auth'
import { cloudHash, cloudMemberDelete, cloudMemberUpsert, isCloudOn, newSalt } from '@/lib/cloud'
import { fmtDate, todayISO } from '@/lib/format'
import type { Member, MemberRole } from '@/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { ConfirmDialog, EmptyState, PageHeader } from '@/components/common'
import { ExportMenu } from '@/components/ExportMenu'
import { dateSlug, downloadCsv, downloadPdf } from '@/lib/exporters'

interface MemberForm {
  name: string
  phone: string
  nationalId: string
  joinedAt: string
  active: boolean
  role: MemberRole
  password: string // blank while editing = keep the current password
}

const emptyForm: MemberForm = {
  name: '',
  phone: '',
  nationalId: '',
  joinedAt: todayISO(),
  active: true,
  role: 'member',
  password: '',
}

export default function Members() {
  const { db, accountId, addMember, updateMember, deleteMember } = useStore()
  const { role: authRole, memberId: authMemberId } = useAuth()
  const full = isElevated(authRole)
  const ownMemberId = authRole === 'member' ? authMemberId : undefined
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Member | null>(null)
  const [form, setForm] = useState<MemberForm>(emptyForm)
  const [toDelete, setToDelete] = useState<Member | null>(null)
  const [viewing, setViewing] = useState<Member | null>(null)

  const openAdd = () => {
    setEditing(null)
    setForm(emptyForm)
    setOpen(true)
  }

  const openEdit = (m: Member) => {
    setEditing(m)
    setForm({ name: m.name, phone: m.phone, nationalId: m.nationalId, joinedAt: m.joinedAt, active: m.active, role: m.role, password: '' })
    setOpen(true)
  }

  const phoneTaken = (phone: string, excludeId?: string): string | null => {
    const digits = (p: string) => p.replace(/\s+/g, '')
    // within this account: the admin phone and other members
    if (db.admin && digits(db.admin.phone) === digits(phone)) {
      return 'This phone number belongs to the admin account'
    }
    if (
      db.members.some(
        (m) => m.id !== excludeId && m.phone.trim() !== '' && digits(m.phone) === digits(phone),
      )
    ) {
      return 'Another member already uses this phone number'
    }
    // across all other group accounts on this device
    const hit = findPhone(phone, { excludeAccountId: accountId, excludeMemberId: excludeId })
    if (hit) return `This phone number is already used in the account "${hit.accountName}"`
    return null
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (editing && !full && editing.id !== ownMemberId) {
      toast.error('You can only edit your own member profile')
      return
    }
    if (!form.name.trim()) {
      toast.error('Member name is required')
      return
    }
    if (!form.phone.trim()) {
      toast.error('Phone number is required — it is used to log in')
      return
    }
    const phoneError = phoneTaken(form.phone, editing?.id)
    if (phoneError) {
      toast.error(phoneError)
      return
    }
    if (!editing && !form.password) {
      toast.error('Set a login password for this member')
      return
    }
    const payload: Omit<Member, 'id'> = {
      name: form.name,
      phone: form.phone,
      nationalId: form.nationalId,
      joinedAt: full ? form.joinedAt : (editing?.joinedAt ?? form.joinedAt),
      active: full ? form.active : (editing?.active ?? true),
      role: full ? form.role : (editing?.role ?? 'member'),
      ...(form.password ? { password: await sha256(form.password) } : {}),
    }
    let memberId: string
    if (editing) {
      updateMember(editing.id, payload)
      memberId = editing.id
      toast.success('Member updated')
    } else {
      memberId = addMember(payload)
      toast.success('Member added')
    }
    setOpen(false)
    // multi-device: keep the member's cloud login in sync (new password only when set)
    const s = loadSession()
    if (s?.cloudToken && isCloudOn()) {
      const salt = form.password ? newSalt() : ''
      const hash = form.password ? await cloudHash(salt, form.password) : ''
      cloudMemberUpsert(s.cloudToken, {
        memberId,
        phone: form.phone.replace(/\s+/g, ''),
        salt,
        hash,
        role: form.role,
        active: form.active,
        name: form.name.trim(),
      })
        .then((r) => {
          if (r.error) toast.error('Cloud: could not sync this member login')
        })
        .catch(() => toast.error('Cloud: could not sync this member login'))
    }
  }

  const confirmDelete = () => {
    if (!toDelete) return
    const err = deleteMember(toDelete.id)
    if (err) toast.error(err)
    else {
      toast.success('Member removed')
      const s = loadSession()
      if (s?.cloudToken && isCloudOn()) {
        cloudMemberDelete(s.cloudToken, toDelete.id).catch(() => {})
      }
    }
    setToDelete(null)
  }

  // ---- export ----
  const exportHead = ['Name', 'Phone', 'National ID', 'Joined', 'Shares', 'Role', 'Status']
  const exportRows = () =>
    db.members.map((m) => [
      m.name, m.phone, m.nationalId, fmtDate(m.joinedAt), sharesOf(m.id), ROLE_LABELS[m.role], m.active ? 'Active' : 'Inactive',
    ])
  const exportCsv = () => downloadCsv(`members-${dateSlug()}.csv`, exportHead, exportRows())
  const exportPdf = () =>
    downloadPdf(
      `${db.settings.general.orgName} — Members`,
      `${db.members.length} members`,
      `members-${dateSlug()}.pdf`,
      exportHead,
      exportRows().map((r) => ({ cells: r })),
    )

  const sharesOf = (id: string) =>
    db.shares.filter((t) => t.memberId === id).reduce((s, t) => s + t.shares, 0)

  return (
    <div>
      <PageHeader
        title="Members"
        description="People who belong to the group and hold shares or loans."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <ExportMenu onExcel={exportCsv} onPdf={exportPdf} onPrint={() => window.print()} />
            {full && (
              <Button onClick={openAdd}>
                <Plus className="size-4" /> Add member
              </Button>
            )}
          </div>
        }
      />

      {db.members.length === 0 ? (
        <EmptyState
          icon={<Users className="size-6" />}
          title="No members yet"
          hint="Add your first member to start recording shares and loans."
          action={
            <div className="flex flex-wrap items-center gap-2">
            <ExportMenu onExcel={exportCsv} onPdf={exportPdf} onPrint={() => window.print()} />
            {full && (
              <Button onClick={openAdd}>
                <Plus className="size-4" /> Add member
              </Button>
            )}
          </div>
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Phone</TableHead>
                <TableHead className="max-md:hidden">National ID</TableHead>
                <TableHead className="max-md:hidden">Joined</TableHead>
                <TableHead className="text-right">Shares</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {db.members.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="font-medium">{m.name}</TableCell>
                  <TableCell className="nums">{m.phone || '—'}</TableCell>
                  <TableCell className="nums max-md:hidden">{m.nationalId || '—'}</TableCell>
                  <TableCell className="max-md:hidden">{fmtDate(m.joinedAt)}</TableCell>
                  <TableCell className="nums text-right">{sharesOf(m.id)}</TableCell>
                  <TableCell>
                    <Badge variant="outline">{ROLE_LABELS[m.role]}</Badge>
                  </TableCell>
                  <TableCell>
                    <Badge variant={m.active ? 'default' : 'secondary'}>
                      {m.active ? 'Active' : 'Inactive'}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="sm" onClick={() => setViewing(m)}>
                        <Eye className="size-4" /> View
                      </Button>
                      {ownMemberId === m.id && (
                        <Button variant="ghost" size="sm" onClick={() => openEdit(m)}>
                          <Pencil className="size-4" /> Edit
                        </Button>
                      )}
                      {full && (
                        <>
                          <Button variant="ghost" size="sm" onClick={() => openEdit(m)}>
                            <Pencil className="size-4" /> Edit
                          </Button>
                          <Button variant="ghost" size="icon" onClick={() => setToDelete(m)} aria-label={`Delete ${m.name}`}>
                            <Trash2 className="size-4 text-destructive" />
                          </Button>
                        </>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit member' : 'Add member'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="m-name">Full name *</Label>
              <Input
                id="m-name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Amina Juma"
                autoFocus
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="m-phone">Phone (used to log in) *</Label>
                <Input
                  id="m-phone"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="+255 ..."
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="m-nid">National ID</Label>
                <Input
                  id="m-nid"
                  value={form.nationalId}
                  onChange={(e) => setForm({ ...form, nationalId: e.target.value })}
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {full && (
                <div className="space-y-2">
                  <Label>Status (permissions) *</Label>
                  <Select
                    value={form.role}
                    onValueChange={(v) => setForm({ ...form, role: v as MemberRole })}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="member">Normal member</SelectItem>
                      <SelectItem value="chairperson">Chairperson</SelectItem>
                      <SelectItem value="secretary">Secretary</SelectItem>
                      <SelectItem value="accountant">Accountant</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="m-password">
                  Login password {editing ? '' : '*'}
                </Label>
                <Input
                  id="m-password"
                  type="password"
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  placeholder={editing ? 'Leave blank to keep current' : 'e.g. member123'}
                  autoComplete="new-password"
                />
              </div>
            </div>
            {full && form.role === 'member' && (
              <p className="text-xs text-muted-foreground">
                Normal members can only view. In Receive Payment they may add and edit payments,
                but those stay pending until an Accountant approves them.
              </p>
            )}
            {full && (
              <>
                <div className="space-y-2">
                  <Label htmlFor="m-joined">Date joined</Label>
                  <Input
                    id="m-joined"
                    type="date"
                    value={form.joinedAt}
                    onChange={(e) => setForm({ ...form, joinedAt: e.target.value })}
                  />
                </div>
                <div className="flex items-center justify-between rounded-lg border px-3 py-2.5">
                  <Label htmlFor="m-active" className="cursor-pointer">Active member</Label>
                  <Switch
                    id="m-active"
                    checked={form.active}
                    onCheckedChange={(v) => setForm({ ...form, active: v })}
                  />
                </div>
              </>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">{editing ? 'Save changes' : 'Add member'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={viewing !== null} onOpenChange={(isOpen) => !isOpen && setViewing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{viewing?.name ?? 'Member details'}</DialogTitle>
          </DialogHeader>
          {viewing && (
            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <p className="text-muted-foreground">Phone</p>
                <p className="font-medium">{viewing.phone || '—'}</p>
              </div>
              <div>
                <p className="text-muted-foreground">National ID</p>
                <p className="font-medium">{viewing.nationalId || '—'}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Date joined</p>
                <p className="font-medium">{fmtDate(viewing.joinedAt)}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Shares</p>
                <p className="font-medium">{sharesOf(viewing.id)}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Role</p>
                <p className="font-medium">{ROLE_LABELS[viewing.role]}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Status</p>
                <p className="font-medium">{viewing.active ? 'Active' : 'Inactive'}</p>
              </div>
            </div>
          )}
          <DialogFooter>
            {viewing && (full || viewing.id === ownMemberId) && (
              <Button
                type="button"
                onClick={() => {
                  openEdit(viewing)
                  setViewing(null)
                }}
              >
                <Pencil className="size-4" /> Edit member
              </Button>
            )}
            <Button type="button" variant="outline" onClick={() => setViewing(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={`Remove ${toDelete?.name}?`}
        description="The member will be removed from the register. This cannot be undone."
        onConfirm={confirmDelete}
      />
    </div>
  )
}
