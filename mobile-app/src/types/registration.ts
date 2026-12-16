export type Country = {
  id: number;
  name: string;
  currency_name?: string;
};

export type BatchDefinition = {
  slug: string;
  title: string;
  registration_type: string;
  requires_document: boolean;
  coupon_enabled?: boolean;
  package_subscription?: string | null;
};

export type RegPackage = {
  id: number;
  name: string;
  plan_type?: string;
  duration_months?: number | null;
  total_amount: number;
  currency_name?: string;
  pricing_window_label?: string;
};

export type RegistrationFormState = {
  batch_slug: string;
  package_id: string;
  country_id: string;
  registration_type: 'Indian Delegates' | 'Foreign Delegates';
  title: string;
  name: string;
  email: string;
  password: string;
  retype_password: string;
  phone: string;
  state: string;
  city: string;
  pin_code: string;
  hospital: string;
  qualification: string;
  speciality: string;
  coupon_code: string;
  document_file: string;
};

export const emptyRegistrationForm = (): RegistrationFormState => ({
  batch_slug: '',
  package_id: '',
  country_id: '',
  registration_type: 'Indian Delegates',
  title: '',
  name: '',
  email: '',
  password: '',
  retype_password: '',
  phone: '',
  state: '',
  city: '',
  pin_code: '',
  hospital: '',
  qualification: '',
  speciality: '',
  coupon_code: '',
  document_file: '',
});

export type RegistrationInitBody = {
  batch_slug: string;
  registration_type: string;
  subscription: string;
  title: string;
  name: string;
  email: string;
  password: string;
  contact_number: string;
  country_id: number;
  package_id: number;
  hospital?: string;
  qualification?: string;
  speciality?: string;
  state?: string;
  city?: string;
  pin_code?: string;
  coupon_code?: string;
  document_file?: string;
};