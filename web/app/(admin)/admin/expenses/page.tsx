'use client'

import ExpensesReportPanel from '@/components/admin/ExpensesReportPanel'
import AllTimeCards from '@/components/admin/AllTimeCards'

export default function ExpensesReportPage() {
  return (
    <div>
      <h1 className="font-display text-3xl font-semibold text-ink">Expenses</h1>
      <p className="mt-1 text-sm text-ink-soft">
        Expenses for any period by category or supplier, unpaid supplier bills, and downloads. Add today&apos;s expenses on the Dashboard.
      </p>
      <div className="mt-5">
        <AllTimeCards kind="expenses" />
      </div>
      <div className="mt-6">
        <ExpensesReportPanel defaultOpen />
      </div>
    </div>
  )
}
