import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { listPartners } from '@/lib/api/partners'
import { ApiError } from '@/lib/api'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { cn } from '@/lib/utils'
import {
  PostingDirection,
  ReceiptPaymentStatus,
  ReceiptSource,
  ReceiptStatus,
  SupplierPaymentMethod,
  useConfirmBookReceipt,
  useReceipt,
  useReceiptOriginal,
  useReceiptProposal,
  useReverseSupplierPayment,
  useReviewReceipt,
  useSupplierPayments,
  type ReceiptDetail,
  type ReceiptFieldConfidence,
  type ReviewReceiptRequest,
  type SupplierPaymentListItem,
} from './belegeApi'
import RecordSupplierPaymentDialog from './RecordSupplierPaymentDialog'
import { recalcAmounts, type AmountDriver } from './amountCalc'

const money = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' })
const number = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 })
const date = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium' })

interface ReviewDraft {
  supplierPartnerId: string
  expenseAccountOverride: string
  vatRatePercent: string
  netAmount: string
  vatAmount: string
  grossAmount: string
  foreignVatRatePercent: string
  invoiceNumber: string
  invoiceDate: string
  expenseDate: string
}

function draftFromReceipt(receipt: ReceiptDetail): ReviewDraft {
  return {
    supplierPartnerId: receipt.matchedPartnerId ?? '',
    expenseAccountOverride: receipt.expenseAccountOverride ?? '',
    vatRatePercent: receipt.vatRatePercent == null ? '' : String(receipt.vatRatePercent),
    netAmount: receipt.netAmount == null ? '' : String(receipt.netAmount),
    vatAmount: receipt.vatAmount == null ? '' : String(receipt.vatAmount),
    grossAmount: receipt.grossAmount == null ? '' : String(receipt.grossAmount),
    foreignVatRatePercent:
      receipt.foreignVatRatePercent == null ? '' : String(receipt.foreignVatRatePercent),
    invoiceNumber: receipt.invoiceNumber ?? '',
    invoiceDate: receipt.invoiceDate ?? '',
    expenseDate: receipt.expenseDate ?? receipt.invoiceDate ?? '',
  }
}

const EMPTY_DRAFT: ReviewDraft = {
  supplierPartnerId: '',
  expenseAccountOverride: '',
  vatRatePercent: '',
  netAmount: '',
  vatAmount: '',
  grossAmount: '',
  foreignVatRatePercent: '',
  invoiceNumber: '',
  invoiceDate: '',
  expenseDate: '',
}

function formatDate(value: string | null): string {
  if (!value) return '—'
  const parsed = new Date(`${value}T00:00:00`)
  return Number.isNaN(parsed.getTime()) ? value : date.format(parsed)
}

function formatMoney(value: number, currency = 'EUR'): string {
  if (currency === 'EUR') return money.format(value)
  return new Intl.NumberFormat('de-DE', { style: 'currency', currency }).format(value)
}

function errorDetail(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null
  const body = error.body as
    | { detail?: string; title?: string; errors?: Record<string, string[]> }
    | undefined
  return body?.detail ?? Object.values(body?.errors ?? {})[0]?.[0] ?? body?.title ?? null
}

function ConfidenceBadge({ value }: { value: number | null | undefined }) {
  const { t } = useTranslation('belege')
  if (value == null) {
    return (
      <Badge className="border border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
        {t('confidence.manual')}
      </Badge>
    )
  }
  const level = value < 0.8 ? 'low' : value < 0.9 ? 'medium' : 'high'
  return (
    <Badge
      variant={level === 'high' ? 'secondary' : 'outline'}
      className={level === 'low' ? 'border-amber-400 bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-100' : undefined}
    >
      {t(`confidence.${level}`, { value: Math.round(value * 100) })}
    </Badge>
  )
}

function ExtractedField({
  label,
  confidence,
  children,
}: {
  label: string
  confidence: number | null | undefined
  children: ReactNode
}) {
  const low = confidence == null || confidence < 0.8
  return (
    <div className={cn('rounded-lg border p-3', low ? 'border-amber-300/80 bg-amber-50/50 dark:border-amber-800 dark:bg-amber-950/20' : 'border-border')}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <Label>{label}</Label>
        <ConfidenceBadge value={confidence} />
      </div>
      {children}
    </div>
  )
}

function OriginalViewer({ receipt }: { receipt: ReceiptDetail }) {
  const { t } = useTranslation('belege')
  const hasOriginal = Boolean(receipt.archiveId || receipt.inboundDocumentId)
  const original = useReceiptOriginal(receipt.id, hasOriginal)
  const [objectUrl, setObjectUrl] = useState<string | null>(null)

  useEffect(() => {
    if (!original.data) {
      setObjectUrl(null)
      return
    }
    const url = URL.createObjectURL(original.data)
    setObjectUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [original.data])

  const contentType = original.data?.type || receipt.originalContentType || ''
  return (
    <Card className="overflow-hidden lg:sticky lg:top-20 lg:self-start">
      <CardHeader className="border-b border-border bg-muted/35">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle>{t('review.original.title')}</CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">
              {receipt.originalFileName ?? t('review.original.unknownFile')}
            </p>
          </div>
          <Badge variant="outline">{t('review.original.immutable')}</Badge>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {!hasOriginal && (
          <div className="grid min-h-96 place-items-center p-6 text-center text-sm text-muted-foreground">
            {t('review.original.unavailable')}
          </div>
        )}
        {original.isLoading && (
          <div className="grid min-h-96 place-items-center text-sm text-muted-foreground">{t('review.original.loading')}</div>
        )}
        {original.isError && (
          <div role="alert" className="grid min-h-96 place-items-center p-6 text-center text-sm text-destructive">{t('review.original.error')}</div>
        )}
        {objectUrl && contentType === 'application/pdf' && (
          <iframe title={t('review.original.title')} src={objectUrl} className="h-[68vh] min-h-[520px] w-full bg-muted/20" />
        )}
        {objectUrl && contentType.startsWith('image/') && (
          <div className="flex max-h-[72vh] min-h-[520px] items-start justify-center overflow-auto bg-muted/30 p-4">
            <img src={objectUrl} alt={t('review.original.alt')} className="h-auto max-w-full rounded shadow-sm" />
          </div>
        )}
        {objectUrl && contentType !== 'application/pdf' && !contentType.startsWith('image/') && (
          <div className="grid min-h-96 place-items-center p-6 text-center">
            <p className="text-sm text-muted-foreground">{t('review.original.previewUnsupported')}</p>
          </div>
        )}
        {objectUrl && (
          <div className="border-t border-border p-3">
            <a href={objectUrl} download={receipt.originalFileName ?? 'beleg'} className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'w-full')}>
              {t('review.original.download')}
            </a>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function ProposalPreview({ id, currency, enabled, dirty }: { id: string; currency: string; enabled: boolean; dirty: boolean }) {
  const { t } = useTranslation('belege')
  const proposal = useReceiptProposal(id, enabled)

  if (!enabled) {
    return (
      <Card>
        <CardHeader><CardTitle>{t('review.proposal.title')}</CardTitle></CardHeader>
        <CardContent><p className="text-sm text-muted-foreground">{t('review.proposal.reviewFirst')}</p></CardContent>
      </Card>
    )
  }

  return (
    <Card className="overflow-hidden">
      <CardHeader className="border-b border-border">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>{t('review.proposal.title')}</CardTitle>
          {proposal.data && proposal.data.breakdowns.length > 1 && (
            <Badge variant="secondary">{t('review.proposal.multiRate', { count: proposal.data.breakdowns.length })}</Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-5 pt-4">
        {dirty && <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">{t('review.proposal.unsaved')}</p>}
        {proposal.isLoading && <p className="text-sm text-muted-foreground">{t('review.proposal.loading')}</p>}
        {proposal.isError && <p role="alert" className="text-sm text-destructive">{errorDetail(proposal.error) ?? t('review.proposal.error')}</p>}
        {proposal.data && (
          <>
            <dl className="grid gap-3 text-sm sm:grid-cols-3">
              <div><dt className="text-xs text-muted-foreground">{t('review.proposal.supplier')}</dt><dd className="font-medium">{proposal.data.supplier.name ?? '—'}</dd></div>
              <div><dt className="text-xs text-muted-foreground">{t('review.proposal.expenseAccount')}</dt><dd className="font-medium tabular-nums">{proposal.data.expenseAccount}</dd></div>
              <div><dt className="text-xs text-muted-foreground">{t('review.proposal.entryDate')}</dt><dd className="font-medium">{formatDate(proposal.data.entryDate)}</dd></div>
            </dl>

            <div>
              <h3 className="mb-2 text-sm font-semibold">{t('review.proposal.breakdownTitle')}</h3>
              <Table>
                <TableHeader><TableRow><TableHead>{t('review.proposal.rate')}</TableHead><TableHead className="text-right">{t('review.fields.net')}</TableHead><TableHead className="text-right">{t('review.fields.vat')}</TableHead></TableRow></TableHeader>
                <TableBody>
                  {proposal.data.breakdowns.map((row, index) => (
                    <TableRow key={`${row.vatRatePercent}-${index}`}><TableCell>{number.format(row.vatRatePercent)} %</TableCell><TableCell className="text-right">{formatMoney(row.netAmount, currency)}</TableCell><TableCell className="text-right">{formatMoney(row.vatAmount, currency)}</TableCell></TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <div>
              <h3 className="mb-2 text-sm font-semibold">{t('review.proposal.legsTitle')}</h3>
              <Table>
                <TableHeader><TableRow><TableHead>{t('review.proposal.account')}</TableHead><TableHead>{t('review.proposal.direction')}</TableHead><TableHead>{t('review.proposal.rate')}</TableHead><TableHead className="text-right">{t('review.proposal.amount')}</TableHead></TableRow></TableHeader>
                <TableBody>
                  {proposal.data.postingLegs.map((leg, index) => (
                    <TableRow key={`${leg.accountNumber}-${leg.direction}-${index}`}><TableCell className="font-medium tabular-nums">{leg.accountNumber}</TableCell><TableCell>{leg.direction === PostingDirection.Debit ? t('review.proposal.debit') : t('review.proposal.credit')}</TableCell><TableCell>{leg.vatRatePercent == null ? '—' : `${number.format(leg.vatRatePercent)} %`}</TableCell><TableCell className="text-right font-medium">{formatMoney(leg.amount, currency)}</TableCell></TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <div className="flex justify-end gap-5 border-t border-border pt-3 text-sm">
              <span>{t('review.fields.net')}: <strong>{formatMoney(proposal.data.totalNet, currency)}</strong></span>
              <span>{t('review.fields.vat')}: <strong>{formatMoney(proposal.data.totalVat, currency)}</strong></span>
              <span>{t('review.fields.gross')}: <strong>{formatMoney(proposal.data.totalGross, currency)}</strong></span>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}

const PAYMENT_METHOD_KEY: Record<number, keyof typeof SupplierPaymentMethod> = {
  [SupplierPaymentMethod.BankTransfer]: 'BankTransfer',
  [SupplierPaymentMethod.Cash]: 'Cash',
  [SupplierPaymentMethod.Card]: 'Card',
  [SupplierPaymentMethod.Sepa]: 'Sepa',
  [SupplierPaymentMethod.Other]: 'Other',
}

function PaymentStatusBadge({ status }: { status: ReceiptPaymentStatus | null }) {
  const { t } = useTranslation('belege')
  const effective = status ?? ReceiptPaymentStatus.Unpaid
  const variant = effective === ReceiptPaymentStatus.Paid ? 'default' : 'secondary'
  return <Badge variant={variant}>{t(`payments.status.${effective}`)}</Badge>
}

function PaymentPanel({ receipt }: { receipt: ReceiptDetail }) {
  const { t } = useTranslation('belege')
  const currency = receipt.currency ?? 'EUR'
  const gross = receipt.grossAmount ?? 0
  const openAmount = receipt.openAmount ?? gross
  const payments = useSupplierPayments(receipt.id, true)
  const reverse = useReverseSupplierPayment(receipt.id)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const reversedIds = useMemo(() => {
    const set = new Set<string>()
    for (const payment of payments.data?.items ?? []) {
      if (payment.reversesPaymentId) set.add(payment.reversesPaymentId)
    }
    return set
  }, [payments.data])

  async function onReverse(payment: SupplierPaymentListItem) {
    setError(null)
    if (!window.confirm(t('payments.reverseConfirm'))) return
    try {
      await reverse.mutateAsync(payment.id)
    } catch {
      setError(t('payments.reverseError'))
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>{t('payments.title')}</CardTitle>
          <PaymentStatusBadge status={receipt.paymentStatus} />
        </div>
        <p className="text-sm text-muted-foreground">{t('payments.hint')}</p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted-foreground">{t('payments.grossAmount')}</dt>
            <dd className="font-medium tabular-nums">{formatMoney(gross, currency)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t('payments.openAmount')}</dt>
            <dd className="font-medium tabular-nums">{formatMoney(openAmount, currency)}</dd>
          </div>
        </dl>

        {payments.isError && (
          <p role="alert" className="text-sm text-destructive">{t('payments.loadError')}</p>
        )}
        {payments.data && payments.data.items.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('payments.fields.valueDate')}</TableHead>
                <TableHead>{t('payments.fields.method')}</TableHead>
                <TableHead className="text-right">{t('payments.fields.amount')}</TableHead>
                <TableHead>{t('payments.fields.reference')}</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {payments.data.items.map((payment) => {
                const isReversal = Boolean(payment.reversesPaymentId)
                const isReversed = reversedIds.has(payment.id)
                return (
                  <TableRow key={payment.id} className={isReversal || isReversed ? 'text-muted-foreground' : undefined}>
                    <TableCell>{formatDate(payment.valueDate)}</TableCell>
                    <TableCell>{t(`payments.methods.${PAYMENT_METHOD_KEY[payment.method]}`)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatMoney(payment.amount, currency)}</TableCell>
                    <TableCell>{payment.reference ?? '—'}</TableCell>
                    <TableCell className="text-right">
                      {isReversal ? (
                        <Badge variant="outline">{t('payments.reversalRow')}</Badge>
                      ) : isReversed ? (
                        <Badge variant="outline">{t('payments.reversedRow')}</Badge>
                      ) : (
                        <Button variant="ghost" size="sm" disabled={reverse.isPending} onClick={() => void onReverse(payment)}>
                          {t('payments.actions.reverse')}
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}

        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

        <Button className="w-full" disabled={openAmount <= 0} onClick={() => setDialogOpen(true)}>
          {openAmount <= 0 ? t('payments.actions.settled') : t('payments.actions.record')}
        </Button>
      </CardContent>

      <RecordSupplierPaymentDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        receiptId={receipt.id}
        openAmount={openAmount}
        currency={currency}
        supplierName={receipt.supplierName}
      />
    </Card>
  )
}

export default function BelegReviewPage() {
  const { t } = useTranslation('belege')
  const { id = '' } = useParams<{ id: string }>()
  const receipt = useReceipt(id)
  const review = useReviewReceipt(id)
  const confirmBook = useConfirmBookReceipt(id)
  const proposalForConfirm = useReceiptProposal(
    id,
    receipt.data?.status === ReceiptStatus.Reviewed,
  )
  const suppliers = useQuery({
    queryKey: ['partners', 'receipt-suppliers'],
    queryFn: () => listPartners({ role: 'supplier', pageSize: 100 }),
  })
  const [draft, setDraft] = useState<ReviewDraft>(EMPTY_DRAFT)
  const [foreignMode, setForeignMode] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (receipt.data) {
      setDraft(draftFromReceipt(receipt.data))
      setForeignMode(receipt.data.foreignVatRatePercent != null)
    }
  }, [receipt.data])

  const dirty = useMemo(
    () => Boolean(receipt.data) && JSON.stringify(draft) !== JSON.stringify(draftFromReceipt(receipt.data!)),
    [draft, receipt.data],
  )

  if (receipt.isLoading) return <main className="app-main"><p className="text-sm text-muted-foreground">{t('review.loading')}</p></main>
  if (receipt.isError || !receipt.data) return <main className="app-main"><p role="alert" className="text-sm text-destructive">{t('review.error')}</p></main>

  const item = receipt.data
  const confidence: ReceiptFieldConfidence = item.fieldConfidence ?? {}
  const reviewable = item.status === ReceiptStatus.Extracted || item.status === ReceiptStatus.Reviewed
  const reviewed = item.status === ReceiptStatus.Reviewed
  const bookedEntryId = confirmBook.data?.journalEntryId ?? item.journalEntryId
  const currency = item.currency ?? 'EUR'
  const selectedSupplierMissing = draft.supplierPartnerId && !suppliers.data?.items.some((partner) => partner.id === draft.supplierPartnerId)

  function update<K extends keyof ReviewDraft>(key: K, value: ReviewDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }))
    setMessage(null)
    setError(null)
  }

  // Edits to an amount or the VAT rate keep net / VAT / gross consistent with the rate,
  // so the backend's "net + VAT must equal gross to the cent" check cannot reject the save.
  function updateAmount(key: keyof ReviewDraft, value: string, driver: AmountDriver) {
    setDraft((current) => recalcAmounts(driver, { ...current, [key]: value }))
    setMessage(null)
    setError(null)
  }

  // Foreign (non-deductible) VAT: the whole gross becomes the expense and the German VAT stays
  // 0, so nothing reaches the USt-Voranmeldung. The foreign rate is stored for the record only.
  function toggleForeign(on: boolean) {
    setForeignMode(on)
    setMessage(null)
    setError(null)
    setDraft((current) => {
      if (!on) return { ...current, foreignVatRatePercent: '' }
      const gross = current.grossAmount || current.netAmount
      return { ...current, vatRatePercent: '0', vatAmount: '0', netAmount: gross, grossAmount: gross }
    })
  }

  function updateForeignGross(value: string) {
    setDraft((current) => ({
      ...current,
      grossAmount: value,
      netAmount: value,
      vatAmount: '0',
      vatRatePercent: '0',
    }))
    setMessage(null)
    setError(null)
  }

  async function saveReview() {
    setMessage(null)
    setError(null)
    const netAmount = Number(draft.netAmount)
    const vatAmount = Number(draft.vatAmount)
    const grossAmount = Number(draft.grossAmount)
    if (![netAmount, vatAmount, grossAmount].every(Number.isFinite) || (!draft.invoiceDate && !draft.expenseDate) || (!item.inboundDocumentId && !draft.vatRatePercent)) {
      setError(t('review.validation'))
      return
    }
    const foreignVatRatePercent = foreignMode ? Number(draft.foreignVatRatePercent) : null
    if (foreignMode && !(Number.isFinite(foreignVatRatePercent) && (foreignVatRatePercent as number) > 0)) {
      setError(t('review.foreign.rateRequired'))
      return
    }
    const body: ReviewReceiptRequest = {
      supplierPartnerId: draft.supplierPartnerId || null,
      expenseAccountOverride: draft.expenseAccountOverride || null,
      vatRatePercent: draft.vatRatePercent === '' ? null : Number(draft.vatRatePercent),
      netAmount,
      vatAmount,
      grossAmount,
      foreignVatRatePercent,
      invoiceNumber: draft.invoiceNumber.trim() || null,
      invoiceDate: draft.invoiceDate || null,
      expenseDate: draft.expenseDate || null,
    }
    try {
      await review.mutateAsync(body)
      setMessage(t('review.reviewed'))
    } catch (reviewError) {
      setError(errorDetail(reviewError) ?? t('review.saveError'))
    }
  }

  async function book() {
    setMessage(null)
    setError(null)
    try {
      const result = await confirmBook.mutateAsync()
      setMessage(result.alreadyBooked ? t('review.alreadyBooked') : t('review.booked'))
    } catch (bookError) {
      setError(errorDetail(bookError) ?? t('review.bookError'))
    }
  }

  return (
    <main className="app-main" style={{ maxWidth: '1440px' }}>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <Badge variant="secondary">{t(`status.${item.status}`)}</Badge>
            <Badge variant="outline">{t(`source.${item.source}`)}</Badge>
            {item.source === ReceiptSource.EInvoice && <Badge variant="outline">{t('review.structured')}</Badge>}
          </div>
          <h1 className="text-2xl font-semibold">{item.supplierName ?? item.originalFileName ?? t('review.title')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('review.subtitle', { date: formatDate(item.invoiceDate) })}</p>
        </div>
        <Link to="/belege" className={cn(buttonVariants({ variant: 'outline' }))}>{t('actions.backToQueue')}</Link>
      </div>

      {(item.status === ReceiptStatus.Quarantined || item.status === ReceiptStatus.Duplicate || item.status === ReceiptStatus.Captured) && (
        <p className={cn('mb-5 rounded-lg border px-4 py-3 text-sm', item.status === ReceiptStatus.Quarantined ? 'border-destructive/30 bg-destructive/8 text-destructive' : 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100')}>
          {t(`review.stateHint.${item.status}`)}
        </p>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.08fr)_minmax(420px,0.92fr)]">
        <OriginalViewer receipt={item} />

        <div className="flex min-w-0 flex-col gap-5">
          {bookedEntryId && (
            <Card className="border-primary/30 bg-primary/5">
              <CardContent className="pt-4">
                <p className="text-sm font-semibold text-primary">{t('review.booking.linked')}</p>
                <p className="mt-1 text-sm text-muted-foreground">{t('review.booking.hint')}</p>
                <code className="mt-3 block overflow-x-auto rounded-md bg-card px-3 py-2 text-xs">{bookedEntryId}</code>
              </CardContent>
            </Card>
          )}

          {item.status === ReceiptStatus.Booked && <PaymentPanel receipt={item} />}

          <Card>
            <CardHeader>
              <CardTitle>{t('review.fieldsTitle')}</CardTitle>
              <p className="text-sm text-muted-foreground">{t('review.fieldsHint')}</p>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              <ExtractedField label={t('review.fields.supplier')} confidence={confidence.supplierName}>
                <Select value={draft.supplierPartnerId} disabled={!reviewable || suppliers.isLoading} onChange={(event) => update('supplierPartnerId', event.target.value)}>
                  <option value="">{t('review.fields.noSupplier')}</option>
                  {selectedSupplierMissing && <option value={draft.supplierPartnerId}>{item.supplierName ?? draft.supplierPartnerId}</option>}
                  {suppliers.data?.items.map((partner) => <option key={partner.id} value={partner.id}>{partner.name}</option>)}
                </Select>
                {item.supplierName && <p className="mt-1.5 text-xs text-muted-foreground">{t('review.fields.extractedValue', { value: item.supplierName })}</p>}
              </ExtractedField>

              <ExtractedField label={t('review.fields.supplierVatId')} confidence={confidence.supplierVatId}>
                <Input value={item.supplierVatId ?? ''} readOnly aria-readonly="true" />
              </ExtractedField>

              <ExtractedField label={t('review.fields.invoiceNumber')} confidence={confidence.invoiceNumber}>
                <Input value={draft.invoiceNumber} disabled={!reviewable} onChange={(event) => update('invoiceNumber', event.target.value)} />
              </ExtractedField>

              <ExtractedField label={t('review.fields.invoiceDate')} confidence={confidence.invoiceDate}>
                <Input type="date" value={draft.invoiceDate} disabled={!reviewable} onChange={(event) => update('invoiceDate', event.target.value)} />
              </ExtractedField>

              <div className="rounded-lg border border-border p-3">
                <Label>{t('review.fields.expenseDate')}</Label>
                <Input className="mt-2" type="date" value={draft.expenseDate} disabled={!reviewable} onChange={(event) => update('expenseDate', event.target.value)} />
              </div>

              <div className="rounded-lg border border-border p-3">
                <Label>{t('review.fields.expenseAccount')}</Label>
                <Select className="mt-2" value={draft.expenseAccountOverride} disabled={!reviewable} onChange={(event) => update('expenseAccountOverride', event.target.value)}>
                  <option value="">{t('review.fields.accountAutomatic')}</option>
                  {draft.expenseAccountOverride && !['4980', '6300'].includes(draft.expenseAccountOverride) && <option value={draft.expenseAccountOverride}>{draft.expenseAccountOverride}</option>}
                  <option value="4980">4980 · {t('review.fields.otherExpenseSkr03')}</option>
                  <option value="6300">6300 · {t('review.fields.otherExpenseSkr04')}</option>
                </Select>
              </div>

              {!item.inboundDocumentId && (
                <label className="flex items-center gap-2 text-sm sm:col-span-2">
                  <input type="checkbox" checked={foreignMode} disabled={!reviewable} onChange={(event) => toggleForeign(event.target.checked)} />
                  {t('review.foreign.toggle')}
                </label>
              )}

              {foreignMode ? (
                <>
                  <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100 sm:col-span-2">
                    {t('review.foreign.hint')}
                  </p>
                  <div className="rounded-lg border border-border p-3">
                    <Label htmlFor="foreign-rate">{t('review.foreign.rate')}</Label>
                    <Input id="foreign-rate" className="mt-2" type="number" min="0" max="99.99" step="0.01" value={draft.foreignVatRatePercent} disabled={!reviewable} onChange={(event) => update('foreignVatRatePercent', event.target.value)} />
                  </div>
                  <div className="rounded-lg border border-border p-3">
                    <Label htmlFor="foreign-gross">{t('review.foreign.gross')}</Label>
                    <Input id="foreign-gross" className="mt-2" type="number" min="0" step="0.01" value={draft.grossAmount} disabled={!reviewable} onChange={(event) => updateForeignGross(event.target.value)} />
                  </div>
                </>
              ) : (
                <>
                  <ExtractedField label={t('review.fields.vatRate')} confidence={confidence.vatRatePercent}>
                    <Select value={draft.vatRatePercent} disabled={!reviewable} onChange={(event) => updateAmount('vatRatePercent', event.target.value, 'rate')}>
                      {item.inboundDocumentId && <option value="">{t('review.fields.multiRateEinvoice')}</option>}
                      {!item.inboundDocumentId && <option value="" disabled>{t('review.fields.chooseVatRate')}</option>}
                      <option value="19">19 %</option><option value="7">7 %</option><option value="0">0 % · {t('review.fields.taxFree')}</option>
                    </Select>
                  </ExtractedField>

                  <ExtractedField label={t('review.fields.net')} confidence={confidence.netAmount}>
                    <Input type="number" min="0" step="0.01" value={draft.netAmount} disabled={!reviewable} onChange={(event) => updateAmount('netAmount', event.target.value, 'net')} />
                  </ExtractedField>
                  <ExtractedField label={t('review.fields.vat')} confidence={confidence.vatAmount}>
                    <Input type="number" min="0" step="0.01" value={draft.vatAmount} disabled={!reviewable} onChange={(event) => updateAmount('vatAmount', event.target.value, 'vat')} />
                  </ExtractedField>
                  <ExtractedField label={t('review.fields.gross')} confidence={confidence.grossAmount}>
                    <Input type="number" min="0" step="0.01" value={draft.grossAmount} disabled={!reviewable} onChange={(event) => updateAmount('grossAmount', event.target.value, 'gross')} />
                  </ExtractedField>
                  <p className="text-xs text-muted-foreground sm:col-span-2">{t('review.fields.amountsHint')}</p>
                </>
              )}
            </CardContent>
          </Card>

          {reviewable && (
            <Button variant="outline" disabled={review.isPending} onClick={() => void saveReview()}>
              {review.isPending ? t('review.saving') : t('review.saveAndPreview')}
            </Button>
          )}

          <ProposalPreview id={id} currency={currency} enabled={reviewed} dirty={dirty} />

          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {message && <p role="status" className="text-sm font-medium text-primary">{message}</p>}

          {reviewed && (
            <Card className="border-primary/25">
              <CardContent className="pt-4">
                <p className="text-sm font-semibold">{t('review.confirm.title')}</p>
                <p className="mt-1 text-sm text-muted-foreground">{t('review.confirm.neverAutomatic')}</p>
                <Button className="mt-4 w-full" size="lg" disabled={dirty || !proposalForConfirm.data || confirmBook.isPending} onClick={() => void book()}>
                  {confirmBook.isPending ? t('review.confirm.booking') : t('review.confirm.action')}
                </Button>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </main>
  )
}
