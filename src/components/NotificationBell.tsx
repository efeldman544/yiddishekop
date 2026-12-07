'use client'

import { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'

type Notification = {
  id: string
  type: string | null
  message: string
  candidate_id: string | null
  /** Where this one opens, when it isn't about a candidate. Older rows have
      none, which is the behaviour below falling back to candidate_id. */
  link: string | null
  read: boolean
  created_at: string
}

// Where each kind of admin notification is dealt with. Most rows carry no link
// of their own, and opening the candidate's profile was the wrong place for
// half of them: an intro request is answered on Intros, a meeting request on
// Meetings, a hiring inquiry is a new job. Keyed by type, so rows that already
// exist go to the right place too.
const ADMIN_DESTINATIONS: Record<string, string> = {
  intro_request: '/dashboard/admin/intros',
  meeting_request: '/dashboard/admin/meetings?tab=employer',
  meeting_scheduled: '/dashboard/admin/meetings?tab=employer',
  new_lead: '/dashboard/admin/jobs',
}

export default function NotificationBell({
  candidatePath = '/dashboard/admin/candidates',
  fallbackPath,
  admin = false,
}: {
  /** Send each notification to the admin page that handles its kind. */
  admin?: boolean
  candidatePath?: string
  /** Where to go when a notification names no candidate, or this role has no
      per-candidate page. Without it, clicking marked the item read and sat
      still, which reads as a broken control. */
  fallbackPath?: string
}) {
  const router = useRouter()
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const supabase = createClient()
    let channel: ReturnType<typeof supabase.channel> | null = null

    async function init() {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return

      const { data } = await supabase
        .from('notifications')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(20)
      setNotifications((data as Notification[]) ?? [])

      // Only subscribe to this user's own notifications — without the filter every
      // user would receive everyone's inserts pushed into their bell.
      channel = supabase
        .channel(`notifications-${user.id}`)
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` },
          (payload) => {
            const incoming = payload.new as Notification
            setNotifications(prev => prev.some(n => n.id === incoming.id) ? prev : [incoming, ...prev])
          }
        )
        .subscribe()
    }

    init()
    return () => { if (channel) supabase.removeChannel(channel) }
  }, [])

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  async function handleClick(n: Notification) {
    const supabase = createClient()
    await supabase.from('notifications').update({ read: true }).eq('id', n.id)
    setNotifications(prev => prev.map(x => x.id === n.id ? { ...x, read: true } : x))
    setOpen(false)
    // A row that names its own destination wins: an employer signup has no
    // candidate page to open and used to go nowhere at all.
    if (n.link) router.push(n.link)
    else if (admin && n.type && ADMIN_DESTINATIONS[n.type]) router.push(ADMIN_DESTINATIONS[n.type])
    else if (candidatePath && n.candidate_id) router.push(`${candidatePath}/${n.candidate_id}`)
    else if (fallbackPath) router.push(fallbackPath)
  }

  /**
   * Clears the count in one go. Every unread notification of this user is
   * marked, not only the 20 the list shows, or the number would come back.
   * The bubble goes at once; if saving fails it comes back.
   */
  async function markAllRead() {
    const before = notifications
    setNotifications(prev => prev.map(n => ({ ...n, read: true })))
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return
    const { error } = await supabase.from('notifications').update({ read: true }).eq('user_id', user.id).eq('read', false)
    if (error) {
      console.error('mark all read failed:', error.message)
      setNotifications(before)
    }
  }

  const unreadCount = notifications.filter(n => !n.read).length

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="dash-link-dim relative p-1.5 transition-colors"
      >
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
        </svg>
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center px-0.5">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-2 w-80 bg-white rounded-xl shadow-lg border border-gray-200 z-50 overflow-hidden">
          <div className="px-4 py-2.5 border-b border-gray-100 flex items-center justify-between">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Notifications</p>
            {unreadCount > 0 && (
              <button type="button" onClick={markAllRead} className="text-xs font-medium text-indigo-600 hover:text-indigo-800">
                Mark all read
              </button>
            )}
          </div>
          {notifications.length === 0 ? (
            <div className="px-4 py-8 text-center">
              <p className="text-sm text-gray-400">No notifications yet</p>
            </div>
          ) : (
            <div className="max-h-80 overflow-y-auto divide-y divide-gray-50">
              {notifications.map(n => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => handleClick(n)}
                  className={`w-full text-left px-4 py-3 hover:bg-gray-50 transition-colors ${!n.read ? 'bg-indigo-50/60' : ''}`}
                >
                  <p className={`text-sm leading-snug ${!n.read ? 'font-semibold text-gray-900' : 'text-gray-600'}`}>
                    {n.message}
                  </p>
                  <p className="text-xs text-gray-400 mt-1">
                    {new Date(n.created_at).toLocaleDateString('en-US', {
                      month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
                    })}
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
