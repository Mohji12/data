import { create } from 'zustand';
import { emptyRegistrationForm, type RegistrationFormState } from '@/src/types/registration';

type RegisterStore = {
  form: RegistrationFormState;
  registrationId: number | null;
  setField: <K extends keyof RegistrationFormState>(key: K, value: RegistrationFormState[K]) => void;
  patch: (partial: Partial<RegistrationFormState>) => void;
  reset: () => void;
  setRegistrationId: (id: number) => void;
};

export const useRegisterFormStore = create<RegisterStore>((set) => ({
  form: emptyRegistrationForm(),
  registrationId: null,
  setField: (key, value) => set((s) => ({ form: { ...s.form, [key]: value } })),
  patch: (partial) => set((s) => ({ form: { ...s.form, ...partial } })),
  reset: () => set({ form: emptyRegistrationForm(), registrationId: null }),
  setRegistrationId: (id) => set({ registrationId: id }),
}));