export interface CoaSettings {
  pageSize: number
  density: 'compact' | 'cozy' | 'comfortable'
  showDetailType: boolean
  showGroup: boolean
  showBalance: boolean
  accountNumbers: boolean
  description: boolean
  showDescription: boolean
  alternateRows: boolean
  showInactive: boolean
}

export const DEFAULT_COA_SETTINGS: CoaSettings = {
  pageSize: 50,
  density: 'cozy',
  showDetailType: true,
  showGroup: true,
  showBalance: true,
  accountNumbers: false,
  description: false,
  showDescription: true,
  alternateRows: false,
  showInactive: true,
}

const KEY = 'kikundi-coa-settings'

export function loadCoaSettings(): CoaSettings {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return DEFAULT_COA_SETTINGS
    return { ...DEFAULT_COA_SETTINGS, ...(JSON.parse(raw) as Partial<CoaSettings>) }
  } catch {
    return DEFAULT_COA_SETTINGS
  }
}

export function saveCoaSettings(s: CoaSettings): void {
  localStorage.setItem(KEY, JSON.stringify(s))
}
