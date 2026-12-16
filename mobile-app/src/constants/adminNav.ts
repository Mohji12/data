export type AdminNavItem = {
  label: string;
  path: string;
  external?: boolean;
};

export type AdminNavSection = {
  title: string;
  items: AdminNavItem[];
};

/** Mirrors web `AdminLayout` nav (internal paths open in-app WebView). */
export const ADMIN_NAV_SECTIONS: AdminNavSection[] = [
  {
    title: 'Overview',
    items: [{ label: 'Dashboard (web)', path: '/admin' }],
  },
  {
    title: 'Communication',
    items: [
      { label: 'Whatsapp', path: 'https://www.wapblaster.com/auth/login', external: true },
      { label: 'WhatsApp Bulk', path: 'https://wapp.sakshisoftware.in/', external: true },
      { label: 'Email campaigns', path: '/admin/mail' },
    ],
  },
  {
    title: 'Users',
    items: [
      { label: 'All users', path: '/admin/users' },
      { label: 'Login activity', path: '/admin/login-activity' },
    ],
  },
  {
    title: 'Commerce',
    items: [
      { label: 'Payments', path: '/admin/payments' },
      { label: 'Packages', path: '/admin/packages' },
      { label: 'Extensions', path: '/admin/extensions' },
      { label: 'Extension requests', path: '/admin/extension-requests' },
      { label: 'Coupons', path: '/admin/coupons' },
      { label: 'Event registrations', path: '/admin/events' },
    ],
  },
  {
    title: 'Content',
    items: [
      { label: 'Videos', path: '/admin/content/videos' },
      { label: 'Folders', path: '/admin/content/folders' },
      { label: 'Batches', path: '/admin/content/batches' },
      { label: 'Video questions', path: '/admin/content/video-questions' },
    ],
  },
  {
    title: 'Assessment',
    items: [
      { label: 'Exams', path: '/admin/quiz/exams' },
      { label: 'Questions', path: '/admin/quiz/questions' },
      { label: 'Quiz sections', path: '/admin/quiz/sections' },
      { label: 'Marking types', path: '/admin/quiz/marking-types' },
      { label: 'Results', path: '/admin/quiz/results' },
      { label: 'Attempt limits', path: '/admin/quiz/attempt-limits' },
    ],
  },
  {
    title: 'Misc',
    items: [
      { label: 'Testimonials', path: '/admin/testimonials' },
      { label: 'Auditorium', path: '/admin/auditorium' },
    ],
  },
  {
    title: 'Settings',
    items: [{ label: 'Site options', path: '/admin/settings' }],
  },
];