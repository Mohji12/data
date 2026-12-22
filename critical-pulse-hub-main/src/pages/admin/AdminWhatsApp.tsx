// WhatsApp Communication Admin Page
import { useState, useMemo, useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/apiClient';
import { toast } from 'sonner';
import {
  Search,
  MessageCircle,
  Copy,
  Users,
  CheckCircle2,
  XCircle,
  Clock,
  ImagePlus,
  X,
  Upload,
  FileDown,
} from 'lucide-react';
import { getWhatsAppUploadBaseUrl, resolvePublicUploadUrl, resolveWhatsAppUploadUrl } from '@/lib/apiBase';

type BatchRow = { id: number; name: string; status: string };

type AdminUserRow = {
  id: number;
  subscription?: string | null;
  name?: string | null;
  email?: string | null;
  contact_number?: string | null;
  approve?: string | null;
  payment_status?: string | null;
};

type UploadedWhatsAppImage = {
  filename: string;
  relative_path: string;
  public_url: string | null;
  public_url_reachable?: boolean;
  public_url_candidates?: string[];
  storage?: 'disk' | 'cloudinary';
  hint?: string;
};

type ContactListRow = {
  id: string;
  source: string;
  user_id?: number | null;
  phone: string;
  phone_display?: string;
  name: string;
  email?: string | null;
  subscription?: string | null;
  list_id?: number;
};

type UploadListMeta = {
  id: number;
  title: string;
  upload_number?: number | null;
  contact_count: number;
  created_at: string | null;
  original_filename?: string | null;
};

type BatchContactSummary = {
  batch_id: number;
  batch_name: string;
  contact_count: number;
};

function phoneKey(raw: string): string {
  let digits = (raw || '').replace(/\D/g, '');
  if (digits.length === 10) digits = `91${digits}`;
  return digits;
}

function uploadListSectionLabel(list: UploadListMeta): string {
  if (/^Upload \d+$/i.test((list.title || '').trim())) {
    return list.title.trim();
  }
  if (list.upload_number != null) {
    return `Upload ${list.upload_number}`;
  }
  return list.title || 'Upload';
}

const WAP_FIELD_KEYS = ['field_2', 'field_3', 'field_4', 'field_5', 'field_6', 'field_7', 'field_8'] as const;

const NEWONE_FIELD_META: { key: (typeof WAP_FIELD_KEYS)[number]; label: string; placeholder: string }[] = [
  {
    key: 'field_2',
    label: '{{2}} — opening detail',
    placeholder: 'e.g. Thank you for your interest in our critical care courses.',
  },
  {
    key: 'field_3',
    label: '{{3}} — detail continued',
    placeholder: 'e.g. We will share batch schedule and fee details shortly.',
  },
  { key: 'field_4', label: '{{4}}', placeholder: 'Course / batch name or enquiry topic' },
  { key: 'field_5', label: '{{5}}', placeholder: 'Next step for the student' },
  { key: 'field_6', label: '{{6}}', placeholder: 'Support contact or timing' },
  { key: 'field_7', label: '{{7}}', placeholder: 'Extra note (optional line in template)' },
  {
    key: 'field_8',
    label: '{{8}} — before signature',
    placeholder: 'e.g. Visit harishcriticalcareclasses.com for more information.',
  },
];

const NEWONE_SUGGESTED_FIELDS: Record<(typeof WAP_FIELD_KEYS)[number], string> = {
  field_2: 'Thank you for your interest in Harish Critical Care Classes.',
  field_3: 'We have received your enquiry and our academic team will assist you.',
  field_4: 'Please share your preferred batch or course name if you have not already.',
  field_5: 'You can reply on this WhatsApp number for quick support.',
  field_6: 'Support: support@harishcriticalcareclasses.com',
  field_7: 'We look forward to guiding your critical care learning journey.',
  field_8: 'For course details, visit our website.',
};

export default function AdminWhatsApp() {
  const [q, setQ] = useState('');
  const [subscriptions, setSubscriptions] = useState<string[]>([]);
  const [approve, setApprove] = useState('');
  const [message, setMessage] = useState('');
  const [sendMode, setSendMode] = useState<'auto' | 'text' | 'template' | 'custom'>('auto');
  const [templateName, setTemplateName] = useState('');
  const [customTemplateName, setCustomTemplateName] = useState('');
  const [templateLanguage, setTemplateLanguage] = useState('en');
  const [wapblasterLanguage, setWapblasterLanguage] = useState('en_US');
  const [templateBodyParams, setTemplateBodyParams] = useState('');
  const [autoReplyOnInbound, setAutoReplyOnInbound] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [externalNumbers, setExternalNumbers] = useState('');
  const [uploadedImage, setUploadedImage] = useState<UploadedWhatsAppImage | null>(null);
  const [imageUploading, setImageUploading] = useState(false);
  // Bulk sending state
  const [selectedUserIds, setSelectedUserIds] = useState<Set<number>>(new Set());
  const [bulkStep, setBulkStep] = useState<number | null>(null); // null means modal closed, index otherwise
  const [isBatchDropdownOpen, setIsBatchDropdownOpen] = useState(false);
  const [apiResult, setApiResult] = useState<{
    total: number;
    sent: number;
    failed: number;
    cold_recipients?: number | null;
    warm_recipients?: number | null;
    failures: { phone: string; error?: string; status_code?: number }[];
    successes?: {
      phone: string;
      provider_message_id?: string | null;
      provider_status?: string | null;
      provider_note?: string | null;
    }[];
  } | null>(null);
  const [apiProvider, setApiProvider] = useState<'wapblaster' | 'meta'>('wapblaster');
  const [contactTab, setContactTab] = useState<
    'batches' | 'students' | 'wapblaster' | 'inbound' | 'manual' | 'uploads'
  >('batches');
  const [selectedBatchName, setSelectedBatchName] = useState<string | null>(null);
  const [selectedUploadListId, setSelectedUploadListId] = useState<number | null>(null);
  const [contactFileUploading, setContactFileUploading] = useState(false);
  const [importingStudentsCache, setImportingStudentsCache] = useState(false);
  const [extraRecipientKeys, setExtraRecipientKeys] = useState<Set<string>>(new Set());
  const [extraRecipientMeta, setExtraRecipientMeta] = useState<
    Record<string, { phone: string; name: string; user_id?: number | null; email?: string | null }>
  >({});
  const [wapblasterTemplate, setWapblasterTemplate] = useState('newone');
  const [wapFields, setWapFields] = useState<Record<(typeof WAP_FIELD_KEYS)[number], string>>({
    ...NEWONE_SUGGESTED_FIELDS,
  });
  const [button0, setButton0] = useState('');
  const [headerImageUrlOverride, setHeaderImageUrlOverride] = useState('');
  const [field1Default, setField1Default] = useState('');
  const queryClient = useQueryClient();

  // Fetch template from backend
  const { data: whatsappTemplateConfig } = useQuery({
    queryKey: ['whatsappTemplate'],
    queryFn: async () => {
      const res = await apiClient('/admin/whatsapp/template');
      setMessage(res.template);
      if (res.default_template_name) setTemplateName(res.default_template_name);
      if (res.default_template_language) setTemplateLanguage(res.default_template_language);
      if (res.custom_message_template_name) setCustomTemplateName(res.custom_message_template_name);
      if (res.custom_message_template_language && (sendMode === 'custom' || sendMode === 'auto')) {
        setTemplateLanguage(res.custom_message_template_language);
      }
      if (typeof res.auto_reply_on_inbound === 'boolean') {
        setAutoReplyOnInbound(res.auto_reply_on_inbound);
      }
      if (res.wapblaster_default_template_name) {
        setWapblasterTemplate(res.wapblaster_default_template_name);
      }
      if (res.wapblaster_default_template_language) {
        setWapblasterLanguage(res.wapblaster_default_template_language);
      }
      if (res.wapblaster_configured) {
        setApiProvider('wapblaster');
      } else if (res.meta_configured) {
        setApiProvider('meta');
      }
      return res;
    },
    staleTime: Infinity,
  });

  const { data: wapblasterStatus } = useQuery({
    queryKey: ['wapblasterStatus'],
    queryFn: () => apiClient('/admin/whatsapp/wapblaster/status'),
    enabled: apiProvider === 'wapblaster',
    staleTime: 60_000,
  });

  const { data: uploadListsData } = useQuery({
    queryKey: ['whatsappContactLists'],
    queryFn: () => apiClient('/admin/whatsapp/contact-lists') as Promise<{ items: UploadListMeta[] }>,
    staleTime: 30_000,
  });
  const uploadLists = uploadListsData?.items ?? [];
  const selectedUploadList = useMemo(
    () => uploadLists.find((l) => l.id === selectedUploadListId) ?? null,
    [uploadLists, selectedUploadListId],
  );

  useEffect(() => {
    if (contactTab !== 'uploads') return;
    if (selectedUploadListId != null) return;
    if (uploadLists.length > 0) {
      setSelectedUploadListId(uploadLists[0].id);
    }
  }, [contactTab, selectedUploadListId, uploadLists]);

  const { data: batchSummaryData, isLoading: batchSummaryLoading } = useQuery({
    queryKey: ['whatsappContactBatches'],
    queryFn: () =>
      apiClient('/admin/whatsapp/contacts/batches') as Promise<{ items: BatchContactSummary[] }>,
    enabled: contactTab === 'batches',
    staleTime: 60_000,
  });
  const batchSummaries = batchSummaryData?.items ?? [];

  useEffect(() => {
    if (contactTab !== 'batches') return;
    if (selectedBatchName != null) return;
    if (batchSummaries.length > 0) {
      setSelectedBatchName(batchSummaries[0].batch_name);
    }
  }, [contactTab, selectedBatchName, batchSummaries]);

  const { data: batchContactData, isLoading: batchContactsLoading } = useQuery({
    queryKey: ['whatsappBatchContacts', selectedBatchName, q, approve],
    enabled: contactTab === 'batches' && selectedBatchName != null,
    queryFn: () => {
      const p = new URLSearchParams({
        source: 'students',
        limit: '500',
        batch: selectedBatchName!,
      });
      if (q.trim()) p.set('q', q.trim());
      if (approve !== '') p.set('approve', approve);
      return apiClient(`/admin/whatsapp/contacts?${p.toString()}`);
    },
  });
  const batchContacts = (batchContactData?.items ?? []) as ContactListRow[];

  const altContactsEnabled =
    contactTab === 'wapblaster' ||
    contactTab === 'inbound' ||
    (contactTab === 'uploads' && selectedUploadListId != null);

  const { data: altContactData, isLoading: altContactsLoading } = useQuery({
    queryKey: ['whatsappContacts', contactTab, selectedUploadListId, q],
    queryFn: () => {
      if (contactTab === 'uploads' && selectedUploadListId != null) {
        return apiClient(
          `/admin/whatsapp/contacts?source=upload&list_id=${selectedUploadListId}&limit=500&q=${encodeURIComponent(q.trim())}`,
        );
      }
      const source = contactTab === 'wapblaster' ? 'wapblaster_sync' : 'inbound_webhook';
      return apiClient(
        `/admin/whatsapp/contacts?source=${source}&limit=500&q=${encodeURIComponent(q.trim())}`,
      );
    },
    enabled: altContactsEnabled,
    staleTime: 30_000,
  });

  const altContacts = (altContactData?.items || []) as ContactListRow[];

  const importStudentsToWapCache = async () => {
    setImportingStudentsCache(true);
    try {
      const res = (await apiClient('/admin/whatsapp/wapblaster/cache-import-students', {
        method: 'POST',
      })) as { imported?: number; skipped?: number };
      toast.success(`Loaded ${res.imported ?? 0} student contacts into this list`);
      await queryClient.invalidateQueries({ queryKey: ['whatsappContacts'] });
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setImportingStudentsCache(false);
    }
  };

  const handleContactListUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const name = file.name.toLowerCase();
    if (!name.endsWith('.csv') && !name.endsWith('.xlsx')) {
      toast.error('Use a CSV or XLSX file');
      return;
    }
    setContactFileUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = (await apiClient('/admin/whatsapp/contact-lists/upload', {
        method: 'POST',
        body: fd,
      })) as UploadListMeta & { skipped_duplicates?: number };
      toast.success(`Created ${res.title} with ${res.contact_count} contacts`);
      setContactTab('uploads');
      setSelectedUploadListId(res.id);
      await queryClient.invalidateQueries({ queryKey: ['whatsappContactLists'] });
      await queryClient.invalidateQueries({ queryKey: ['whatsappContacts'] });
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Contact upload failed');
    } finally {
      setContactFileUploading(false);
    }
  };

  const saveTemplate = async () => {
    try {
      setIsSaving(true);
      await apiClient('/admin/whatsapp/template', {
        method: 'POST',
        body: JSON.stringify({
          template: message,
          auto_reply_on_inbound: autoReplyOnInbound,
        }),
      });
      toast.success('Template saved successfully');
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setIsSaving(false);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(jpeg|jpg|png|webp)$/i.test(file.type)) {
      toast.error('Use JPG, PNG, or WEBP (max 5MB)');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Image must be 5MB or smaller');
      return;
    }
    setImageUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = (await apiClient('/admin/whatsapp/upload-image', {
        method: 'POST',
        body: fd,
      })) as UploadedWhatsAppImage;
      setUploadedImage(res);
      if (res.storage === 'cloudinary' || res.public_url_reachable) {
        toast.success(
          res.storage === 'cloudinary'
            ? 'Header image hosted on Cloudinary — safe for WhatsApp templates'
            : 'Header image is public — safe to use for template send',
        );
      } else {
        toast.error(
          res.hint ||
            'Image saved on this API server, but Meta cannot download it at the public URL (often HTTP 404). On EC2, fix nginx for /upload/whatsapp/ or set WHATSAPP_MEDIA_PUBLIC_BASE_URL on the server.',
          { duration: 14_000 },
        );
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Image upload failed');
    } finally {
      setImageUploading(false);
    }
  };

  const apiPublicBase =
    (wapblasterStatus as { api_public_base_url?: string | null } | undefined)?.api_public_base_url ||
    (whatsappTemplateConfig as { api_public_base_url?: string | null } | undefined)?.api_public_base_url ||
    getWhatsAppUploadBaseUrl();

  const imagePreviewUrl = uploadedImage
    ? resolvePublicUploadUrl(uploadedImage.relative_path) || resolveWhatsAppUploadUrl(uploadedImage.relative_path)
    : null;

  const wapblasterHeaderImageUrl = (() => {
    const override = headerImageUrlOverride.trim();
    if (override) return override;
    if (!uploadedImage) return null;
    if (uploadedImage.storage === 'cloudinary' && uploadedImage.public_url) return uploadedImage.public_url;
    if (uploadedImage.public_url_reachable && uploadedImage.public_url) return uploadedImage.public_url;
    return resolveWhatsAppUploadUrl(uploadedImage.relative_path);
  })();

  const logWhatsAppAction = async (userId: number) => {
    try {
      await apiClient('/admin/whatsapp/log', {
        method: 'POST',
        body: JSON.stringify({ user_id: userId, message }),
      });
    } catch (e) {
      console.error('Failed to log WhatsApp action', e);
    }
  };

  const queryString = useMemo(() => {
    const p = new URLSearchParams();
    if (q.trim()) p.set('q', q.trim());
    if (subscriptions.length > 0) {
      subscriptions.forEach(s => p.append('subscription', s));
    }
    if (approve !== '') p.set('approve', approve);
    p.set('limit', '500'); // Load more for communication
    return p.toString();
  }, [q, subscriptions, approve]);

  const { data: batches } = useQuery({
    queryKey: ['adminMiscBatches'],
    queryFn: () => apiClient('/admin/misc/batches') as Promise<BatchRow[]>,
  });

  const { data, isLoading } = useQuery({
    queryKey: ['adminUsers', queryString],
    queryFn: () => apiClient(`/admin/users?${queryString}`),
  });

  const users = (data?.items || []) as AdminUserRow[];
  const activeBatches = (batches || []).filter((b) => String(b.status ?? '1') === '1');

  const copyNumbers = () => {
    const numbers = users
      .map((u) => u.contact_number?.trim())
      .filter(Boolean)
      .join(', ');
    if (!numbers) {
      toast.error('No contact numbers found in current filter');
      return;
    }
    navigator.clipboard.writeText(numbers);
    toast.success('All contact numbers copied to clipboard');
  };

  const openWhatsApp = (phone: string, userId?: number) => {
    let cleanPhone = phone.replace(/\D/g, '');
    if (!cleanPhone) {
      toast.error('Invalid phone number');
      return;
    }
    // If it's 10 digits, assume India (+91)
    if (cleanPhone.length === 10) {
      cleanPhone = '91' + cleanPhone;
    }
    const encodedMsg = encodeURIComponent(message);
    
    if (userId) logWhatsAppAction(userId);
    
    window.open(`https://wa.me/${cleanPhone}?text=${encodedMsg}`, '_blank');
  };

  const selectedUsers = users.filter(u => selectedUserIds.has(u.id));

  const toggleUserSelection = (userId: number) => {
    const next = new Set(selectedUserIds);
    if (next.has(userId)) next.delete(userId);
    else next.add(userId);
    setSelectedUserIds(next);
  };

  const toggleAllUsers = () => {
    if (selectedUserIds.size === users.length && users.length > 0) {
      setSelectedUserIds(new Set());
    } else {
      setSelectedUserIds(new Set(users.map(u => u.id)));
    }
  };

  const toggleSubscription = (name: string) => {
    setSubscriptions(prev => 
      prev.includes(name) ? prev.filter(s => s !== name) : [...prev, name]
    );
  };

  const parsedExternalNumbers = useMemo(() => {
    return externalNumbers
      .split(/[\n,]/)
      .map(n => n.trim().replace(/\D/g, ''))
      .filter(n => n.length >= 10);
  }, [externalNumbers]);

  const allRecipients = useMemo(() => {
    const fromUsers = selectedUsers.map((u) => ({
      id: u.id,
      name: u.name || 'User',
      phone: u.contact_number || '',
      isExternal: false,
      email: u.email || null,
    }));
    const fromExternal = parsedExternalNumbers.map((n, i) => ({
      id: -1000 - i,
      name: `External ${i + 1}`,
      phone: n,
      isExternal: true,
      email: null as string | null,
    }));
    const fromExtra = Array.from(extraRecipientKeys).map((key, i) => {
      const meta = extraRecipientMeta[key];
      return {
        id: -2000 - i,
        name: meta?.name || 'Contact',
        phone: meta?.phone || key,
        isExternal: true,
        email: meta?.email ?? null,
        user_id: meta?.user_id ?? null,
      };
    });
    const seen = new Set<string>();
    const merged = [...fromUsers, ...fromExternal, ...fromExtra].filter((r) => {
      const key = phoneKey(r.phone);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    return merged;
  }, [selectedUsers, parsedExternalNumbers, extraRecipientKeys, extraRecipientMeta]);

  const toggleBatchContactRow = (row: ContactListRow) => {
    if (row.user_id != null) {
      toggleUserSelection(row.user_id);
      return;
    }
    toggleExtraContact(row);
  };

  const toggleAllBatchContacts = () => {
    const ids = batchContacts.map((r) => r.user_id).filter((id): id is number => id != null);
    if (ids.length === 0) return;
    const allSelected = ids.every((id) => selectedUserIds.has(id));
    const next = new Set(selectedUserIds);
    if (allSelected) {
      ids.forEach((id) => next.delete(id));
    } else {
      ids.forEach((id) => next.add(id));
    }
    setSelectedUserIds(next);
  };

  const toggleExtraContact = (row: ContactListRow) => {
    const key = phoneKey(row.phone);
    if (!key) return;
    if (extraRecipientKeys.has(key)) {
      setExtraRecipientKeys((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
      setExtraRecipientMeta((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    } else {
      setExtraRecipientKeys((prev) => new Set(prev).add(key));
      setExtraRecipientMeta((prev) => ({
        ...prev,
        [key]: {
          phone: row.phone,
          name: row.name,
          user_id: row.user_id,
          email: row.email,
        },
      }));
    }
  };

  const bulkSendMutation = useMutation({
    mutationFn: async () => {
      if (allRecipients.length === 0) {
        throw new Error('Please select users or add external numbers');
      }
      if (apiProvider === 'wapblaster') {
        if (!wapblasterTemplate.trim()) {
          throw new Error('Select a WapBlaster template');
        }
        const headerUrl = wapblasterHeaderImageUrl;
        if (!headerUrl) {
          throw new Error(
            'This template needs a header image. Upload one under “Attach image”, with API_PUBLIC_BASE_URL set on the server.',
          );
        }
        const lang = (wapblasterLanguage || 'en_US').trim() || 'en_US';
        const recipients = allRecipients.map((r) => ({
          user_id: r.isExternal ? (r as { user_id?: number | null }).user_id ?? null : r.id,
          name: r.name,
          phone: r.phone,
          first_name: r.name?.split(/\s+/)[0] || null,
          email: (r as { email?: string | null }).email ?? null,
        }));
        const body: Record<string, unknown> = {
          template_name: wapblasterTemplate.trim(),
          template_language: lang,
          header_image: headerUrl,
          button_0: button0.trim() || null,
          field_1_default: field1Default.trim() || null,
          recipients,
          dedupe: true,
        };
        for (const k of WAP_FIELD_KEYS) {
          body[k] = wapFields[k].trim() || null;
        }
        return apiClient('/admin/whatsapp/wapblaster/bulk-send', {
          method: 'POST',
          body: JSON.stringify(body),
        });
      }
      if (sendMode === 'text' && !message.trim() && !uploadedImage) {
        throw new Error('Type a message and/or attach an image');
      }
      if ((sendMode === 'custom' || sendMode === 'auto') && !message.trim() && !uploadedImage) {
        throw new Error('Type your message first (and/or attach an image)');
      }
      if (sendMode === 'template' && !templateName.trim()) {
        throw new Error('Template name is required for template mode');
      }
      const recipients = allRecipients.map((r) => ({
        user_id: r.isExternal ? null : r.id,
        name: r.name,
        phone: r.phone,
      }));
      const bodyParams = templateBodyParams
        .split(/[\n,]/)
        .map((p) => p.trim())
        .filter(Boolean);
      return apiClient('/admin/whatsapp/bulk-send', {
        method: 'POST',
        body: JSON.stringify({
          send_mode: sendMode,
          message:
            sendMode === 'text' || sendMode === 'custom' || sendMode === 'auto'
              ? message.trim()
              : null,
          template_name:
            sendMode === 'custom' || sendMode === 'auto'
              ? customTemplateName.trim() || null
              : sendMode === 'template'
                ? templateName.trim()
                : null,
          template_language: templateLanguage.trim() || 'en',
          template_body_params: sendMode === 'template' ? bodyParams : [],
          image_filename: uploadedImage?.filename || null,
          recipients,
          dedupe: true,
        }),
      });
    },
    onSuccess: (res: any) => {
      setApiResult({
        total: Number(res?.total || 0),
        sent: Number(res?.sent || 0),
        failed: Number(res?.failed || 0),
        cold_recipients: res?.cold_recipients ?? null,
        warm_recipients: res?.warm_recipients ?? null,
        failures: Array.isArray(res?.failures) ? res.failures : [],
        successes: Array.isArray(res?.successes) ? res.successes : [],
      });
      const cold = res?.cold_recipients;
      const warm = res?.warm_recipients;
      const extra =
        cold != null && warm != null ? ` (${cold} first-time via template, ${warm} free text)` : '';
      toast.success(`Bulk dispatch finished. Sent ${res?.sent || 0}/${res?.total || 0}${extra}`);
      queryClient.invalidateQueries({ queryKey: ['adminUsers'] });
      queryClient.invalidateQueries({ queryKey: ['whatsappContacts'] });
      queryClient.invalidateQueries({ queryKey: ['whatsappContactLists'] });
      queryClient.invalidateQueries({ queryKey: ['wapblasterStatus'] });
    },
    onError: (e: any) => {
      toast.error(e?.message || 'Bulk dispatch failed');
    },
  });

  const startBulkSend = () => {
    if (allRecipients.length === 0) {
      toast.error('Please select users or add external numbers');
      return;
    }
    setBulkStep(0);
  };

  const nextBulkStep = () => {
    if (bulkStep === null) return;
    if (bulkStep < allRecipients.length - 1) {
      setBulkStep(bulkStep + 1);
    } else {
      setBulkStep(null);
      toast.success('Bulk sending sequence completed');
    }
  };

  return (
    <div className="p-6 lg:p-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-3xl text-slate">WhatsApp Communication</h1>
          <p className="font-mono text-[11px] text-ink-faint mt-1 uppercase tracking-wider">
            WapBlaster templates, contact lists, and optional Meta bulk API
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
          <select
            value={apiProvider}
            onChange={(e) => setApiProvider(e.target.value as 'wapblaster' | 'meta')}
            className="bg-chalk-warm border border-border-soft rounded-sm py-2 px-3 text-sm focus:outline-none focus:border-mint"
          >
            <option value="wapblaster">WapBlaster (templates)</option>
            <option value="meta">Meta Cloud API</option>
          </select>
        </div>
      </div>

      {apiProvider === 'wapblaster' && wapblasterStatus && (
        <div className="rounded-sm border border-border-soft bg-chalk-warm px-4 py-3 font-mono text-[10px] text-ink-faint">
          {wapblasterStatus.configured ? (
            <>
              WapBlaster API configured — template send is ready
              {wapblasterStatus.account?.usage?.messages != null && (
                <>
                  {' '}
                  · messages used{' '}
                  {String(wapblasterStatus.account.usage.messages.used ?? '?')} /{' '}
                  {String(wapblasterStatus.account.usage.messages.limit ?? '?')}
                </>
              )}
              {(wapblasterStatus.account_unavailable || !wapblasterStatus.account) &&
                !wapblasterStatus.error && (
                <span className="text-ink-muted">
                  {' '}
                  · plan usage API not available on this host (normal for WapBlaster)
                </span>
              )}
              {wapblasterStatus.error &&
                !String(wapblasterStatus.error).toLowerCase().includes('invalid json') && (
                <span className="text-blush ml-2">{wapblasterStatus.error}</span>
              )}
            </>
          ) : (
            <span className="text-blush">
              WapBlaster is not configured — set WAPBLASTER_ACCESS_TOKEN and WAPBLASTER_VENDOR_UID on the API server.
            </span>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-1 space-y-6">
          <div className="bg-chalk border border-border-soft rounded-sm p-6 space-y-4 shadow-sm">
            <h3 className="font-sans text-sm font-semibold text-slate flex items-center gap-2">
              <MessageCircle size={16} className="text-mint" />
              Custom message
            </h3>
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Type the message you want to send to users..."
              rows={6}
              className="w-full bg-chalk-warm border border-border-soft rounded-sm py-2 px-3 text-sm focus:outline-none focus:border-mint transition-colors"
            />
            <button
              onClick={saveTemplate}
              disabled={isSaving || !message.trim()}
              className="w-full bg-chalk-cool text-slate border border-border-soft rounded-sm px-4 py-2 font-sans text-[11px] font-semibold hover:bg-chalk-warm transition-all disabled:opacity-50"
            >
              {isSaving ? 'Saving...' : 'Save as default draft'}
            </button>
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={autoReplyOnInbound}
                onChange={(e) => setAutoReplyOnInbound(e.target.checked)}
                className="mt-0.5 rounded-sm border-border-soft text-mint focus:ring-mint"
              />
              <span className="text-[10px] text-ink-faint leading-relaxed">
                <strong>Auto-reply when user messages first</strong> — sends this draft as free text when someone
                texts your business number (opens the 24h window for follow-ups).
              </span>
            </label>
            <p className="text-[10px] text-ink-faint">
              Used for <strong>Auto / Custom (API)</strong> and pre-filled when you open WhatsApp manually (icon per user).
            </p>
          </div>

          <div className="bg-chalk border border-border-soft rounded-sm p-6 space-y-4 shadow-sm">
            <h3 className="font-sans text-sm font-semibold text-slate flex items-center gap-2">
              <ImagePlus size={16} className="text-sky-500" />
              Attach image (optional)
            </h3>
            <label className="block">
              <span className="sr-only">Upload image</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={imageUploading}
                onChange={(e) => void handleImageUpload(e)}
                className="block w-full text-xs text-ink-muted file:mr-3 file:py-2 file:px-3 file:rounded-sm file:border-0 file:bg-slate file:text-chalk file:font-semibold"
              />
            </label>
            {imageUploading && (
              <p className="font-mono text-[10px] text-ink-faint animate-pulse">Uploading…</p>
            )}
            {uploadedImage && imagePreviewUrl && (
              <div className="relative border border-border-soft rounded-sm overflow-hidden bg-chalk-warm">
                <img src={imagePreviewUrl} alt="WhatsApp attachment preview" className="w-full max-h-40 object-contain" />
                <button
                  type="button"
                  onClick={() => setUploadedImage(null)}
                  className="absolute top-2 right-2 p-1 rounded-full bg-slate/80 text-chalk hover:bg-slate"
                  title="Remove image"
                >
                  <X size={14} />
                </button>
                <p className="font-mono text-[9px] text-ink-faint p-2 truncate" title={uploadedImage.filename}>
                  Stored: {uploadedImage.filename}
                </p>
                {uploadedImage.public_url_reachable === false && (
                  <div className="border-t border-border-soft bg-red-50 px-2 py-2 text-[10px] text-red-800 leading-relaxed">
                    Meta cannot fetch this file at{' '}
                    <span className="font-mono break-all">{uploadedImage.public_url || apiPublicBase}</span>. Upload
                    again while signed in to <strong>production</strong> admin (API at{' '}
                    <span className="font-mono">{apiPublicBase}</span>), or paste any working HTTPS image URL in{' '}
                    <strong>Header image URL</strong> below.
                  </div>
                )}
              </div>
            )}
            <p className="text-[10px] text-ink-faint leading-relaxed">
              Image is saved under <code className="font-mono">uploads/whatsapp/</code> on the server.
              <strong> Free text</strong> mode sends image + caption via API (24h window).
              <strong> Custom/template</strong> modes need an approved Meta template with <strong>IMAGE</strong> header and public HTTPS{' '}
              <code className="font-mono">API_PUBLIC_BASE_URL</code>.
            </p>
          </div>

          <div className="bg-chalk border border-border-soft rounded-sm p-6 space-y-4 shadow-sm">
            <h3 className="font-sans text-sm font-semibold text-slate flex items-center gap-2">
              <Users size={16} className="text-sky-500" />
              External Numbers
            </h3>
            <textarea
              value={externalNumbers}
              onChange={(e) => setExternalNumbers(e.target.value)}
              placeholder="Paste numbers here (comma or newline separated)..."
              rows={4}
              className="w-full bg-chalk-warm border border-border-soft rounded-sm py-2 px-3 text-sm focus:outline-none focus:border-mint transition-colors"
            />
            <div className="flex flex-col gap-2">
              <button
                onClick={copyNumbers}
                className="w-full inline-flex items-center justify-center gap-2 bg-slate text-chalk rounded-sm px-4 py-2 font-sans text-[11px] font-semibold hover:bg-slate-light transition-all"
              >
                <Copy size={12} />
                Copy Filtered Numbers
              </button>
              <button
                onClick={startBulkSend}
                disabled={allRecipients.length === 0}
                className="w-full bg-mint text-slate px-4 py-2 rounded-sm font-sans text-[11px] font-bold hover:bg-mint-light transition-all shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {allRecipients.length > 0 ? `Start Manual Bulk Sequence (${allRecipients.length})` : 'Start Manual Bulk Sequence'}
              </button>
            </div>
          </div>

          <div className="bg-chalk border border-border-soft rounded-sm p-6 space-y-4 shadow-sm">
            <h3 className="font-sans text-sm font-semibold text-slate flex items-center gap-2">
              <MessageCircle size={16} className="text-blush" />
              {apiProvider === 'wapblaster' ? 'Send WapBlaster template' : 'Send via API'}
            </h3>
            {apiProvider === 'wapblaster' ? (
              <div className="space-y-3">
                <div>
                  <label className="font-mono text-[10px] text-ink-faint uppercase tracking-wide">Template</label>
                  <input
                    value={wapblasterTemplate}
                    onChange={(e) => setWapblasterTemplate(e.target.value)}
                    placeholder="newone"
                    className="mt-1 w-full bg-chalk-warm border border-border-soft rounded-sm py-2 px-3 text-sm focus:outline-none focus:border-mint"
                  />
                  <p className="text-[10px] text-ink-faint mt-1">
                    Must match the <strong>approved</strong> template in WapBlaster/Meta exactly. The API only fills{' '}
                    {'{{1}}'}–{'{{8}}'}; greeting, footer, and sign-off are fixed in Meta.
                  </p>
                </div>
                <div className="rounded-sm border border-amber-200 bg-amber-50 px-3 py-2 text-[10px] text-amber-950 leading-relaxed">
                  <strong>Wrong org name (e.g. Sankalp)?</strong> That text is not from this form — Meta sent a different
                  approved template. If you see &quot;Dear…&quot;, &quot;Team Sankalp…&quot;, or feedback boilerplate, your{' '}
                  <strong>template name/language</strong> or WapBlaster WhatsApp account is not the Harish{' '}
                  <strong>newone</strong> layout. In WapBlaster → Templates, open <strong>newone</strong> (
                  <strong>en_US</strong>) and confirm the preview matches the box below before sending again.
                </div>
                <div className="rounded-sm border border-border-soft bg-chalk-warm p-3 font-sans text-[11px] text-ink-faint leading-relaxed whitespace-pre-wrap">
                  {`Hello {{1}}  ← recipient name (automatic)\nWe appreciate your enquiry with us!\n\n{{2}}\n{{3}}\n\n{{4}}\n{{5}}\n{{6}}\n\n{{7}}\n\nThank you for the enquiry with us.\n{{8}}\n\n🙂 Thanks for taking a moment to read this message.\nDr. Harish Mallapura Maheshwarappa`}
                </div>
                <p className="text-[10px] text-ink-faint">
                  Only {'{{2}}'}–{'{{8}}'} come from the fields below. Lines like the 🙂 message and Dr. Harish signature
                  must already be in the Meta template — they cannot be added via the API.
                </p>
                <button
                  type="button"
                  onClick={() => setWapFields({ ...NEWONE_SUGGESTED_FIELDS })}
                  className="text-[11px] font-semibold text-mint hover:underline"
                >
                  Reset {'{{2}}'}–{'{{8}}'} to suggested enquiry text
                </button>
                <div>
                  <label className="font-mono text-[10px] text-ink-faint uppercase tracking-wide">Language</label>
                  <input
                    value={wapblasterLanguage}
                    onChange={(e) => setWapblasterLanguage(e.target.value)}
                    placeholder="en_US"
                    className="mt-1 w-full bg-chalk-warm border border-border-soft rounded-sm py-2 px-3 text-sm focus:outline-none focus:border-mint"
                  />
                  <p className="text-[10px] text-ink-faint mt-1">
                    Use <strong>en_US</strong> for template <strong>newone</strong> (not <code className="font-mono">en</code>
                    ).
                  </p>
                </div>
                <div>
                  <label className="font-mono text-[10px] text-ink-faint uppercase tracking-wide">
                    {'{{1}}'} fallback name (if contact has no name)
                  </label>
                  <input
                    value={field1Default}
                    onChange={(e) => setField1Default(e.target.value)}
                    placeholder="Student"
                    className="mt-1 w-full bg-chalk-warm border border-border-soft rounded-sm py-2 px-3 text-sm focus:outline-none focus:border-mint"
                  />
                </div>
                <div>
                  <label className="font-mono text-[10px] text-ink-faint uppercase tracking-wide">
                    Header image URL (HTTPS, optional override)
                  </label>
                  <input
                    value={headerImageUrlOverride}
                    onChange={(e) => setHeaderImageUrlOverride(e.target.value)}
                    placeholder="https://…/image.jpg (must be public; Meta fetches this)"
                    className="mt-1 w-full bg-chalk-warm border border-border-soft rounded-sm py-2 px-3 text-sm focus:outline-none focus:border-mint"
                  />
                  <p className="text-[10px] text-ink-faint mt-1">
                    Meta downloads from{' '}
                    <code className="font-mono">{apiPublicBase}/upload/whatsapp/…</code>. If upload shows unreachable,
                    paste any public HTTPS image URL here (e.g. your site CDN).
                  </p>
                  {wapblasterHeaderImageUrl && (
                    <a
                      href={wapblasterHeaderImageUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-block mt-1 text-[10px] font-semibold text-mint hover:underline"
                    >
                      Test header URL in browser
                    </a>
                  )}
                </div>
                {NEWONE_FIELD_META.map(({ key, label, placeholder }) => (
                  <div key={key}>
                    <label className="font-mono text-[10px] text-ink-faint uppercase tracking-wide">{label}</label>
                    <input
                      value={wapFields[key]}
                      onChange={(e) => setWapFields((prev) => ({ ...prev, [key]: e.target.value }))}
                      placeholder={placeholder}
                      className="mt-1 w-full bg-chalk-warm border border-border-soft rounded-sm py-2 px-3 text-sm focus:outline-none focus:border-mint"
                    />
                  </div>
                ))}
                <div>
                  <label className="font-mono text-[10px] text-ink-faint uppercase tracking-wide">
                    Website button URL suffix (button_0)
                  </label>
                  <input
                    value={button0}
                    onChange={(e) => setButton0(e.target.value)}
                    placeholder="Optional dynamic URL part"
                    className="mt-1 w-full bg-chalk-warm border border-border-soft rounded-sm py-2 px-3 text-sm focus:outline-none focus:border-mint"
                  />
                </div>
                <p className="text-[10px] text-ink-faint">
                  Use the image uploader above for the template header. {'{{1}}'} is each recipient&apos;s first name.
                </p>
              </div>
            ) : (
              <>
            <div className="space-y-2">
              <label className="font-mono text-[10px] text-ink-faint uppercase tracking-wide">Send mode</label>
              <select
                value={sendMode}
                onChange={(e) => setSendMode(e.target.value as 'auto' | 'text' | 'template' | 'custom')}
                className="w-full bg-chalk-warm border border-border-soft rounded-sm py-2 px-3 text-sm focus:outline-none focus:border-mint transition-colors"
              >
                <option value="auto">Auto (recommended) — template for first contact, free text after</option>
                <option value="custom">Custom message (approved Meta template for everyone)</option>
                <option value="text">Free text (user replied in last 24h only)</option>
                <option value="template">Fixed Meta template + variables</option>
              </select>
            </div>
            {sendMode === 'auto' ? (
              <div className="space-y-3">
                <p className="text-[10px] text-ink-faint leading-relaxed">
                  <strong>First-time recipients</strong> get your message via an approved Meta template (
                  <code className="font-mono">{'{{1}}'}</code> = your text above).
                  <strong> Users who messaged you in the last 24h</strong> get free text (or image + caption).
                  Enable <strong>auto-reply</strong> above so new contacts get your draft when they message you first.
                </p>
                <div>
                  <label className="font-mono text-[10px] text-ink-faint uppercase tracking-wide">
                    First-contact template name
                  </label>
                  <input
                    value={customTemplateName}
                    onChange={(e) => setCustomTemplateName(e.target.value)}
                    placeholder="From WHATSAPP_CUSTOM_MESSAGE_TEMPLATE or Meta"
                    className="mt-1 w-full bg-chalk-warm border border-border-soft rounded-sm py-2 px-3 text-sm focus:outline-none focus:border-mint transition-colors"
                  />
                </div>
                <div>
                  <label className="font-mono text-[10px] text-ink-faint uppercase tracking-wide">Language code</label>
                  <input
                    value={templateLanguage}
                    onChange={(e) => setTemplateLanguage(e.target.value)}
                    placeholder="en or en_US"
                    className="mt-1 w-full bg-chalk-warm border border-border-soft rounded-sm py-2 px-3 text-sm focus:outline-none focus:border-mint transition-colors"
                  />
                </div>
              </div>
            ) : sendMode === 'custom' ? (
              <div className="space-y-3">
                <p className="text-[10px] text-ink-faint leading-relaxed">
                  Your text above is sent as template variable <code className="font-mono">{'{{1}}'}</code>.
                  Create an approved template in Meta with a body like &quot;{'{{1}}'}&quot; or
                  &quot;Message: {'{{1}}'}&quot;, then set its name below or in backend{' '}
                  <code className="font-mono">WHATSAPP_CUSTOM_MESSAGE_TEMPLATE</code>.
                </p>
                <div>
                  <label className="font-mono text-[10px] text-ink-faint uppercase tracking-wide">
                    Custom template name
                  </label>
                  <input
                    value={customTemplateName}
                    onChange={(e) => setCustomTemplateName(e.target.value)}
                    placeholder="e.g. user_notification"
                    className="mt-1 w-full bg-chalk-warm border border-border-soft rounded-sm py-2 px-3 text-sm focus:outline-none focus:border-mint transition-colors"
                  />
                </div>
                <div>
                  <label className="font-mono text-[10px] text-ink-faint uppercase tracking-wide">Language code</label>
                  <input
                    value={templateLanguage}
                    onChange={(e) => setTemplateLanguage(e.target.value)}
                    placeholder="en or en_US"
                    className="mt-1 w-full bg-chalk-warm border border-border-soft rounded-sm py-2 px-3 text-sm focus:outline-none focus:border-mint transition-colors"
                  />
                </div>
              </div>
            ) : sendMode === 'template' ? (
              <div className="space-y-3">
                <div>
                  <label className="font-mono text-[10px] text-ink-faint uppercase tracking-wide">Template name</label>
                  <input
                    value={templateName}
                    onChange={(e) => setTemplateName(e.target.value)}
                    placeholder="e.g. hello_world"
                    className="mt-1 w-full bg-chalk-warm border border-border-soft rounded-sm py-2 px-3 text-sm focus:outline-none focus:border-mint transition-colors"
                  />
                </div>
                <div>
                  <label className="font-mono text-[10px] text-ink-faint uppercase tracking-wide">Language code</label>
                  <input
                    value={templateLanguage}
                    onChange={(e) => setTemplateLanguage(e.target.value)}
                    placeholder="en or en_US"
                    className="mt-1 w-full bg-chalk-warm border border-border-soft rounded-sm py-2 px-3 text-sm focus:outline-none focus:border-mint transition-colors"
                  />
                </div>
                <div>
                  <label className="font-mono text-[10px] text-ink-faint uppercase tracking-wide">Body variables (optional)</label>
                  <textarea
                    value={templateBodyParams}
                    onChange={(e) => setTemplateBodyParams(e.target.value)}
                    placeholder="One per line or comma-separated for {{1}}, {{2}}, ..."
                    rows={3}
                    className="mt-1 w-full bg-chalk-warm border border-border-soft rounded-sm py-2 px-3 text-sm focus:outline-none focus:border-mint transition-colors"
                  />
                </div>
              </div>
            ) : (
              <p className="text-[10px] text-ink-faint">
                Free text only works if the recipient messaged your business WhatsApp number within the last 24 hours.
              </p>
            )}
              </>
            )}
            <button
              disabled={
                bulkSendMutation.isPending ||
                allRecipients.length === 0 ||
                (apiProvider === 'wapblaster'
                  ? !wapblasterTemplate.trim()
                  : sendMode === 'text'
                    ? !message.trim() && !uploadedImage
                    : sendMode === 'custom' || sendMode === 'auto'
                      ? !message.trim() && !uploadedImage
                      : !templateName.trim())
              }
              onClick={() => bulkSendMutation.mutate()}
              className="w-full bg-slate text-chalk rounded-sm px-4 py-2 font-sans text-[11px] font-bold hover:bg-slate-light transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {bulkSendMutation.isPending
                ? 'Sending...'
                : apiProvider === 'wapblaster'
                  ? `Send template (${allRecipients.length})`
                  : sendMode === 'auto'
                    ? `Send auto (${allRecipients.length})`
                    : sendMode === 'custom'
                      ? `Send custom message (${allRecipients.length})`
                      : `Send via API (${allRecipients.length})`}
            </button>
            {apiResult && (
              <div className="rounded-sm border border-border-soft bg-chalk-warm p-3 space-y-1">
                <p className="font-mono text-[10px] text-slate uppercase tracking-wide">
                  Result: {apiResult.sent}/{apiResult.total} sent, {apiResult.failed} failed
                  {apiResult.cold_recipients != null && apiResult.warm_recipients != null
                    ? ` · ${apiResult.cold_recipients} template, ${apiResult.warm_recipients} free text`
                    : ''}
                </p>
                {(apiResult.successes?.length ?? 0) > 0 && (
                  <div className="max-h-28 overflow-y-auto space-y-1">
                    {apiResult.successes!.slice(0, 5).map((s, idx) => (
                      <p key={`${s.phone}-ok-${idx}`} className="text-[10px] text-ink-faint break-all">
                        {s.phone}: accepted
                        {s.provider_status ? ` (${s.provider_status})` : ''}
                        {s.provider_message_id ? ` · id ${String(s.provider_message_id).slice(0, 24)}…` : ''}
                        {!s.provider_message_id && (
                          <span className="text-blush"> · no wamid — check WapBlaster logs</span>
                        )}
                      </p>
                    ))}
                    <p className="text-[10px] text-ink-muted pt-1">
                      “Sent” means WapBlaster/Meta accepted the request. Delivery can lag; ask the user to check
                      spam/requests and the correct WhatsApp number (+91…).
                    </p>
                  </div>
                )}
                {apiResult.failures.length > 0 && (
                  <div className="max-h-24 overflow-y-auto space-y-1">
                    {apiResult.failures.slice(0, 5).map((f, idx) => (
                      <p key={`${f.phone}-${idx}`} className="text-[10px] text-ink-faint break-all">
                        {f.phone}: {f.error || `HTTP ${f.status_code || 'error'}`}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )}
            <p className="text-[10px] text-ink-faint">
              Tech admin only. For instant custom text without Meta setup, use the green WhatsApp icon (opens WhatsApp Web).
            </p>
          </div>
        </div>

        <div className="lg:col-span-2 space-y-6">
          <div className="flex flex-wrap gap-2">
            {(['batches', 'students', 'uploads', 'wapblaster', 'inbound', 'manual'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setContactTab(tab)}
                className={`px-3 py-1.5 rounded-sm font-sans text-[11px] font-semibold border transition-colors ${
                  contactTab === tab
                    ? 'bg-mint text-slate border-mint'
                    : 'bg-chalk-warm text-slate border-border-soft hover:border-mint'
                }`}
              >
                {tab === 'batches'
                  ? 'Contacts by batch'
                  : tab === 'students'
                  ? 'Students'
                  : tab === 'uploads'
                    ? 'Uploaded lists'
                    : tab === 'wapblaster'
                      ? 'WapBlaster contacts'
                      : tab === 'inbound'
                        ? 'Inbound'
                        : 'Manual paste'}
              </button>
            ))}
          </div>

          <div className="bg-chalk border border-border-soft rounded-sm p-6 shadow-sm">
            <div
              className={`grid grid-cols-1 gap-4 ${
                contactTab === 'students'
                  ? 'sm:grid-cols-3'
                  : contactTab === 'batches'
                    ? 'sm:grid-cols-2'
                    : 'sm:grid-cols-1'
              }`}
            >
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" size={14} />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search name/email/phone..."
                  className="w-full bg-chalk-warm border border-border-soft rounded-sm py-2 pl-9 pr-3 text-sm focus:outline-none focus:border-mint transition-colors"
                />
              </div>
              
              {(contactTab === 'students' || contactTab === 'batches') && contactTab === 'students' && (
              <div className="relative">
                <button
                  onClick={() => setIsBatchDropdownOpen(!isBatchDropdownOpen)}
                  className="w-full bg-chalk-warm border border-border-soft rounded-sm py-2 px-3 text-sm text-left flex items-center justify-between hover:border-mint transition-colors"
                >
                  <span className="truncate">
                    {subscriptions.length === 0 ? 'All Batches' : `${subscriptions.length} Batches Selected`}
                  </span>
                  <Users size={14} className="text-ink-faint" />
                </button>
                {isBatchDropdownOpen && (
                  <>
                    <div className="fixed inset-0 z-10" onClick={() => setIsBatchDropdownOpen(false)} />
                    <div className="absolute top-full left-0 right-0 mt-1 bg-chalk border border-border-soft rounded-sm shadow-xl z-20 max-h-60 overflow-y-auto p-2 space-y-1">
                      {activeBatches.map((b) => (
                        <label key={b.id} className="flex items-center gap-2 px-2 py-1.5 hover:bg-chalk-warm rounded-sm cursor-pointer transition-colors">
                          <input
                            type="checkbox"
                            checked={subscriptions.includes(b.name)}
                            onChange={() => toggleSubscription(b.name)}
                            className="rounded-sm border-border-soft text-mint focus:ring-mint"
                          />
                          <span className="text-xs text-slate font-medium">{b.name}</span>
                        </label>
                      ))}
                      {activeBatches.length === 0 && (
                        <div className="p-2 text-center text-ink-faint text-[10px]">No active batches</div>
                      )}
                    </div>
                  </>
                )}
              </div>
              )}

              {(contactTab === 'students' || contactTab === 'batches') && (
              <select
                value={approve}
                onChange={(e) => setApprove(e.target.value)}
                className="w-full bg-chalk-warm border border-border-soft rounded-sm py-2 px-3 text-sm focus:outline-none focus:border-mint transition-colors"
              >
                <option value="">Approval Status</option>
                <option value="1">Approved</option>
                <option value="0">Pending</option>
              </select>
              )}
            </div>
          </div>

          {contactTab === 'uploads' && (
            <div className="bg-chalk border border-border-soft rounded-sm p-4 shadow-sm space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="font-sans text-sm font-semibold text-slate flex items-center gap-2">
                    <Upload size={16} className="text-mint" />
                    New upload
                  </h3>
                  <p className="text-[10px] text-ink-faint mt-1 leading-relaxed">
                    Each file creates a <strong>separate section</strong> (<strong>Upload 1</strong>,{' '}
                    <strong>Upload 2</strong>, …) with only the contacts from that file.
                  </p>
                  <a
                    href="/whatsapp-contact-upload-template.csv"
                    download="whatsapp-contact-upload-template.csv"
                    className="inline-flex items-center gap-1.5 mt-2 font-sans text-[11px] font-semibold text-mint hover:underline"
                  >
                    <FileDown size={14} />
                    Download CSV template
                  </a>
                </div>
                <label className="inline-flex items-center justify-center gap-2 bg-slate text-chalk rounded-sm px-4 py-2 font-sans text-[11px] font-semibold cursor-pointer hover:bg-slate-light shrink-0">
                  <Upload size={14} />
                  {contactFileUploading ? 'Uploading…' : 'Choose CSV/XLSX'}
                  <input
                    type="file"
                    accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    className="sr-only"
                    disabled={contactFileUploading}
                    onChange={(ev) => void handleContactListUpload(ev)}
                  />
                </label>
              </div>
            </div>
          )}

          {contactTab === 'manual' ? (
            <div className="bg-chalk border border-border-soft rounded-sm p-6 shadow-sm text-sm text-ink-faint">
              Use the <strong>External Numbers</strong> panel on the left to paste phone numbers. They are included in the
              recipient count when you send.
            </div>
          ) : contactTab === 'batches' ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-4 bg-chalk border border-border-soft rounded-sm shadow-sm overflow-hidden flex flex-col max-h-[640px]">
                <div className="px-4 py-3 border-b border-border-soft bg-chalk-cool">
                  <h3 className="font-sans text-sm font-semibold text-slate">Batches</h3>
                  <p className="text-[10px] text-ink-faint mt-0.5">Students with a phone number on file</p>
                </div>
                <div className="overflow-y-auto flex-1 p-2 space-y-1">
                  {batchSummaryLoading ? (
                    <p className="text-[11px] text-ink-faint p-2 animate-pulse">Loading batches…</p>
                  ) : batchSummaries.length === 0 ? (
                    <p className="text-[11px] text-ink-faint p-2">No active batches.</p>
                  ) : (
                    batchSummaries.map((b) => (
                      <button
                        key={b.batch_id}
                        type="button"
                        onClick={() => setSelectedBatchName(b.batch_name)}
                        className={`w-full text-left rounded-sm border px-3 py-2 transition-colors ${
                          selectedBatchName === b.batch_name
                            ? 'border-mint bg-mint/10'
                            : 'border-border-soft bg-chalk-warm hover:border-mint'
                        }`}
                      >
                        <div className="font-sans text-sm font-semibold text-slate leading-snug">{b.batch_name}</div>
                        <div className="font-mono text-[10px] text-ink-faint mt-0.5">
                          {b.contact_count} contact{b.contact_count === 1 ? '' : 's'}
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </div>
              <div className="lg:col-span-8 bg-chalk border border-border-soft rounded-sm overflow-hidden shadow-sm flex flex-col">
                <div className="px-4 py-3 border-b border-border-soft bg-chalk-warm flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-sans text-sm font-semibold text-slate">
                    {selectedBatchName ? selectedBatchName : 'Select a batch'}
                  </h3>
                  {selectedBatchName && (
                    <span className="font-mono text-[10px] text-ink-faint">
                      {batchContacts.length} shown · {batchContactData?.total ?? 0} total
                    </span>
                  )}
                </div>
                <div className="overflow-x-auto overflow-y-auto max-h-[540px]">
                  <table className="w-full text-left border-collapse">
                    <thead className="sticky top-0 z-10">
                      <tr className="bg-chalk-cool border-b border-border-soft">
                        <th className="px-4 py-3 w-10 bg-chalk-cool">
                          <input
                            type="checkbox"
                            checked={
                              batchContacts.length > 0 &&
                              batchContacts
                                .filter((r) => r.user_id != null)
                                .every((r) => selectedUserIds.has(r.user_id!))
                            }
                            onChange={toggleAllBatchContacts}
                            disabled={batchContacts.length === 0}
                            className="rounded-sm border-border-soft text-mint focus:ring-mint"
                          />
                        </th>
                        <th className="px-4 py-3 font-mono text-[10px] text-slate-dark uppercase tracking-wider bg-chalk-cool">
                          Contact
                        </th>
                        <th className="px-4 py-3 font-mono text-[10px] text-slate-dark uppercase tracking-wider bg-chalk-cool">
                          Phone
                        </th>
                        <th className="px-4 py-3 font-mono text-[10px] text-slate-dark uppercase tracking-wider text-center bg-chalk-cool">
                          WhatsApp
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-soft">
                      {!selectedBatchName ? (
                        <tr>
                          <td colSpan={4} className="px-4 py-12 text-center text-ink-muted text-sm">
                            Choose a batch on the left.
                          </td>
                        </tr>
                      ) : batchContactsLoading ? (
                        <tr>
                          <td colSpan={4} className="px-4 py-12 text-center text-ink-faint animate-pulse font-mono text-xs">
                            Loading contacts…
                          </td>
                        </tr>
                      ) : batchContacts.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="px-4 py-12 text-center text-ink-muted text-sm">
                            No contacts with phone numbers in this batch.
                          </td>
                        </tr>
                      ) : (
                        batchContacts.map((row) => {
                          const selected =
                            row.user_id != null ? selectedUserIds.has(row.user_id) : extraRecipientKeys.has(phoneKey(row.phone));
                          return (
                            <tr
                              key={row.id}
                              className={`hover:bg-chalk-warm transition-colors ${selected ? 'bg-mint/5' : ''}`}
                              onClick={() => toggleBatchContactRow(row)}
                            >
                              <td className="px-4 py-4">
                                <input
                                  type="checkbox"
                                  checked={selected}
                                  onChange={() => toggleBatchContactRow(row)}
                                  onClick={(e) => e.stopPropagation()}
                                  className="rounded-sm border-border-soft text-mint focus:ring-mint"
                                />
                              </td>
                              <td className="px-4 py-4">
                                <div className="font-sans text-sm font-semibold text-slate">{row.name}</div>
                                {row.email && (
                                  <div className="font-mono text-[10px] text-ink-faint truncate">{row.email}</div>
                                )}
                              </td>
                              <td className="px-4 py-4 font-mono text-[10px] text-ink-faint">
                                {row.phone_display || row.phone}
                              </td>
                              <td className="px-4 py-4 text-center">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openWhatsApp(row.phone_display || row.phone, row.user_id ?? undefined);
                                  }}
                                  className="p-2 rounded-sm text-mint border border-mint/20 hover:bg-mint/10 transition-colors"
                                  title="Message on WhatsApp"
                                >
                                  <MessageCircle size={18} />
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
                {selectedBatchName && !batchContactsLoading && batchContacts.length > 0 && (
                  <div className="bg-chalk-cool p-3 flex items-center justify-between border-t border-border-soft">
                    <span className="font-mono text-[10px] text-ink-faint uppercase">
                      Batch: {selectedBatchName}
                    </span>
                    <div className="flex items-center gap-4">
                      <span className="font-sans text-xs font-semibold text-mint">
                        {allRecipients.length > 0 ? `${allRecipients.length} recipients selected` : 'No recipients selected'}
                      </span>
                      <button
                        type="button"
                        onClick={startBulkSend}
                        disabled={allRecipients.length === 0}
                        className="bg-mint text-slate px-4 py-1.5 rounded-sm font-sans text-[11px] font-bold hover:bg-mint-light transition-all shadow-sm disabled:opacity-50"
                      >
                        Send Bulk WhatsApp
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : contactTab === 'students' ? (
          <div className="bg-chalk border border-border-soft rounded-sm overflow-hidden shadow-sm flex flex-col">
            <div className="overflow-x-auto overflow-y-auto max-h-[600px]">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-10">
                  <tr className="bg-chalk-cool border-b border-border-soft">
                    <th className="px-4 py-3 w-10 bg-chalk-cool">
                      <input
                        type="checkbox"
                        checked={users.length > 0 && selectedUserIds.size === users.length}
                        onChange={toggleAllUsers}
                        className="rounded-sm border-border-soft text-mint focus:ring-mint"
                      />
                    </th>
                    <th className="px-4 py-3 font-mono text-[10px] text-slate-dark uppercase tracking-wider bg-chalk-cool">User</th>
                    <th className="px-4 py-3 font-mono text-[10px] text-slate-dark uppercase tracking-wider bg-chalk-cool">Batch</th>
                    <th className="px-4 py-3 font-mono text-[10px] text-slate-dark uppercase tracking-wider text-center bg-chalk-cool">WhatsApp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-soft">
                  {isLoading ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-12 text-center text-ink-faint animate-pulse font-mono text-xs">
                        Fetching users...
                      </td>
                    </tr>
                  ) : users.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-12 text-center text-ink-muted font-sans text-sm">
                        No users found matching your criteria.
                      </td>
                    </tr>
                  ) : (
                    users.map((u) => (
                      <tr key={u.id} className={`hover:bg-chalk-warm transition-colors ${selectedUserIds.has(u.id) ? 'bg-mint/5' : ''}`}>
                        <td className="px-4 py-4">
                          <input
                            type="checkbox"
                            checked={selectedUserIds.has(u.id)}
                            onChange={() => toggleUserSelection(u.id)}
                            className="rounded-sm border-border-soft text-mint focus:ring-mint"
                          />
                        </td>
                        <td className="px-4 py-4" onClick={() => toggleUserSelection(u.id)}>
                          <div className="flex items-center gap-3 cursor-pointer">
                            <div className="w-8 h-8 rounded-full bg-slate/5 border border-border-soft flex items-center justify-center text-slate font-display font-bold text-xs shrink-0">
                              {u.name?.charAt(0) || '?'}
                            </div>
                            <div className="min-w-0">
                              <div className="font-sans text-sm font-semibold text-slate truncate">
                                {u.name || 'Unknown'}
                                {u.approve === '1' ? (
                                  <CheckCircle2 size={12} className="inline ml-1.5 text-mint" />
                                ) : u.approve === '0' ? (
                                  <Clock size={12} className="inline ml-1.5 text-amber" />
                                ) : (
                                  <XCircle size={12} className="inline ml-1.5 text-blush" />
                                )}
                              </div>
                              <div className="font-mono text-[10px] text-ink-faint truncate">{u.contact_number || 'No phone'}</div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-4 font-mono text-[10px] text-slate-light">
                          <span className="bg-sky-50 border border-sky-100 rounded-sm px-2 py-0.5 whitespace-nowrap">
                            {u.subscription || 'N/A'}
                          </span>
                        </td>
                        <td className="px-4 py-4 text-center">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              openWhatsApp(u.contact_number || '', u.id);
                            }}
                            disabled={!u.contact_number}
                            className="p-2 rounded-sm text-mint border border-mint/20 hover:bg-mint/10 transition-colors disabled:opacity-30 disabled:hover:bg-transparent"
                            title="Message on WhatsApp"
                          >
                            <MessageCircle size={18} />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            {!isLoading && users.length > 0 && (
              <div className="bg-chalk-cool p-3 flex items-center justify-between border-t border-border-soft sticky bottom-0 z-10 shadow-[0_-2px_10px_rgba(0,0,0,0.05)]">
                <span className="font-mono text-[10px] text-ink-faint uppercase">
                  Showing {users.length} matching users
                </span>
                <div className="flex items-center gap-4">
                  <span className="font-sans text-xs font-semibold text-mint">
                    {allRecipients.length > 0 ? `${allRecipients.length} recipients selected` : 'No recipients selected'}
                  </span>
                  <button
                    onClick={startBulkSend}
                    disabled={allRecipients.length === 0}
                    className="bg-mint text-slate px-4 py-1.5 rounded-sm font-sans text-[11px] font-bold hover:bg-mint-light transition-all shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Send Bulk WhatsApp
                  </button>
                </div>
              </div>
            )}
          </div>
          ) : contactTab === 'uploads' ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-4 bg-chalk border border-border-soft rounded-sm shadow-sm overflow-hidden flex flex-col max-h-[640px]">
                <div className="px-4 py-3 border-b border-border-soft bg-chalk-cool">
                  <h3 className="font-sans text-sm font-semibold text-slate">Uploaded sections</h3>
                  <p className="text-[10px] text-ink-faint mt-0.5">One section per file upload</p>
                </div>
                <div className="overflow-y-auto flex-1 p-2 space-y-1">
                  {uploadLists.length === 0 ? (
                    <p className="text-[11px] text-ink-faint p-2">No uploads yet — choose a file above.</p>
                  ) : (
                    uploadLists.map((list) => (
                      <button
                        key={list.id}
                        type="button"
                        onClick={() => setSelectedUploadListId(list.id)}
                        className={`w-full text-left rounded-sm border px-3 py-2 transition-colors ${
                          selectedUploadListId === list.id
                            ? 'border-mint bg-mint/10'
                            : 'border-border-soft bg-chalk-warm hover:border-mint'
                        }`}
                      >
                        <div className="font-sans text-sm font-semibold text-slate">
                          {uploadListSectionLabel(list)}
                        </div>
                        <div className="font-mono text-[10px] text-ink-faint mt-0.5">
                          {list.contact_count} contacts
                          {list.original_filename ? ` · ${list.original_filename}` : ''}
                        </div>
                        {list.created_at && (
                          <div className="font-mono text-[9px] text-ink-faint mt-0.5">
                            {new Date(list.created_at).toLocaleString()}
                          </div>
                        )}
                      </button>
                    ))
                  )}
                </div>
              </div>
              <div className="lg:col-span-8 bg-chalk border border-border-soft rounded-sm overflow-hidden shadow-sm flex flex-col">
                <div className="px-4 py-3 border-b border-border-soft bg-chalk-warm flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-sans text-sm font-semibold text-slate">
                    {selectedUploadList
                      ? uploadListSectionLabel(selectedUploadList)
                      : 'Select an upload section'}
                  </h3>
                  {selectedUploadList && (
                    <span className="font-mono text-[10px] text-ink-faint">
                      {altContacts.length} shown · {altContactData?.total ?? selectedUploadList.contact_count} in this
                      section only
                    </span>
                  )}
                </div>
                <div className="overflow-x-auto overflow-y-auto max-h-[540px]">
                  <table className="w-full text-left border-collapse">
                    <thead className="sticky top-0 z-10">
                      <tr className="bg-chalk-cool border-b border-border-soft">
                        <th className="px-4 py-3 w-10 bg-chalk-cool" />
                        <th className="px-4 py-3 font-mono text-[10px] text-slate-dark uppercase tracking-wider bg-chalk-cool">
                          Contact
                        </th>
                        <th className="px-4 py-3 font-mono text-[10px] text-slate-dark uppercase tracking-wider bg-chalk-cool">
                          Phone
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-soft">
                      {selectedUploadListId == null ? (
                        <tr>
                          <td colSpan={3} className="px-4 py-12 text-center text-ink-muted text-sm">
                            Choose Upload 1, Upload 2, … on the left.
                          </td>
                        </tr>
                      ) : altContactsLoading ? (
                        <tr>
                          <td colSpan={3} className="px-4 py-12 text-center text-ink-faint animate-pulse font-mono text-xs">
                            Loading contacts…
                          </td>
                        </tr>
                      ) : altContacts.length === 0 ? (
                        <tr>
                          <td colSpan={3} className="px-4 py-12 text-center text-ink-muted text-sm">
                            No contacts in this section.
                          </td>
                        </tr>
                      ) : (
                        altContacts.map((row) => {
                          const key = phoneKey(row.phone);
                          const checked = extraRecipientKeys.has(key);
                          return (
                            <tr
                              key={row.id}
                              className={`hover:bg-chalk-warm transition-colors ${checked ? 'bg-mint/5' : ''}`}
                              onClick={() => toggleExtraContact(row)}
                            >
                              <td className="px-4 py-4">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleExtraContact(row)}
                                  onClick={(e) => e.stopPropagation()}
                                  className="rounded-sm border-border-soft text-mint focus:ring-mint"
                                />
                              </td>
                              <td className="px-4 py-4 font-sans text-sm font-semibold text-slate">{row.name}</td>
                              <td className="px-4 py-4 font-mono text-[10px] text-ink-faint">
                                {row.phone_display || row.phone}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
                {selectedUploadListId != null && !altContactsLoading && altContacts.length > 0 && (
                  <div className="bg-chalk-cool p-3 flex items-center justify-between border-t border-border-soft">
                    <span className="font-mono text-[10px] text-ink-faint uppercase">
                      {selectedUploadList ? uploadListSectionLabel(selectedUploadList) : 'Upload'}
                    </span>
                    <div className="flex items-center gap-4">
                      <span className="font-sans text-xs font-semibold text-mint">
                        {allRecipients.length > 0 ? `${allRecipients.length} recipients selected` : 'No recipients selected'}
                      </span>
                      <button
                        type="button"
                        onClick={startBulkSend}
                        disabled={allRecipients.length === 0}
                        className="bg-mint text-slate px-4 py-1.5 rounded-sm font-sans text-[11px] font-bold hover:bg-mint-light transition-all shadow-sm disabled:opacity-50"
                      >
                        Send Bulk WhatsApp
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
          <div className="bg-chalk border border-border-soft rounded-sm overflow-hidden shadow-sm flex flex-col">
            {contactTab === 'wapblaster' && (
              <div className="px-4 py-3 border-b border-border-soft bg-chalk-warm text-[11px] text-ink-faint space-y-2">
                <p>
                  Syncing templates in WapBlaster does not push contacts here. This list is filled when you{' '}
                  <strong>send messages</strong>, use the <strong>webhook</strong>, or import below. WapBlaster does not
                  expose a bulk &quot;download all contacts&quot; API.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={importingStudentsCache}
                    onClick={() => void importStudentsToWapCache()}
                    className="bg-mint text-slate px-3 py-1.5 rounded-sm font-sans text-[11px] font-semibold hover:bg-mint-light disabled:opacity-50"
                  >
                    {importingStudentsCache ? 'Importing…' : 'Load all students with phone'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setContactTab('uploads')}
                    className="bg-chalk-cool text-slate border border-border-soft px-3 py-1.5 rounded-sm font-sans text-[11px] font-semibold"
                  >
                    Upload CSV from WapBlaster export
                  </button>
                </div>
              </div>
            )}
            <div className="overflow-x-auto overflow-y-auto max-h-[600px]">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-10">
                  <tr className="bg-chalk-cool border-b border-border-soft">
                    <th className="px-4 py-3 w-10 bg-chalk-cool" />
                    <th className="px-4 py-3 font-mono text-[10px] text-slate-dark uppercase tracking-wider bg-chalk-cool">Contact</th>
                    <th className="px-4 py-3 font-mono text-[10px] text-slate-dark uppercase tracking-wider bg-chalk-cool">Phone</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-soft">
                  {altContactsLoading ? (
                    <tr>
                      <td colSpan={3} className="px-4 py-12 text-center text-ink-faint animate-pulse font-mono text-xs">
                        Loading contacts...
                      </td>
                    </tr>
                  ) : altContacts.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="px-4 py-12 text-center text-ink-muted font-sans text-sm space-y-2">
                        <p>No contacts in this list yet.</p>
                        {contactTab === 'wapblaster' && (
                          <p className="text-[11px] text-ink-faint">
                            Click <strong>Load all students with phone</strong> above, or use{' '}
                            <strong>Uploaded lists</strong> / <strong>Students</strong> tabs.
                          </p>
                        )}
                      </td>
                    </tr>
                  ) : (
                    altContacts.map((row) => {
                      const key = phoneKey(row.phone);
                      const checked = extraRecipientKeys.has(key);
                      return (
                        <tr
                          key={row.id}
                          className={`hover:bg-chalk-warm transition-colors ${checked ? 'bg-mint/5' : ''}`}
                          onClick={() => toggleExtraContact(row)}
                        >
                          <td className="px-4 py-4">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleExtraContact(row)}
                              onClick={(e) => e.stopPropagation()}
                              className="rounded-sm border-border-soft text-mint focus:ring-mint"
                            />
                          </td>
                          <td className="px-4 py-4 font-sans text-sm font-semibold text-slate">{row.name}</td>
                          <td className="px-4 py-4 font-mono text-[10px] text-ink-faint">
                            {row.phone_display || row.phone}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
          )}
        </div>
      </div>

      {/* Bulk Send Sequence Modal */}
      {bulkStep !== null && allRecipients[bulkStep] && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate/60 backdrop-blur-sm">
          <div className="w-full max-w-md bg-chalk rounded-sm shadow-2xl border border-border-soft p-8 space-y-6 animate-in fade-in zoom-in duration-200">
            <div className="text-center space-y-2">
              <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-mint/10 text-mint mb-2">
                <MessageCircle size={32} />
              </div>
              <h2 className="font-display font-bold text-2xl text-slate">Bulk Sending</h2>
              <p className="font-mono text-[10px] text-ink-faint uppercase tracking-widest">
                Message {bulkStep + 1} of {allRecipients.length}
              </p>
            </div>

            <div className="bg-chalk-warm rounded-sm p-4 border border-border-soft">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-full bg-slate text-chalk flex items-center justify-center font-display font-bold text-lg">
                  {allRecipients[bulkStep].name?.charAt(0) || '?'}
                </div>
                <div className="min-w-0">
                  <div className="font-sans text-sm font-bold text-slate truncate">{allRecipients[bulkStep].name}</div>
                  <div className="font-mono text-[11px] text-ink-faint">{allRecipients[bulkStep].phone}</div>
                </div>
                {allRecipients[bulkStep].isExternal && (
                  <span className="ml-auto text-[8px] bg-slate/10 text-slate px-1.5 py-0.5 rounded-full font-mono uppercase font-bold">External</span>
                )}
              </div>
            </div>

            <div className="space-y-3 pt-2">
              <button
                onClick={() => {
                  openWhatsApp(allRecipients[bulkStep].phone || '', !allRecipients[bulkStep].isExternal ? allRecipients[bulkStep].id : undefined);
                  nextBulkStep();
                }}
                className="w-full bg-mint text-slate py-3 rounded-sm font-sans font-bold hover:bg-mint-light transition-all flex items-center justify-center gap-2 shadow-sm"
              >
                Send Message & Next
                <CheckCircle2 size={16} />
              </button>
              <div className="flex gap-3">
                <button
                  onClick={nextBulkStep}
                  className="flex-1 bg-chalk-cool text-slate py-2 rounded-sm font-sans text-xs font-semibold hover:bg-chalk-warm transition-all border border-border-soft"
                >
                  Skip This User
                </button>
                <button
                  onClick={() => setBulkStep(null)}
                  className="flex-1 bg-chalk-cool text-slate py-2 rounded-sm font-sans text-xs font-semibold hover:bg-chalk-warm transition-all border border-border-soft"
                >
                  Cancel Sequence
                </button>
              </div>
            </div>

            <div className="w-full bg-chalk-warm rounded-full h-1.5 overflow-hidden">
              <div 
                className="bg-mint h-full transition-all duration-300" 
                style={{ width: `${((bulkStep + 1) / allRecipients.length) * 100}%` }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
