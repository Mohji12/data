/** True when admin is running inside the Expo app WebView. */
export function isMobileAdminEmbed(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { __CCC_MOBILE_ADMIN__?: boolean }).__CCC_MOBILE_ADMIN__)
  );
}

export function ensureMobileAdminDocumentClass(): void {
  if (!isMobileAdminEmbed()) return;
  document.documentElement.classList.add('ccc-mobile-admin');
}

/** Shorter INR for narrow stat cards (full value in title attribute). */
export function formatInrRevenueCompact(value: number): string {
  if (!Number.isFinite(value)) return '₹0';
  if (value >= 1e7) return `₹${(value / 1e7).toFixed(2)} Cr`;
  if (value >= 1e5) return `₹${(value / 1e5).toFixed(2)} L`;
  if (value >= 1e3) return `₹${(value / 1e3).toFixed(1)}K`;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(value);
}

export function formatInrRevenueFull(value: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(value) ? value : 0);
}