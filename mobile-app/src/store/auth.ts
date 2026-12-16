import { create } from 'zustand';
import { fetchAdminMe, loginAdmin, logoutAdmin } from '@/src/api/adminAuth';
import {
  fetchDashboardSummary,
  loginStudent,
  logoutStudent,
  type DashboardSummary,
} from '@/src/api/auth';
import {
  getAdminToken,
  getAuthRole,
  getStudentToken,
  studentTokenLooksValid,
} from '@/src/storage/token';

export type AppUser = {
  id: string;
  name: string;
  email: string;
  role: 'student' | 'admin';
  userType?: string | null;
  course?: string | null;
};

type AuthState = {
  user: AppUser | null;
  summary: DashboardSummary | null;
  initialized: boolean;
  isAuthenticated: boolean;
  initialize: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  loginAsAdmin: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshSummary: () => Promise<void>;
};

function mapAdminUser(res: {
  admin_id: number;
  name?: string | null;
  username: string;
  user_type?: string | null;
}): AppUser {
  return {
    id: String(res.admin_id),
    name: res.name || 'Admin',
    email: res.username,
    role: 'admin',
    userType: res.user_type ?? null,
  };
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  summary: null,
  initialized: false,
  isAuthenticated: false,

  initialize: async () => {
    const role = await getAuthRole();
    if (role === 'admin') {
      const token = await getAdminToken();
      if (!token || !studentTokenLooksValid(token)) {
        await logoutAdmin();
        set({ user: null, summary: null, isAuthenticated: false, initialized: true });
        return;
      }
      try {
        const me = await fetchAdminMe();
        set({
          isAuthenticated: true,
          initialized: true,
          summary: null,
          user: mapAdminUser(me),
        });
      } catch {
        await logoutAdmin();
        set({ user: null, summary: null, isAuthenticated: false, initialized: true });
      }
      return;
    }

    const token = await getStudentToken();
    if (!token || !studentTokenLooksValid(token)) {
      set({ user: null, summary: null, isAuthenticated: false, initialized: true });
      return;
    }
    try {
      const summary = await fetchDashboardSummary();
      set({
        isAuthenticated: true,
        initialized: true,
        summary,
        user: {
          id: String(summary.user_id),
          name: summary.name || 'Student',
          email: summary.email,
          role: 'student',
          course: summary.subscription,
        },
      });
    } catch {
      await logoutStudent();
      set({ user: null, summary: null, isAuthenticated: false, initialized: true });
    }
  },

  login: async (email: string, password: string) => {
    const res = await loginStudent(email, password);
    const summary = await fetchDashboardSummary();
    set({
      isAuthenticated: true,
      initialized: true,
      summary,
      user: {
        id: String(res.id || res.user_id),
        name: res.name || summary.name || 'Student',
        email: res.email,
        role: 'student',
        course: res.subscription || summary.subscription,
      },
    });
  },

  loginAsAdmin: async (username: string, password: string) => {
    const res = await loginAdmin(username, password);
    set({
      isAuthenticated: true,
      initialized: true,
      summary: null,
      user: mapAdminUser(res),
    });
  },

  logout: async () => {
    const user = get().user;
    if (user?.role === 'admin') {
      await logoutAdmin();
    } else {
      await logoutStudent();
    }
    set({ user: null, summary: null, isAuthenticated: false, initialized: true });
  },

  refreshSummary: async () => {
    if (!get().isAuthenticated || get().user?.role !== 'student') return;
    const summary = await fetchDashboardSummary();
    set({ summary });
  },
}));