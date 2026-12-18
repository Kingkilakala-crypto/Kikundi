import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { ArrowLeft, Plus, Settings2, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useStore } from '@/lib/store'
import { fmtMoney, todayISO, uid } from '@/lib/format'
import type { RecurringInterval } from '@/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { Switch } from '@/components/ui/switch'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Card, CardContent } from '@/components/ui/card'
import { ContactCombobox } from '@/components/ContactCombobox'
import { cn } from '@/lib/utils'

interface LineDraft {
  key: string
  accountId: string
  debit: string
  credit: string
  name: string
  description: string
}

const blankLine = (): LineDraft => ({
  key: uid(),
  accountId: '',
  debit: '',
  credit: '',
  name: '',
  description: '',
})

const JOURNAL_SETTINGS_KEY = 'kikundi-journal-settings'

function loadJournalSettings(): { showDescription: boolean } {
  try {
    const raw = localStorage.getItem(JOURNAL_SETTINGS_KEY)
    if (!raw) return { showDescription: true }
    return { showDescription: true, ...JSON.parse(raw) }
  } catch {
    return { showDescription: true }
  }
}

const INTERVALS: { value: RecurringInterval; label: string; unit: string }[] = [
  { value: 'daily', label: 'Daily', unit: 'day(s)' },
  { value: 'weekly', label: 'Weekly', unit: 'week(s)' },
  { value: 'monthly', label: 'Monthly', unit: 'month(s)' },
  { value: 'yearly', label: 'Yearly', unit: 'year(s)' },
]

export default function JournalNew() {
  const { id } = useParams()
  const isEdit = Boolean(id)
  const { db, addJournalEntry, updateJournalEntry, addRecurringTemplate } = useStore()
  const navigate = useNavigate()

  const editing = isEdit ? db.journal.find((e) => e.id === id) : undefined

  const [date, setDate] = useState(todayISO())
  const [reference, setReference] = useState(
    () => `JV-${String(db.journal.filter((e) => e.source !== 'expense').length + 1).padStart(3, '0')}`,
  )
  const [memo, setMemo] = useState('')
  const [lines, setLines] = useState<LineDraft[]>([blankLine(), blankLine()])
  const [settings, setSettings] = useState(loadJournalSettings)

  // recurring schedule (create mode only)
  const [recurring, setRecurring] = useState(false)
  const [templateName, setTemplateName] = useState('')
  const [interval, setInterval_] = useState<RecurringInterval>('monthly')
  const [every, setEvery] = useState('1')
  const [startDate, setStartDate] = useState(todayISO())
  const [endType, setEndType] = useState<'none' | 'date'>('none')
  const [endDate, setEndDate] = useState('')

  useEffect(() => {
    if (editing) {
      setDate(editing.date)
      setReference(editing.reference)
      setMemo(editing.memo)
      setLines(
        editing.lines.map((l) => ({
          key: uid(),
          accountId: l.accountId,
          debit: l.debit ? String(l.debit) : '',
          credit: l.credit ? String(l.credit) : '',
          name: l.name ?? '',
          description: l.description ?? '',
        })),
      )
    }
  }, [editing])

  const activeAccounts = db.accounts.filter((a) => a.active)

  // Name suggestions: members + staff + suppliers & customers + names used before
  const nameSuggestions = useMemo(() => {
    const set = new Set<string>()
    for (const m of db.members) set.add(m.name)
    for (const s of db.staff) set.add(s.name)
    for (const c of db.contacts) set.add(c.name)
    for (const e of db.journal) for (const l of e.lines) if (l.name) set.add(l.name)
    return [...set].sort()
  }, [db.members, db.staff, db.contacts, db.journal])

  const totals = useMemo(
    () => ({
      debit: lines.reduce((s, l) => s + (Number(l.debit) || 0), 0),
      credit: lines.reduce((s, l) => s + (Number(l.credit) || 0), 0),
    }),
    [lines],
  )
  const balanced = totals.debit === totals.credit && totals.debit > 0

  const setLine = (key: string, patch: Partial<LineDraft>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)))

  const removeLine = (key: string) => {
    if (lines.length <= 2) return toast.error('A journal entry needs at least 2 lines')
    setLines((ls) => ls.filter((l) => l.key !== key))
  }

  const toggleDescription = (on: boolean) => {
    const next = { ...settings, showDescription: on }
    setSettings(next)
    localStorage.setItem(JOURNAL_SETTINGS_KEY, JSON.stringify(next))
  }

  const intervalUnit = INTERVALS.find((i) => i.value === interval)?.unit ?? 'month(s)'

  const save = () => {
    if (!date) return toast.error('Choose a date')
    if (lines.some((l) => !l.accountId)) return toast.error('Choose an account on every line')
    for (const l of lines) {
      const d = Number(l.debit) || 0
      const c = Number(l.credit) || 0
      if (d > 0 && c > 0) return toast.error('A line cannot have both debit and credit')
      if (d === 0 && c === 0) return toast.error('Every line needs a debit or credit amount')
    }
    if (!balanced) {
      return toast.error(
        `Entry is not balanced — debits ${fmtMoney(totals.debit)} must equal credits ${fmtMoney(totals.credit)}`,
      )
    }

    const payload = {
      date,
      reference: reference.trim(),
      memo: memo.trim(),
      lines: lines.map((l) => ({
        id: uid(),
        accountId: l.accountId,
        debit: Number(l.debit) || 0,
        credit: Number(l.credit) || 0,
        name: l.name.trim() || undefined,
        description: l.description.trim() || undefined,
      })),
    }

    if (isEdit && id) {
      updateJournalEntry(id, payload)
      toast.success('Journal entry updated')
      navigate('/journal')
      return
    }

    addJournalEntry({ ...payload, source: 'manual' })

    if (recurring) {
      if (!templateName.trim()) return toast.error('Give the recurring template a name')
      if (!startDate) return toast.error('Choose the schedule start date')
      const everyN = Math.max(1, Number(every) || 1)
      addRecurringTemplate({
        name: templateName.trim(),
        interval,
        every: everyN,
        startDate,
        endType,
        endDate: endType === 'date' ? endDate : undefined,
        nextDue: startDate,
        reference: payload.reference,
        memo: payload.memo,
        lines: payload.lines,
      })
      toast.success(
        `Entry posted — recurring every ${everyN} ${intervalUnit} from ${startDate}. Next entries post automatically.`,
      )
    } else {
      toast.success(lines.length > 2 ? 'Compound journal entry posted' : 'Journal entry posted')
    }
    navigate('/journal')
  }

  // Fixed boxes: text columns never stretch; only amount boxes grow with the digits entered
  const gridCols = settings.showDescription
    ? 'md:grid-cols-[minmax(0,1.3fr)_auto_auto_minmax(0,1fr)_minmax(0,1fr)_40px]'
    : 'md:grid-cols-[minmax(0,1.6fr)_auto_auto_minmax(0,1fr)_40px]'

  const amountWidth = (v: string) => ({ width: `${Math.max(9, v.length + 3)}ch` })

  return (
    <div className="form-lg mx-auto max-w-6xl">
      <div className="mb-6 flex items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold tracking-tight">
          {isEdit ? 'Edit Journal Entry' : 'New Journal Entry'}
        </h1>
        <Button variant="outline" onClick={() => navigate('/journal')}>
          <ArrowLeft className="size-4" /> Back
        </Button>
      </div>

      <Card className="mb-4">
        <CardContent className="grid gap-4 pt-6 sm:grid-cols-3">
          <div className="space-y-2">
            <Label htmlFor="j-date">Date *</Label>
            <Input id="j-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="j-ref">Reference No.</Label>
            <Input id="j-ref" value={reference} onChange={(e) => setReference(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="j-memo">Description / Memo</Label>
            <Input
              id="j-memo"
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="What is this entry for?"
            />
          </div>
        </CardContent>
      </Card>

      {/* recurring schedule — only when the user asks for it */}
      {!isEdit && (
        <Card className="mb-4">
          <CardContent className="pt-6">
            <div className="flex items-center gap-2.5">
              <Checkbox
                id="j-recurring"
                checked={recurring}
                onCheckedChange={(v) => setRecurring(v === true)}
              />
              <Label htmlFor="j-recurring" className="cursor-pointer font-semibold">
                Make this journal entry recurring
              </Label>
            </div>

            {recurring && (
              <div className="mt-5 grid gap-4 border-t pt-5 sm:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-2">
                  <Label htmlFor="j-tname">Template name *</Label>
                  <Input
                    id="j-tname"
                    value={templateName}
                    onChange={(e) => setTemplateName(e.target.value)}
                    placeholder="e.g. Monthly office rent"
                  />
                </div>
                <div className="space-y-2">
                  <Label>Interval</Label>
                  <Select
                    value={interval}
                    onValueChange={(v) => v && setInterval_(v as RecurringInterval)}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {INTERVALS.map((i) => (
                        <SelectItem key={i.value} value={i.value}>
                          {i.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="j-every">Repeat every</Label>
                  <div className="flex items-center gap-2">
                    <Input
                      id="j-every"
                      type="number"
                      min="1"
                      value={every}
                      onChange={(e) => setEvery(e.target.value)}
                      className="w-24"
                    />
                    <span className="text-sm text-muted-foreground">{intervalUnit}</span>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="j-start">Start date *</Label>
                  <Input
                    id="j-start"
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label>End</Label>
                  <Select
                    value={endType}
                    onValueChange={(v) => v && setEndType(v as 'none' | 'date')}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">None</SelectItem>
                      <SelectItem value="date">On date</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {endType === 'date' && (
                  <div className="space-y-2">
                    <Label htmlFor="j-end">End date</Label>
                    <Input
                      id="j-end"
                      type="date"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                    />
                  </div>
                )}
                <p className="text-xs text-muted-foreground sm:col-span-2 lg:col-span-3">
                  This entry posts now; future entries post automatically on the schedule whenever
                  the app is opened.
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="space-y-3 pt-6">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold">Lines</span>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" aria-label="Column settings" title="Column settings">
                  <Settings2 className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64 p-3">
                <div className="flex items-center justify-between gap-3">
                  <Label htmlFor="j-col-desc" className="cursor-pointer font-normal">
                    Description column
                  </Label>
                  <Switch
                    id="j-col-desc"
                    checked={settings.showDescription}
                    onCheckedChange={toggleDescription}
                  />
                </div>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <div
            className={cn(
              'hidden gap-3 text-xs font-semibold text-muted-foreground md:grid',
              gridCols,
            )}
          >
            <span>Account</span>
            <span className="text-right">Debits (TZS)</span>
            <span className="text-right">Credits (TZS)</span>
            {settings.showDescription && <span>Description</span>}
            <span>Name (supplier / customer)</span>
            <span />
          </div>

          {lines.map((l) => (
            <div
              key={l.key}
              className={cn('grid grid-cols-2 gap-3 rounded-lg border p-3 md:border-0 md:p-0', gridCols)}
            >
              <div className="col-span-2 min-w-0 md:col-span-1">
                <Select value={l.accountId} onValueChange={(v) => v && setLine(l.key, { accountId: v })}>
                  <SelectTrigger className="w-full min-w-0 truncate">
                    <SelectValue placeholder="Choose account" />
                  </SelectTrigger>
                  <SelectContent>
                    {activeAccounts.map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.name} · {a.type}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Input
                type="number"
                min="0"
                step="any"
                placeholder="Debit"
                value={l.debit}
                disabled={(Number(l.credit) || 0) > 0}
                onChange={(e) => setLine(l.key, { debit: e.target.value })}
                className="justify-self-end text-right"
                style={amountWidth(l.debit)}
              />
              <Input
                type="number"
                min="0"
                step="any"
                placeholder="Credit"
                value={l.credit}
                disabled={(Number(l.debit) || 0) > 0}
                onChange={(e) => setLine(l.key, { credit: e.target.value })}
                className="justify-self-end text-right"
                style={amountWidth(l.credit)}
              />
              {settings.showDescription && (
                <Input
                  placeholder="Description"
                  value={l.description}
                  onChange={(e) => setLine(l.key, { description: e.target.value })}
                  className="col-span-2 min-w-0 md:col-span-1"
                />
              )}
              <div className="col-span-2 min-w-0 md:col-span-1">
                <ContactCombobox
                  kind="both"
                  value={l.name}
                  onChange={(v) => setLine(l.key, { name: v })}
                  placeholder="Search name…"
                  extraNames={nameSuggestions}
                />
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => removeLine(l.key)}
                aria-label="Remove line"
                className="col-span-2 justify-self-end md:col-span-1"
              >
                <Trash2 className="size-4 text-destructive" />
              </Button>
            </div>
          ))}

          <Button type="button" variant="outline" size="sm" onClick={() => setLines((ls) => [...ls, blankLine()])}>
            <Plus className="size-4" /> Add line (compound entry)
          </Button>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-secondary px-4 py-3">
            <div className="nums text-sm">
              Total debit: <span className="font-bold">{fmtMoney(totals.debit)}</span>
              <span className="mx-3 text-muted-foreground">·</span>
              Total credit: <span className="font-bold">{fmtMoney(totals.credit)}</span>
            </div>
            <span
              className={cn(
                'rounded-full px-3 py-1 text-xs font-bold',
                balanced
                  ? 'bg-primary/10 text-primary'
                  : 'bg-destructive/10 text-destructive',
              )}
            >
              {balanced ? 'Balanced ✓' : `Out of balance by ${fmtMoney(Math.abs(totals.debit - totals.credit))}`}
            </span>
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => navigate('/journal')}>
              Cancel
            </Button>
            <Button onClick={save} disabled={!balanced}>
              {isEdit ? 'Save changes' : recurring ? 'Post + save template' : 'Post journal entry'}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
