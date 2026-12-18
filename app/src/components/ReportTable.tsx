import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { cn } from '@/lib/utils'

export interface ReportCell {
  text: string
  right?: boolean
}

export interface ReportTableRow {
  key: string
  cells: ReportCell[]
  kind?: 'section' | 'total' | 'grand' | 'plain'
  depth?: number
}

/** Shared statement table: section headers, totals and grand totals are styled. */
export default function ReportTable({
  head,
  rows,
}: {
  head: ReportCell[]
  rows: ReportTableRow[]
}) {
  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            {head.map((h, i) => (
              <TableHead key={i} className={cn(h.right && 'text-right')}>
                {h.text}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 && (
            <TableRow>
              <TableCell colSpan={head.length} className="py-10 text-center text-muted-foreground">
                Nothing to show for this period
              </TableCell>
            </TableRow>
          )}
          {rows.map((r) => (
            <TableRow
              key={r.key}
              className={cn(
                r.kind === 'section' && 'bg-secondary/70 hover:bg-secondary/70',
                r.kind === 'total' && 'border-t-2 font-bold',
                r.kind === 'grand' && 'bg-primary/10 font-extrabold hover:bg-primary/10',
              )}
            >
              {r.cells.map((c, i) => (
                <TableCell
                  key={i}
                  className={cn(
                    c.right && 'nums text-right',
                    r.kind === 'section' && 'py-2 text-xs font-bold uppercase tracking-wide',
                    (r.kind === 'total' || r.kind === 'grand') && 'font-bold',
                    i === 0 && r.depth === 1 && 'pl-8',
                  )}
                >
                  {c.text}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
