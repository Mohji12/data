import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';

type DownloadMessage = {
  type: 'ccc-download';
  filename: string;
  dataUrl: string;
};

export async function handleAdminWebDownload(raw: string): Promise<void> {
  let msg: DownloadMessage;
  try {
    msg = JSON.parse(raw) as DownloadMessage;
  } catch {
    return;
  }
  if (msg.type !== 'ccc-download' || !msg.dataUrl || !msg.filename) return;

  const base64 = msg.dataUrl.includes(',') ? msg.dataUrl.split(',')[1] : msg.dataUrl;
  const safeName = msg.filename.replace(/[^\w.\-]+/g, '_') || 'export.bin';
  const path = `${FileSystem.cacheDirectory}${safeName}`;
  await FileSystem.writeAsStringAsync(path, base64, {
    encoding: FileSystem.EncodingType.Base64,
  });
  const canShare = await Sharing.isAvailableAsync();
  if (canShare) {
    await Sharing.shareAsync(path, { mimeType: guessMime(safeName) });
  }
}

function guessMime(filename: string): string | undefined {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.csv')) return 'text/csv';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.xlsx')) {
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  return undefined;
}