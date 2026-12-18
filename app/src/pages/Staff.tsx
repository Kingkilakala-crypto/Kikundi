import { useState } from 'react'
import { Pencil, Plus, Trash2, UserCog } from 'lucide-react'
import { toast } from 'sonner'
import { useStore } from '@/lib/store'
import { useAuth, isElevated } from '@/lib/auth'
import { fmtDate, fmtMoney, todayISO } from '@/lib/format'
import type { StaffMember } from '@/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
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

const emptyForm = { name: '', role: '', phone: '', email: '', salary: '', hiredAt: todayISO(), active: true }

export default function Staff() {
  const { db, addStaff, updateStaff, deleteStaff } = useStore()
  const { role } = useAuth()
  const full = isElevated(role)
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<StaffMember | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [toDelete, setToDelete] = useState<StaffMember | null>(null)

  const openAdd = () => {
    setEditing(null)
    setForm(emptyForm)
    setOpen(true)
  }

  const openEdit = (s: StaffMember) => {
    setEditing(s)
    setForm({
      name: s.name,
      role: s.role,
      phone: s.phone,
      email: s.email,
      salary: String(s.salary),
      hiredAt: s.hiredAt,
      active: s.active,
    })
    setOpen(true)
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const salary = Number(form.salary) || 0
    if (!form.name.trim()) return toast.error('Name is required')
    if (!form.role.trim()) return toast.error('Role is required')
    if (salary < 0) return toast.error('Salary cannot be negative')
    const payload = { ...form, salary }
    if (editing) {
      updateStaff(editing.id, payload)
      toast.success('Staff record updated')
    } else {
      addStaff(payload)
      toast.success('Staff member added')
    }
    setOpen(false)
  }

  // ---- export ----
  const exportHead = ['Name', 'Role', 'Phone', 'Email', 'Salary / month', 'Hired', 'Status']
  const exportRows = () =>
    db.staff.map((s) => [
      s.name, s.role, s.phone, s.email, s.salary, fmtDate(s.hiredAt), s.active ? 'Active' : 'Inactive',
    ])
  const exportCsv = () => downloadCsv(`staff-${dateSlug()}.csv`, exportHead, exportRows())
  const exportPdf = () =>
    downloadPdf(
      `${db.settings.general.orgName} — Staff`,
      `${db.staff.length} staff members`,
      `staff-${dateSlug()}.pdf`,
      exportHead,
      exportRows().map((r) => ({ cells: r })),
    )

  const payroll = db.staff.filter((s) => s.active).reduce((sum, s) => sum + s.salary, 0)

  return (
    <div>
      <PageHeader
        title="Staff"
        description={`Team records and monthly payroll (${fmtMoney(payroll)} / month for active staff).`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <ExportMenu onExcel={exportCsv} onPdf={exportPdf} onPrint={() => window.print()} />
            {full && (
              <Button onClick={openAdd}>
                <Plus className="size-4" /> Add staff
              </Button>
            )}
          </div>
        }
      />

      {db.staff.length === 0 ? (
        <EmptyState
          icon={<UserCog className="size-6" />}
          title="No staff records yet"
          hint="Add your team — manager, loan officers, accountant — to keep their records in one place."
          action={
            <div className="flex flex-wrap items-center gap-2">
            <ExportMenu onExcel={exportCsv} onPdf={exportPdf} onPrint={() => window.print()} />
            {full && (
              <Button onClick={openAdd}>
                <Plus className="size-4" /> Add staff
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
                <TableHead>Role</TableHead>
                <TableHead className="max-md:hidden">Phone</TableHead>
                <TableHead className="max-lg:hidden">Email</TableHead>
                <TableHead className="text-right">Salary / month</TableHead>
                <TableHead className="max-md:hidden">Hired</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {db.staff.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="font-medium">{s.name}</TableCell>
                  <TableCell>{s.role}</TableCell>
                  <TableCell className="nums max-md:hidden">{s.phone || '—'}</TableCell>
                  <TableCell className="max-lg:hidden">{s.email || '—'}</TableCell>
                  <TableCell className="nums text-right">{fmtMoney(s.salary)}</TableCell>
                  <TableCell className="max-md:hidden">{fmtDate(s.hiredAt)}</TableCell>
                  <TableCell>
                    <Badge variant={s.active ? 'default' : 'secondary'}>
                      {s.active ? 'Active' : 'Inactive'}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    {full && (
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="icon" onClick={() => openEdit(s)} aria-label={`Edit ${s.name}`}>
                          <Pencil className="size-4" />
                        </Button>
                        <Button variant="ghost" size="icon" onClick={() => setToDelete(s)} aria-label={`Delete ${s.name}`}>
                          <Trash2 className="size-4 text-destructive" />
                        </Button>
                      </div>
                    )}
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
            <DialogTitle>{editing ? 'Edit staff record' : 'Add staff member'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="st-name">Full name *</Label>
                <Input
                  id="st-name"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  autoFocus
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="st-role">Role *</Label>
                <Input
                  id="st-role"
                  value={form.role}
                  onChange={(e) => setForm({ ...form, role: e.target.value })}
                  placeholder="e.g. Loan Officer"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="st-phone">Phone</Label>
                <Input
                  id="st-phone"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="+255 ..."
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="st-email">Email</Label>
                <Input
                  id="st-email"
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="st-salary">Monthly salary (TZS)</Label>
                <Input
                  id="st-salary"
                  type="number"
                  min="0"
                  value={form.salary}
                  onChange={(e) => setForm({ ...form, salary: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="st-hired">Date hired</Label>
                <Input
                  id="st-hired"
                  type="date"
                  value={form.hiredAt}
                  onChange={(e) => setForm({ ...form, hiredAt: e.target.value })}
                />
              </div>
            </div>
            <div className="flex items-center justify-between rounded-lg border px-3 py-2.5">
              <Label htmlFor="st-active" className="cursor-pointer">Currently employed</Label>
              <Switch
                id="st-active"
                checked={form.active}
                onCheckedChange={(v) => setForm({ ...form, active: v })}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">{editing ? 'Save changes' : 'Add staff'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={`Remove ${toDelete?.name}?`}
        description="The staff record will be removed. This cannot be undone."
        onConfirm={() => {
          if (toDelete) {
            deleteStaff(toDelete.id)
            toast.success('Staff record removed')
          }
          setToDelete(null)
        }}
      />
    </div>
  )
}
