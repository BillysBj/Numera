/** The amount fields on the receipt review form that stay linked via the VAT rate. */
export interface LinkedAmounts {
  vatRatePercent: string
  netAmount: string
  vatAmount: string
  grossAmount: string
}

/** Which field the user just edited — determines how the others are recomputed. */
export type AmountDriver = 'net' | 'vat' | 'gross' | 'rate'

function parse(value: string): number | null {
  const trimmed = value.trim()
  if (trimmed === '') return null
  // Tolerate a German decimal comma even if a number input ever hands one through.
  const n = Number(trimmed.replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

const fmt = (n: number): string => n.toFixed(2)

/**
 * Keeps net / VAT / gross consistent with the chosen VAT rate after the field named by
 * `driver` changed. Net + rate (or gross + rate) drive the other two, so the user never has
 * to balance the three amounts to the cent by hand — which the backend rejects otherwise
 * ("Netto plus Vorsteuer muss bis auf einen Cent dem Bruttobetrag entsprechen").
 *
 * Only the derived fields are rewritten; the field the user is editing is left untouched so
 * the caret does not jump. When no concrete rate is selected (multi-rate e-invoice), the
 * amounts are left exactly as they are.
 */
export function recalcAmounts<T extends LinkedAmounts>(driver: AmountDriver, draft: T): T {
  const rate = parse(draft.vatRatePercent)
  const net = parse(draft.netAmount)
  const vat = parse(draft.vatAmount)
  const gross = parse(draft.grossAmount)

  // Manual VAT edit: just keep gross = net + VAT.
  if (driver === 'vat') {
    if (net != null && vat != null) return { ...draft, grossAmount: fmt(round2(net + vat)) }
    return draft
  }

  if (rate == null) return draft

  // Gross-driven (user typed the total from the receipt): back-solve net + VAT.
  if (driver === 'gross') {
    if (gross == null) return draft
    const n = round2(gross / (1 + rate / 100))
    return { ...draft, netAmount: fmt(n), vatAmount: fmt(round2(gross - n)) }
  }

  // Net- or rate-driven: prefer net; if the rate changed and only gross is known, use gross.
  if (net != null) {
    const v = round2((net * rate) / 100)
    return { ...draft, vatAmount: fmt(v), grossAmount: fmt(round2(net + v)) }
  }
  if (driver === 'rate' && gross != null) {
    const n = round2(gross / (1 + rate / 100))
    return { ...draft, netAmount: fmt(n), vatAmount: fmt(round2(gross - n)) }
  }
  return draft
}
