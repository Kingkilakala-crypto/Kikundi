import { Download, Printer } from 'lucide-react'
import type { ReportBasis } from '@/lib/reports'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

export type DateMode = 'asOf' | 'range'

export interface DateRange {
  from: string
  to: string
}

const PRESETS = [
  { value: 'all', label: 'All time' },
  { value: 'month', label: 'This month' },
  { value: 'lastmonth', label: 'Last month' },
  { value: 'year', label: 'This year' },
  { value: 'custom', label: 'Custom dates' },
] as const

export function presetRange(preset: string): DateRange {
  const now = new Date()
  const iso = (d: Date) => d.toISOString().slice(0, 10)
  switch (preset) {
    case 'month': {
      const first = new Date(now.getFullYear(), now.getMonth(), 1)
      return { from: iso(first), to: iso(now) }
    }
    case 'lastmonth': {
      const first = new Date(now.getFullYear(), now.getMonth() - 1, 1)
      const last = new Date(now.getFullYear(), now.getMonth(), 0)
      return { from: iso(first), to: iso(last) }
    }
    case 'year': {
      return { from: `${now.getFullYear()}-01-01`, to: iso(now) }
    }
    default:
      return { from: '', to: '' }
  }
}

export function describeRange(mode: DateMode, range: DateRange): string {
  if (mode === 'asOf') return range.to ? `As of ${range.to}` : 'As of today'
  if (!range.from && !range.to) return 'All time'
  if (range.from && range.to) return `${range.from} to ${range.to}`
  if (range.from) return `From ${range.from}`
  return `Up to ${range.to}`
}

export default function ReportToolbar({
  mode,
  range,
  onRange,
  basis,
  onBasis,
  onExportCsv,
  onExportPdf,
  extra,
}: {
  mode: DateMode
  range: DateRange
  onRange: (r: DateRange) => void
  basis: ReportBasis
  onBasis: (b: ReportBasis) => void
  onExportCsv: () => void
  onExportPdf: () => void
  extra?: React.ReactNode
}) {
  const applyPreset = (p: string) => {
    if (p !== 'custom') onRange(presetRange(p))
  }

  return (
    <div className="mb-4 flex flex-wrap items-end gap-2 print:hidden">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="icon" aria-label="Export" title="Export">
            <Download className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onClick={onExportCsv}>Export to Excel (.csv)</DropdownMenuItem>
          <DropdownMenuItem onClick={onExportPdf}>Export to PDF</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Button
        variant="outline"
        size="icon"
        aria-label="Print"
        title="Print"
        onClick={() => window.print()}
      >
        <Printer className="size-4" />
      </Button>

      <div className="space-y-1">
        <Label className="text-xs">Period</Label>
        <Select defaultValue="all" onValueChange={applyPreset}>
          <SelectTrigger className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PRESETS.map((p) => (
              <SelectItem key={p.value} value={p.value}>
                {p.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1">
        <Label className="text-xs">Accounting method</Label>
        <div className="flex h-9 items-center rounded-lg border bg-card p-0.5">
          {(['cash', 'accrual'] as const).map((b) => (
            <button
              key={b}
              type="button"
              onClick={() => onBasis(b)}
              className={
                'h-full rounded-md px-3 text-sm font-medium capitalize transition-colors ' +
                (basis === b
                  ? 'bg-secondary font-semibold shadow-sm'
                  : 'text-muted-foreground hover:text-foreground')
              }
            >
              {b}
            </button>
          ))}
        </div>
      </div>

      {mode === 'range' ? (
        <>
          <div className="space-y-1">
            <Label className="text-xs">From</Label>
            <Input
              type="date"
              value={range.from}
              onChange={(e) => onRange({ ...range, from: e.target.value })}
              className="w-40"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">To</Label>
            <Input
              type="date"
              value={range.to}
              onChange={(e) => onRange({ ...range, to: e.target.value })}
              className="w-40"
            />
          </div>
        </>
      ) : (
        <div className="space-y-1">
          <Label className="text-xs">As of</Label>
          <Input
            type="date"
            value={range.to}
            onChange={(e) => onRange({ from: '', to: e.target.value })}
            className="w-40"
          />
        </div>
      )}

      {extra}
    </div>
  )
}
