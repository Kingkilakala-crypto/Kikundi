import type { MicrofinanceSettings, Obligation } from '@/types'

function isoLocal(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * Count `days` business days forward from `from` (exclusive), skipping
 * Saturdays, Sundays and the given holiday dates. Returns an ISO date.
 * With days <= 0 the start date itself is returned.
 */
export function addBusinessDays(from: Date, days: number, holidays: string[] = []): string {
  if (days <= 0) return isoLocal(from)
  const holidaySet = new Set(holidays)
  const d = new Date(from)
  let remaining = days
  while (remaining > 0) {
    d.setDate(d.getDate() + 1)
    const dow = d.getDay()
    if (dow !== 0 && dow !== 6 && !holidaySet.has(isoLocal(d))) remaining -= 1
  }
  return isoLocal(d)
}

/**
 * Late-payment penalty for a monthly saving obligation:
 * if the member has not fully paid within `savingPenaltyGraceDays` business days
 * (weekends and configured holidays skipped) of the following month,
 * penalty = percent × unpaid balance.
 */
export function obligationPenalty(
  o: Obligation,
  s: MicrofinanceSettings,
  today: string,
): number {
  const unpaid = o.amount - o.paid
  if (o.kind !== 'saving' || unpaid <= 0 || s.savingPenaltyPercent <= 0) return 0
  const [y, m] = o.period.split('-').map(Number)
  // `new Date(y, m, 0)` — last day of the obligation month
  const periodEnd = new Date(y, m, 0)
  const deadline = addBusinessDays(periodEnd, s.savingPenaltyGraceDays, s.holidays ?? [])
  if (today <= deadline) return 0
  return Math.max(
    0,
    Math.round((s.savingPenaltyPercent / 100) * unpaid) -
      (o.penaltyPaid ?? 0) -
      (o.penaltyRemoved ?? 0),
  )
}

export type ObligationStatus = 'Paid' | 'Partial' | 'Overdue' | 'Due'

export function obligationStatus(
  o: Obligation,
  s: MicrofinanceSettings,
  today: string,
): { penalty: number; totalDue: number; balance: number; status: ObligationStatus } {
  const penalty = obligationPenalty(o, s, today)
  const totalDue = o.amount + penalty
  const balance = Math.max(0, totalDue - o.paid)
  let status: ObligationStatus
  if (balance <= 0) status = 'Paid'
  else if (o.paid > 0) status = 'Partial'
  else {
    const [y, m] = o.period.split('-').map(Number)
    const periodEnd = isoLocal(new Date(y, m, 0)) // last day of the obligation month
    status = today > periodEnd ? 'Overdue' : 'Due'
  }
  return { penalty, totalDue, balance, status }
}

/** Sum of unpaid balances (incl. penalty) for a member. */
export function memberObligationsDue(
  obligations: Obligation[],
  memberId: string,
  s: MicrofinanceSettings,
  today: string,
): number {
  return obligations
    .filter((o) => o.memberId === memberId)
    .reduce((sum, o) => sum + obligationStatus(o, s, today).balance, 0)
}
