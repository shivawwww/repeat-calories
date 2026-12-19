'use client'

import OutstandingPanel from '@/components/admin/OutstandingPanel'

export default function CollectionsPage() {
  return (
    <div>
      <h1 className="font-display text-3xl font-semibold text-ink">Collections</h1>
      <p className="mt-1 text-sm text-ink-soft">Who owes what, how old it is, payments and WhatsApp reminders.</p>
      <div className="mt-5">
        <OutstandingPanel defaultOpen />
      </div>
    </div>
  )
}
