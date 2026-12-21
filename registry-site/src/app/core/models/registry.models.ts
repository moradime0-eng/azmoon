export interface RegisteredUser {
  _id?: string;
  firstName: string;
  lastName: string;
  fullName?: string;
  phoneNumber: string;
  nationalCode: string;
  role?: string;
}

// ─── Test Group ───────────────────────────────────────────
export interface TestGroup {
  _id: string;
  name: string;
  organization: string;
  description?: string;
  category?: string;
  exclusiveRegistration: boolean;
}

export interface AvailableTest {
  _id: string;
  title: string;
  description: string;
  publicDescription: string | null;
  organization?: string;
  startTime: string;
  actualStartTime?: string;       
  delayMinutes?: number;          
  testDate: string;
  duration: number;
  category: string;
  maxCapacity: number | null;
  currentEnrolled?: number;
  remainingCapacity: number | null;
  registrationStartDate: string | null;
  registrationEndDate: string | null;
  allowSelfRegistration?: boolean;
  isFull: boolean;
  isRegistered: boolean;
  canRegister: boolean;
  examStatus?: 'upcoming' | 'in_progress' | 'finished';
  // NEW: Test Group fields
  testGroupId?: string | null;
  testGroup?: TestGroup | null;
  blockedByGroup?: boolean;
  blockedGroupTestTitle?: string | null;
}

export interface CalendarData {
  [date: string]: CalendarExam[];
}

export interface CalendarExam {
  _id: string;
  title: string;
  publicDescription: string | null;
  startTime: string;
  actualStartTime?: string;       
  delayMinutes?: number;          
  testDate?: string;
  duration: number;
  category: string;
  organization?: string;
  maxCapacity: number | null;
  remainingCapacity: number | null;
  registrationStartDate: string | null;
  registrationEndDate: string | null;
  allowSelfRegistration?: boolean;
  isFull: boolean;
  isRegistered: boolean;
  canRegister?: boolean;
  examStatus?: 'upcoming' | 'in_progress' | 'finished';
  // NEW
  testGroupId?: string | null;
  testGroup?: TestGroup | null;
  blockedByGroup?: boolean;
}

export interface ExamRegistration {
  _id: string;
  registeredAt: string;
  status: string;
  examStatus: 'upcoming' | 'in_progress' | 'finished';
  testGroup?: TestGroup | null;   
  test: {
    _id: string;
    title: string;
    description: string;
    publicDescription: string | null;
    startTime: string;
    actualStartTime?: string;     
    delayMinutes?: number;        
    testDate: string;
    duration: number;
    category: string;
    organization?: string;
    location?: string | null;
  };
}

export interface AuthResponse {
  success: boolean;
  message?: string;
  token?: string;
  user?: RegisteredUser;
}

export interface RegistrationResponse {
  success: boolean;
  message: string;
  registration?: {
    _id: string;
    testTitle: string;
    testDate: string;
    startTime: string;
    actualStartTime?: string;     
    delayMinutes?: number;       
    duration: number;
    status: string;
    testGroupId?: string | null; 
  };
}

export interface TestGroupWithTests {
  _id: string;
  name: string;
  organization: string;
  description?: string;
  category?: string;
  exclusiveRegistration: boolean;
  isRegisteredInGroup: boolean;
  tests: AvailableTest[];
}