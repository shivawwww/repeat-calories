'use client'

import AnalyticsOverview from '@/components/admin/AnalyticsOverview'

export default function AdminAnalyticsPage() {
  return (
    <div>
      <h1 className="font-display text-3xl font-semibold text-ink">Analytics</h1>
      <p className="mt-1 text-sm text-ink-soft">How the business is doing for any period, compared with the period before.</p>
      <div className="mt-5">
        <AnalyticsOverview />
      </div>
    </div>
  )
}
