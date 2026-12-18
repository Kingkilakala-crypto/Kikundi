import { useState } from 'react'
import { Pencil, Plus, Trash2, Truck, UserRound } from 'lucide-react'
import { toast } from 'sonner'
import { useStore } from '@/lib/store'
import { useAuth, isElevated } from '@/lib/auth'
import { fmtDate } from '@/lib/format'
import type { Contact, ContactKind } from '@/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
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
import AccountingTabs from '@/components/AccountingTabs'
import { ConfirmDialog, EmptyState, PageHeader } from '@/components/common'
import { ExportMenu } from '@/components/ExportMenu'
import { dateSlug, downloadCsv, downloadPdf } from '@/lib/exporters'

const emptyForm = { name: '', phone: '', email: '', address: '' }

export default function Contacts({ kind }: { kind: ContactKind }) {
  const { db, addContact, updateContact, deleteContact } = useStore()
  const { role } = useAuth()
  const full = isElevated(role)
  const isSupplier = kind === 'supplier'
  const title = isSupplier ? 'Suppliers' : 'Customers'
  const singular = isSupplier ? 'supplier' : 'customer'

  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Contact | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [toDelete, setToDelete] = useState<Contact | null>(null)

  const list = db.contacts.filter((c) => c.kind === kind)

  // ---- export ----
  const exportHead = ['Name', 'Phone', 'Email', 'Address', 'Added']
  const exportRows = () => list.map((c) => [c.name, c.phone, c.email, c.address, fmtDate(c.createdAt)])
  const exportCsv = () => downloadCsv(`${kind}s-${dateSlug()}.csv`, exportHead, exportRows())
  const exportPdf = () =>
    downloadPdf(
      `${db.settings.general.orgName} — ${title}`,
      `${list.length} ${title.toLowerCase()}`,
      `${kind}s-${dateSlug()}.pdf`,
      exportHead,
      exportRows().map((r) => ({ cells: r })),
    )


  const openAdd = () => {
    setEditing(null)
    setForm(emptyForm)
    setOpen(true)
  }

  const openEdit = (c: Contact) => {
    setEditing(c)
    setForm({ name: c.name, phone: c.phone, email: c.email, address: c.address })
    setOpen(true)
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.name.trim()) return toast.error(`The ${singular} name is required`)
    if (editing) {
      updateContact(editing.id, {
        name: form.name.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        address: form.address.trim(),
      })
      toast.success(`${isSupplier ? 'Supplier' : 'Customer'} updated`)
    } else {
      addContact({
        kind,
        name: form.name.trim(),
        phone: form.phone.trim(),
        email: form.email.trim(),
        address: form.address.trim(),
      })
      toast.success(`${isSupplier ? 'Supplier' : 'Customer'} "${form.name.trim()}" saved`)
    }
    setOpen(false)
  }

  return (
    <div>
      <AccountingTabs />
      <PageHeader
        title={title}
        description={
          isSupplier
            ? 'People and businesses you pay — usable in expenses and journal entries.'
            : 'People and businesses who pay you — usable in journal entries.'
        }
        action={
          <div className="flex flex-wrap items-center gap-2">
            <ExportMenu onExcel={exportCsv} onPdf={exportPdf} onPrint={() => window.print()} />
            {full && (
              <Button onClick={openAdd}>
                <Plus className="size-4" /> Add {singular}
              </Button>
            )}
          </div>
        }
      />

      {list.length === 0 ? (
        <EmptyState
          icon={isSupplier ? <Truck className="size-6" /> : <UserRound className="size-6" />}
          title={`No ${title.toLowerCase()} yet`}
          hint={`Add your first ${singular} — you can then pick them on expenses and journal entries.`}
          action={
            <div className="flex flex-wrap items-center gap-2">
            <ExportMenu onExcel={exportCsv} onPdf={exportPdf} onPrint={() => window.print()} />
            {full && (
              <Button onClick={openAdd}>
                <Plus className="size-4" /> Add {singular}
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
                <TableHead className="max-md:hidden">Email</TableHead>
                <TableHead className="max-lg:hidden">Address</TableHead>
                <TableHead className="max-md:hidden">Added</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">{c.name}</TableCell>
                  <TableCell>{c.phone || '—'}</TableCell>
                  <TableCell className="max-md:hidden">{c.email || '—'}</TableCell>
                  <TableCell className="max-lg:hidden">{c.address || '—'}</TableCell>
                  <TableCell className="max-md:hidden">{fmtDate(c.createdAt)}</TableCell>
                  <TableCell className="text-right">
                    {full && (
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => openEdit(c)}
                          aria-label={`Edit ${c.name}`}
                        >
                          <Pencil className="size-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => setToDelete(c)}
                          aria-label={`Delete ${c.name}`}
                        >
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

      {/* Add / edit dialog */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editing ? `Edit ${singular}` : `Add ${singular}`}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={submit} className="form-lg space-y-4">
            <div className="space-y-2">
              <Label htmlFor="c-name">Name *</Label>
              <Input
                id="c-name"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder={isSupplier ? 'e.g. TANESCO, City Office Supplies' : 'e.g. Azam Traders'}
                autoFocus
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="c-phone">Phone</Label>
                <Input
                  id="c-phone"
                  value={form.phone}
                  onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                  placeholder="+255 …"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="c-email">Email</Label>
                <Input
                  id="c-email"
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="c-address">Address</Label>
              <Input
                id="c-address"
                value={form.address}
                onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                placeholder="Street, city"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">{editing ? 'Save changes' : `Save ${singular}`}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={`Delete ${toDelete?.name}?`}
        description="The record will be removed. Past transactions keep their text as recorded."
        onConfirm={() => {
          if (toDelete) {
            deleteContact(toDelete.id)
            toast.success(`${isSupplier ? 'Supplier' : 'Customer'} deleted`)
          }
          setToDelete(null)
        }}
      />
    </div>
  )
}
