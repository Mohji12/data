import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/apiClient';
import {
  formatInrRevenueCompact,
  formatInrRevenueFull,
  isMobileAdminEmbed,
} from '@/lib/mobileAdminEmbed';

export default function AdminDashboard() {
  const mobileEmbed = isMobileAdminEmbed();
  const { data: summary, isLoading } = useQuery({
    queryKey: ['adminSummary'],
    queryFn: () => apiClient('/admin/misc/summary'),
  });

  const totalUsers = String(summary?.total_users ?? 0);
  const activeUsers = String(summary?.active_users ?? 0);
  const revenueValue = Number(summary?.revenue_estimated ?? 0);
  const revenueFull = formatInrRevenueFull(revenueValue);
  const revenue = mobileEmbed ? formatInrRevenueCompact(revenueValue) : revenueFull;
  const totalVideos = String(summary?.total_videos ?? 0);
  const pendingQuestions = String(summary?.pending_video_questions ?? 0);

  const recentUsers = summary?.recent_users || [];

  return (
    <div className="p-4 sm:p-6 lg:p-8 w-full max-w-full box-border">
      <h1 className="font-display font-bold text-2xl sm:text-3xl text-slate mb-6 sm:mb-8">Admin Dashboard</h1>
      
      {isLoading && <div className="font-mono text-xs text-ink-faint mb-8 animate-pulse">Computing system metrics...</div>}

      <div className="admin-stat-grid grid grid-cols-1 min-[420px]:grid-cols-2 lg:grid-cols-4 gap-3 mb-6 sm:mb-8 w-full">
        {[
          { v: totalUsers, l: 'Total Users', title: undefined as string | undefined },
          { v: activeUsers, l: 'Active Users', title: undefined },
          { v: revenue, l: 'Revenue (INR)', title: revenueFull, money: true },
          { v: totalVideos, l: 'Total Videos', title: undefined },
        ].map((s, i) => (
          <div
            key={i}
            className="admin-stat-card bg-white border border-border-soft rounded-sm p-4 sm:p-6 shadow-sm min-w-0 w-full"
          >
            <div
              className={`admin-stat-value font-display font-black text-slate leading-tight sm:leading-none sm:text-3xl lg:text-4xl ${s.money ? 'admin-stat-value--money' : ''}`}
              title={s.title}
            >
              {s.v}
            </div>
            <div className="font-mono text-[10px] sm:text-[11px] text-ink-faint mt-2 uppercase tracking-wide sm:tracking-widest">
              {s.l}
            </div>
          </div>
        ))}
      </div>

      <div className="mb-6 sm:mb-8 flex flex-col sm:flex-row flex-wrap gap-3">
        <Link
          to="/admin/content/video-questions"
          className="inline-flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2 bg-amber-pale border border-amber/30 rounded-sm px-4 py-3 font-sans text-sm text-slate hover:border-amber/50 transition-colors w-full sm:w-auto"
        >
          <span className="font-display font-bold text-xl sm:text-2xl text-amber tabular-nums">{pendingQuestions}</span>
          <span>Video questions pending moderation</span>
        </Link>
        <Link
          to="/admin/auditorium"
          className="inline-flex items-center rounded-sm border border-border-soft bg-chalk px-4 py-3 font-sans text-sm text-ink-secondary hover:border-mint/30 transition-colors w-full sm:w-auto"
        >
          Auditorium link
        </Link>
      </div>

      <div className="bg-white border border-border-soft rounded-sm shadow-sm w-full max-w-full overflow-hidden">
        <div className="p-4 sm:p-6 border-b border-border-soft flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="font-display font-bold text-lg sm:text-xl text-slate">Recent Registrations</h2>
          <span className="font-mono text-[10px] text-mint bg-mint-pale px-2 py-0.5 rounded-full uppercase tracking-tighter">Live Monitor</span>
        </div>
        <div className="admin-table-wrap overflow-x-auto">
          <table className="w-full min-w-[520px]">
            <thead>
              <tr className="bg-chalk-cool border-b border-border-soft">
                <th className="font-mono text-[10px] text-ink-faint uppercase font-semibold text-left px-6 py-3 whitespace-nowrap">ID</th>
                <th className="font-mono text-[10px] text-ink-faint uppercase font-semibold text-left px-6 py-3 whitespace-nowrap">Name</th>
                <th className="font-mono text-[10px] text-ink-faint uppercase font-semibold text-left px-6 py-3 whitespace-nowrap">Email</th>
                <th className="font-mono text-[10px] text-ink-faint uppercase font-semibold text-left px-6 py-3 whitespace-nowrap">Course</th>
                <th className="font-mono text-[10px] text-ink-faint uppercase font-semibold text-left px-6 py-3 whitespace-nowrap">Status</th>
              </tr>
            </thead>
            <tbody>
              {recentUsers.length === 0 && !isLoading && (
                <tr><td colSpan={5} className="text-center py-8 text-ink-muted font-sans text-sm">No recent signups found.</td></tr>
              )}
              {recentUsers.map((u: any) => (
                <tr key={u.id} className="border-b border-border-soft last:border-0 hover:bg-slate-50 transition-colors">
                  <td className="px-6 py-4 font-mono text-[11px] text-ink-faint">#{u.id}</td>
                  <td className="px-6 py-4 font-sans text-sm font-medium text-slate">{u.name || 'Anonymous'}</td>
                  <td className="px-6 py-4 font-mono text-[11px] text-ink-muted">{u.email}</td>
                  <td className="px-6 py-4 font-mono text-[11px] text-ink-muted truncate max-w-[150px]">{u.subscription || 'N/A'}</td>
                  <td className="px-6 py-4">
                    <span className={`font-mono text-[9px] uppercase tracking-wider px-2 py-1 rounded-sm border ${u.approve === '1' ? 'border-mint/30 text-mint' : 'border-amber/30 text-amber'}`}>
                      {u.approve === '1' ? 'Approved' : 'Pending'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
