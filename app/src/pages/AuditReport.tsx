import { useMemo } from 'react'
import { useStore } from '@/lib/store'
import { fmtMoney } from '@/lib/format'
import { dateSlug, downloadCsv, downloadPdf } from '@/lib/exporters'
import type { AuditLog } from '@/types'
import AccountingTabs from '@/components/AccountingTabs'
import { PageHeader } from '@/components/common'
import { ExportMenu } from '@/components/ExportMenu'
import ReportTable, { type ReportTableRow } from '@/components/ReportTable'

const actionLabel: Record<AuditLog['action'], string> = {
  created: 'Created',
  updated: 'Updated',
  deleted: 'Deleted',
  removed: 'Removed',
  edited: 'Edited',
  login: 'Login',
  logout: 'Logout',
}

function legacyRemovalLog(item: ReturnType<typeof useStore>['db']['liabilityRemovals'][number]): AuditLog {
  return {
    id: `legacy-${item.id}`,
    timestamp: `${item.removedAt}T00:00:00`,
    actorName: 'Historical record',
    actorRole: 'Before Audit Report',
    action: 'removed',
    entity: 'Liability',
    entityId: item.obligationId,
    target: `${item.kind === 'latefine' ? 'Late fine' : item.kind} — ${item.label}`,
    details: `Removed ${item.label} (${fmtMoney(item.amount)})`,
    reason: item.reason,
    amount: item.amount,
    sourceId: item.id,
  }
}

function displayTime(timestamp: string): string {
  const date = new Date(timestamp)
  return Number.isNaN(date.getTime()) ? timestamp : date.toLocaleString('en-GB')
}

export default function AuditReport() {
  const { db } = useStore()
  const entries = useMemo(() => {
    const recordedRemovalIds = new Set(
      db.auditLogs.map((entry) => entry.sourceId).filter((id): id is string => Boolean(id)),
    )
    const historicalRemovals = db.liabilityRemovals
      .filter((item) => !recordedRemovalIds.has(item.id))
      .map(legacyRemovalLog)
    return [...db.auditLogs, ...historicalRemovals].sort((a, b) =>
      b.timestamp.localeCompare(a.timestamp),
    )
  }, [db.auditLogs, db.liabilityRemovals])
  const head = [
    'Date & time',
    'User',
    'Role',
    'Action',
    'Record',
    'Details',
    'Before',
    'After',
    'Reason',
  ]
  const exportRows = entries.map((entry) => [
    displayTime(entry.timestamp),
    entry.actorName,
    entry.actorRole,
    actionLabel[entry.action],
    entry.target,
    entry.details,
    entry.before ?? '',
    entry.after ?? '',
    entry.reason ?? '',
  ])
  const rows: ReportTableRow[] = entries.map((entry) => ({
    key: entry.id,
    cells: [
      { text: displayTime(entry.timestamp) },
      { text: entry.actorName },
      { text: entry.actorRole },
      { text: actionLabel[entry.action] },
      { text: entry.target },
      { text: entry.details },
      { text: entry.before ?? '' },
      { text: entry.after ?? '' },
      { text: entry.reason ?? '' },
    ],
  }))
  const subtitle = `${db.settings.general.orgName} — ${entries.length} recorded activities`

  return (
    <div>
      <AccountingTabs />
      <PageHeader
        title="Audit Report"
        description="System activity by user, including saved-data changes, liability edits and removals, and successful sign-ins and sign-outs."
        action={
          <ExportMenu
            onExcel={() => downloadCsv(`audit-report-${dateSlug()}.csv`, head, exportRows)}
            onPdf={() =>
              downloadPdf(
                'Audit Report',
                subtitle,
                `audit-report-${dateSlug()}.pdf`,
                head,
                exportRows.map((cells) => ({ cells })),
              )
            }
            onPrint={() => window.print()}
          />
        }
      />
      <div className="mb-4 text-center">
        <p className="text-lg font-extrabold tracking-tight">{db.settings.general.orgName}</p>
        <p className="text-sm font-semibold text-muted-foreground">Audit Report</p>
        <p className="text-xs text-muted-foreground">{entries.length} recorded activities</p>
      </div>
      {entries.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          No system activity has been recorded yet.
        </p>
      ) : (
        <ReportTable
          head={head.map((text) => ({ text }))}
          rows={rows}
        />
      )}
    </div>
  )
}
