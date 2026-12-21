export interface User {
  _id?: string;
  id?: string;
  username?: string;
  role: 'admin' | 'participant';
}

export interface ParticipantUser {
  _id?: string;
  id?: string;
  fullName: string;
  phoneNumber: string;
  nationalCode: string;
  role?: 'admin' | 'participant';
}

export interface LoginResponse {
  success: boolean;
  token?: string;
  user?: User | ParticipantUser;
  participant?: ParticipantUser;
  message?: string;
}

export interface AuthUser {
  _id?: string;
  id?: string;
  username?: string;
  fullName?: string;
  phoneNumber?: string;
  nationalCode?: string;
  role: 'admin' | 'participant';
}

export interface AuthState {
  isAuthenticated: boolean;
  user: AuthUser | null;
  token: string | null;
  role: 'admin' | 'participant' | null;
}
