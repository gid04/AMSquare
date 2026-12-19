
export enum View {
  DASHBOARD = 'DASHBOARD',
  ANALYST = 'ANALYST',
  REPORTS = 'REPORTS',
  TEAM = 'TEAM',
  REGULATIONS = 'REGULATIONS',
  AUTOMATIONS = 'AUTOMATIONS',
  SETTINGS = 'SETTINGS',
  TRANSACTIONS = 'TRANSACTIONS',
  HELP_CENTER = 'HELP_CENTER',
  BUSINESS = 'BUSINESS',
  NOTIFICATIONS = 'NOTIFICATIONS',
  PORTFOLIO = 'PORTFOLIO'
}

export interface User {
  id: string;
  name: string;
  role: string;
  avatar: string;
  status: 'active' | 'offline' | 'busy';
}

export interface Notification {
  id: string;
  title: string;
  description: string;
  type: 'approval' | 'alert' | 'agent' | 'success' | 'info';
  time: string;
  read: boolean;
  actionLabel?: string;
}

// Extended User type for Team Management
export interface ManagedUser extends User {
  email?: string;
  accessLevel?: 'Admin' | 'Manager' | 'Editor' | 'Viewer' | 'Investor';
  joinedDate?: string;
  invitationDeadline?: string;
  residency?: string;
  // Compensation Data
  salary?: number;
  paymentFrequency?: 'Daily' | 'Weekly' | 'Monthly' | 'Quarterly' | 'Yearly';
  paymentDate?: string; // e.g., "1st of month", "Friday", "2024-01-01"
  amsid?: string; // Unique 8-char ID for internal transfers
}

export interface FundingDetails {
  round: string;
  amount: number;
  date: string;
  source: string;
  investorCount: number;
}

export interface UserData {
  firstName: string;
  lastName: string;
  email: string;
  businessName: string;
  niche: string;
  location: string;
  legalStructure: string;
  operationRange: string[];
  size: string;
  isFreshSignup: boolean;
  _id?: string;
  userType?: 'main' | 'staff';
  accessLevel?: 'Admin' | 'Manager' | 'Editor' | 'Viewer' | 'Investor';
  mainUserId?: string; // For staff members
  activeBusinessId?: string; // The business currently open (one login can hold several)
  currency?: string; // ISO code the active business's amounts are shown in
  kontarPlatformFeed?: boolean; // This business is Kontar itself, linked to Kontar's platform figures
  kontarSource?: boolean; // This business is a merchant's Kontar shop, synced from Kontar
  hasConnectedBank?: boolean;
  completedRequirements?: string[]; // Track IDs of completed onboarding tasks
  // New Settings Fields
  theme?: 'light' | 'dark';
  language?: string;
  agentName?: string;
  agentPersonality?: string;
  agentModel?: string;
  billingAddress?: string;
  primaryAddress?: string;
  legalDetails?: { label: string; value: string; verified?: boolean }[];
  // Team Data for Regulations
  staffResidencies?: string[];
  // Business Funding
  funding?: FundingDetails;
  // UI State Persistence
  seenGuides?: string[];
}

export interface Plan {
  id: string;
  name: string;
  price: number;
  billingPeriod: 'Daily' | 'Monthly' | 'Quarterly' | 'Yearly' | 'One-time';
  paymentMethods: string[];
  supportedCountries: string[];
  platforms: string[];
}

export interface Service {
  id: string;
  type: 'Service' | 'Product';
  name: string;
  description: string;
  price?: number;
  frequency?: 'Daily' | 'Monthly' | 'Yearly' | 'One-time' | 'Hourly';
  plans?: Plan[];
  status: 'Active' | 'Archived' | 'Draft';
}

export interface Transaction {
  id: string;
  date: string;
  description: string;
  category: string;
  amount: number;
  status: 'Completed' | 'Pending' | 'Processing' | 'Failed';
  type: 'debit' | 'credit';
  isRecurring?: boolean;
  merchant?: string;
  paymentMethod?: string;
  notes?: string;
  serviceId?: string; // For income linkage
  location?: string; // Revenue source location
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  senderId?: string; // 'user', 'agent', or specific staff ID
  senderName?: string;
  senderAvatar?: string;
  senderRole?: string; // For UI badge
  text: string;
  timestamp: Date | string; // Allow string for JSON parsed dates
  isStreaming?: boolean;
  attachments?: string[];
  // Action Request Properties
  requestType?: 'add_staff';
  requestData?: any; // e.g., the staff member object to add
  requestStatus?: 'pending' | 'approved' | 'denied';
}

export interface ChatSession {
  id: string;
  title: string;
  preview: string;
  updatedAt: number; // Timestamp for sorting
  messages: ChatMessage[];
  participants?: ManagedUser[]; // List of staff members added to this chat
}

export interface Metric {
  label: string;
  value: string;
  change: number;
  trend: 'up' | 'down' | 'neutral';
}

export interface ChartData {
  name: string;
  [key: string]: string | number;
}

export interface AutomationRule {
  id: number;
  name: string;
  active: boolean;
  condition: string;
  action: string;
  lastRun: string;
  source: 'manual' | 'agent';
}

export type Permission =
  | 'manage_staff'
  | 'edit_business'
  | 'create_invoice'
  | 'view_financials'
  | 'edit_settings'
  | 'access_analyst';

export const RolePermissions: Record<string, Permission[]> = {
  Admin: ['manage_staff', 'edit_business', 'create_invoice', 'view_financials', 'edit_settings', 'access_analyst'],
  Manager: ['manage_staff', 'create_invoice', 'view_financials', 'access_analyst'],
  Editor: ['create_invoice', 'view_financials', 'access_analyst'],
  Viewer: ['view_financials'],
  Investor: ['view_financials'],
};
