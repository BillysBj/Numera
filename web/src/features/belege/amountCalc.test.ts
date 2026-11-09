import { describe, expect, it } from 'vitest'
import { recalcAmounts, type LinkedAmounts } from './amountCalc'

const base: LinkedAmounts = { vatRatePercent: '', netAmount: '', vatAmount: '', grossAmount: '' }

describe('recalcAmounts', () => {
  it('derives VAT and gross from net + 19% (the reported 24,35 → 28,98 case)', () => {
    const result = recalcAmounts('net', { ...base, vatRatePercent: '19', netAmount: '24.35' })
    expect(result.vatAmount).toBe('4.63')
    expect(result.grossAmount).toBe('28.98')
    expect(result.netAmount).toBe('24.35') // the edited field is left untouched
  })

  it('back-solves net and VAT when the gross total is entered', () => {
    const result = recalcAmounts('gross', { ...base, vatRatePercent: '19', grossAmount: '28.98' })
    expect(result.netAmount).toBe('24.35')
    expect(result.vatAmount).toBe('4.63')
    // net + VAT must equal gross to the cent (what the backend enforces)
    expect(Number(result.netAmount) + Number(result.vatAmount)).toBeCloseTo(28.98, 2)
  })

  it('recomputes from net when the rate changes', () => {
    const result = recalcAmounts('rate', { ...base, vatRatePercent: '7', netAmount: '100' })
    expect(result.vatAmount).toBe('7.00')
    expect(result.grossAmount).toBe('107.00')
  })

  it('treats 0% as tax-free (gross equals net)', () => {
    const result = recalcAmounts('net', { ...base, vatRatePercent: '0', netAmount: '50' })
    expect(result.vatAmount).toBe('0.00')
    expect(result.grossAmount).toBe('50.00')
  })

  it('keeps net + VAT = gross after a gross-driven rounding split', () => {
    const result = recalcAmounts('gross', { ...base, vatRatePercent: '19', grossAmount: '100' })
    expect(result.netAmount).toBe('84.03')
    expect(result.vatAmount).toBe('15.97')
    expect(Number(result.netAmount) + Number(result.vatAmount)).toBeCloseTo(100, 2)
  })

  it('sets gross = net + VAT when VAT is edited by hand', () => {
    const result = recalcAmounts('vat', { ...base, vatRatePercent: '19', netAmount: '10', vatAmount: '1.9' })
    expect(result.grossAmount).toBe('11.90')
  })

  it('leaves amounts untouched for a multi-rate e-invoice (no concrete rate)', () => {
    const draft = { ...base, vatRatePercent: '', netAmount: '24.35' }
    expect(recalcAmounts('net', draft)).toEqual(draft)
  })

  it('does nothing until the driving amount is present', () => {
    const draft = { ...base, vatRatePercent: '19' }
    expect(recalcAmounts('rate', draft)).toEqual(draft)
  })
})
