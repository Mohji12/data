export const registrationExcludedSlugs = new Set([
  'batch-15',
  'ccm-batch-2',
  'ccm-2',
  'ccm-practical',
  'ccm-practical-series',
  'batch-edic-10',
  'edic-10',
  'batch-10-edic-1',
  'edic-1',
  'comprehensive-course-1',
  'comprehensive-1',
  'comprehensive-course-2',
  'comprehensive-2',
  'cp-7',
  'cp-8',
  'practical-series-batch-3',
  'ccm-practical-series-batch-3',
  'ccm-3',
  'ccm-batch-3',
]);

const registrationExcludedNames = new Set([
  'batch 15',
  'ccm batch 2',
  'batch edic 10',
  'comprehensive course 1',
  'comprehensive course 2',
  'practical series batch 3',
  'ccm batch 3',
]);

export function isRegistrationExcludedBatch(row: {
  batch_slug?: string;
  slug?: string;
  batch_name?: string;
  title?: string;
}): boolean {
  const slug = String(row.batch_slug || row.slug || '').trim();
  if (slug && registrationExcludedSlugs.has(slug)) return true;
  const name = String(row.batch_name || row.title || '')
    .trim()
    .toLowerCase();
  return registrationExcludedNames.has(name);
}