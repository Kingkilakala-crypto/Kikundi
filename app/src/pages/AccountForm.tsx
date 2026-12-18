import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { useStore } from '@/lib/store'
import { TYPE_GROUPS, detailsForType } from '@/lib/accounting'
import { loadCoaSettings } from '@/lib/coaSettings'
import type { AccountType } from '@/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Card, CardContent } from '@/components/ui/card'
import AccountingTabs from '@/components/AccountingTabs'

const GROUPS = [
  'General',
  'Operating',
  'Investing',
  'Financing',
  'Income Taxes',
  'Discontinued Operations',
]

const emptyForm = {
  name: '',
  number: '',
  description: '',
  type: '' as AccountType | '',
  detailType: '',
  isSub: false,
  parentId: '',
  group: 'General',
  active: 'Yes',
}

export default function AccountForm() {
  const { id } = useParams()
  const isEdit = Boolean(id)
  const { db, addAccount, updateAccount } = useStore()
  const navigate = useNavigate()
  const [form, setForm] = useState(emptyForm)
  const accountNumbersOn = loadCoaSettings().accountNumbers
  const descriptionOn = loadCoaSettings().description

  const editingAccount = isEdit ? db.accounts.find((a) => a.id === id) : undefined
  const hasChildren = isEdit && db.accounts.some((a) => a.parentId === id)

  useEffect(() => {
    if (editingAccount) {
      setForm({
        name: editingAccount.name,
        number: editingAccount.number ?? '',
        description: editingAccount.description ?? '',
        type: editingAccount.type,
        detailType: editingAccount.detailType,
        isSub: Boolean(editingAccount.parentId),
        parentId: editingAccount.parentId ?? '',
        group: editingAccount.group,
        active: editingAccount.active ? 'Yes' : 'No',
      })
    }
  }, [editingAccount])

  // Parent candidates: same account type, top-level only, never the account itself
  const parentOptions = useMemo(
    () =>
      db.accounts.filter(
        (a) => a.type === form.type && a.parentId === null && a.id !== id && a.active,
      ),
    [db.accounts, form.type, id],
  )

  // Include the account's saved detail type even if it came from an older version of the list
  const detailOptions = useMemo(() => {
    const list = form.type ? detailsForType(form.type) : []
    return form.detailType && !list.includes(form.detailType)
      ? [form.detailType, ...list]
      : list
  }, [form.type, form.detailType])

  const setType = (type: AccountType) => {
    // Radix Select fires onValueChange('') when a value is set before its items
    // register — ignore empty values or the prefill (edit mode) gets wiped out.
    if (!type) return
    setForm((f) => ({
      ...f,
      type,
      detailType: '',
      // parent list depends on type — clear any selection that no longer matches
      parentId: db.accounts.find((a) => a.id === f.parentId && a.type === type) ? f.parentId : '',
    }))
  }

  const validate = (): string | null => {
    if (!form.name.trim()) return 'Account name is required'
    if (!form.type) return 'Choose the account type'
    if (!form.detailType) return 'Choose the detail type'
    if (form.isSub && !form.parentId) return 'Choose the parent account'
    if (form.isSub) {
      const parent = db.accounts.find((a) => a.id === form.parentId)
      if (!parent || parent.type !== form.type) {
        return 'A sub-account must have the same account type as its parent'
      }
    }
    if (!form.group) return 'Choose the account group'
    return null
  }

  const save = (close: boolean) => {
    const err = validate()
    if (err) return toast.error(err)
    const payload = {
      name: form.name.trim(),
      number: form.number.trim() || undefined,
      description: form.description.trim() || undefined,
      type: form.type as AccountType,
      detailType: form.detailType,
      parentId: form.isSub ? form.parentId : null,
      group: form.group,
      active: form.active === 'Yes',
    }
    if (isEdit && id) {
      updateAccount(id, payload)
      toast.success('Account updated')
      navigate('/accounts')
      return
    }
    addAccount(payload)
    toast.success(
      form.isSub ? 'Sub-account created' : 'Account created',
    )
    if (close) navigate('/accounts')
    else setForm(emptyForm)
  }

  return (
    <div className="mx-auto max-w-4xl">
      <AccountingTabs />
      <h1 className="mb-6 text-2xl font-extrabold tracking-tight">
        {isEdit ? 'Edit Account' : 'Add Account'}
      </h1>

      <Card>
        <CardContent className="pt-6">
          <form
            className="form-lg"
            onSubmit={(e) => {
              e.preventDefault()
              save(true)
            }}
          >
            <div className="grid gap-x-8 gap-y-5 md:grid-cols-2">
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="a-name">
                  Account Name: <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="a-name"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Enter Account Name"
                  autoFocus
                />
              </div>

              {accountNumbersOn && (
                <div className="space-y-2 md:col-span-2">
                  <Label htmlFor="a-number">Account number:</Label>
                  <Input
                    id="a-number"
                    value={form.number}
                    onChange={(e) => setForm({ ...form, number: e.target.value })}
                    placeholder="e.g. 1000"
                    className="max-w-xs"
                  />
                </div>
              )}

              {descriptionOn && (
                <div className="space-y-2 md:col-span-2">
                  <Label htmlFor="a-desc">Description:</Label>
                  <Textarea
                    id="a-desc"
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    placeholder="What is this account used for?"
                    rows={3}
                    className="text-base"
                  />
                </div>
              )}

              <div className="space-y-2">
                <Label>
                  Account type: <span className="text-destructive">*</span>
                </Label>
                <Select
                  value={form.type}
                  onValueChange={(v) => setType(v as AccountType)}
                  disabled={hasChildren}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select account type" />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(TYPE_GROUPS).map(([group, types]) => (
                      <SelectGroup key={group}>
                        <SelectLabel>{group}</SelectLabel>
                        {Object.keys(types).map((t) => (
                          <SelectItem key={t} value={t}>
                            {t}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    ))}
                  </SelectContent>
                </Select>
                {hasChildren && (
                  <p className="text-xs text-muted-foreground">
                    Type cannot change while this account has sub-accounts.
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <Label>
                  Detail type: <span className="text-destructive">*</span>
                </Label>
                <Select
                  value={form.detailType}
                  onValueChange={(v) => v && setForm((f) => ({ ...f, detailType: v }))}
                  disabled={!form.type}
                >
                  <SelectTrigger>
                    <SelectValue
                      placeholder={form.type ? 'Select detail type' : 'Choose account type first'}
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {detailOptions.map((d) => (
                      <SelectItem key={d} value={d}>
                        {d}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-3 md:col-span-2">
                <div className="flex items-center gap-2.5">
                  <Checkbox
                    id="a-sub"
                    checked={form.isSub}
                    onCheckedChange={(v) => setForm({ ...form, isSub: v === true })}
                  />
                  <Label htmlFor="a-sub" className="cursor-pointer font-medium">
                    Make this a subaccount
                  </Label>
                </div>

                {form.isSub && (
                  <div className="space-y-2">
                    <Label>
                      Parent account <span className="text-destructive">*</span>
                    </Label>
                    <Select
                      value={form.parentId}
                      onValueChange={(v) => v && setForm((f) => ({ ...f, parentId: v }))}
                      disabled={!form.type}
                    >
                      <SelectTrigger>
                        <SelectValue
                          placeholder={
                            form.type ? 'Select parent account' : 'Choose account type first'
                          }
                        />
                      </SelectTrigger>
                      <SelectContent>
                        {parentOptions.length === 0 ? (
                          <div className="px-3 py-2 text-sm text-muted-foreground">
                            No {form.type || '…'} accounts available as parents
                          </div>
                        ) : (
                          parentOptions.map((a) => (
                            <SelectItem key={a.id} value={a.id}>
                              {a.name}
                            </SelectItem>
                          ))
                        )}
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground">
                      Only {form.type || 'same-type'} accounts can be parents — a sub-account must
                      have the same account type as its parent.
                    </p>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <Label>
                  Account Group : <span className="text-destructive">*</span>
                </Label>
                <Select value={form.group} onValueChange={(v) => v && setForm((f) => ({ ...f, group: v }))}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {GROUPS.map((g) => (
                      <SelectItem key={g} value={g}>
                        {g}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Active</Label>
                <Select value={form.active} onValueChange={(v) => v && setForm((f) => ({ ...f, active: v }))}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Yes">Yes</SelectItem>
                    <SelectItem value="No">No</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="mt-8 flex flex-wrap justify-end gap-3">
              {!isEdit && (
                <Button type="button" onClick={() => save(false)}>
                  Save
                </Button>
              )}
              <Button type="submit">{isEdit ? 'Save changes' : 'Save and Close'}</Button>
              <Button type="button" variant="secondary" onClick={() => navigate('/accounts')}>
                Cancel
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
