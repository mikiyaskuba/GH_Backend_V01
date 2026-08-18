export enum MemberStatus {
  PENDING = 'PENDING',
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
  SUSPENDED = 'SUSPENDED',
  EXITED = 'EXITED',
}

export enum MemberRole {
  MEMBER = 'MEMBER',
  STAFF = 'STAFF',
  ADMIN = 'ADMIN',
  SYSTEM_ADMIN = 'SYSTEM_ADMIN',
  MANAGER = 'MANAGER',
  COMMITTEE_CHAIR = 'COMMITTEE_CHAIR',
  ACCOUNTANT = 'ACCOUNTANT',
  CASHIER = 'CASHIER',
  LOAN_OFFICER = 'LOAN_OFFICER',
  AUDITOR = 'AUDITOR',
}

/**
 * Roles that are allowed to operate on behalf of other members / the
 * whole cooperative (i.e. NOT the self-service MEMBER role).
 */
export const STAFF_ROLES: MemberRole[] = [
  MemberRole.STAFF,
  MemberRole.ADMIN,
  MemberRole.SYSTEM_ADMIN,
  MemberRole.MANAGER,
  MemberRole.COMMITTEE_CHAIR,
  MemberRole.ACCOUNTANT,
  MemberRole.CASHIER,
  MemberRole.LOAN_OFFICER,
];

/** Roles with read access to the full (non-scoped) portfolio / registry. */
export const PORTFOLIO_READ_ROLES: MemberRole[] = [
  MemberRole.ADMIN,
  MemberRole.SYSTEM_ADMIN,
  MemberRole.MANAGER,
  MemberRole.ACCOUNTANT,
  MemberRole.AUDITOR,
  MemberRole.LOAN_OFFICER,
  MemberRole.CASHIER,
  MemberRole.STAFF,
];

/** Roles permitted to approve / authorise critical financial operations. */
export const APPROVAL_ROLES: MemberRole[] = [
  MemberRole.ADMIN,
  MemberRole.SYSTEM_ADMIN,
  MemberRole.MANAGER,
  MemberRole.COMMITTEE_CHAIR,
];

/** Roles permitted to perform credit appraisal & KYC review on loan applications. */
export const LOAN_APPRAISAL_ROLES: MemberRole[] = [
  MemberRole.LOAN_OFFICER,
  MemberRole.ADMIN,
  MemberRole.SYSTEM_ADMIN,
];

/** Roles permitted to finalize approval or rejection of appraised loans. */
export const LOAN_APPROVAL_ROLES: MemberRole[] = [
  MemberRole.MANAGER,
  MemberRole.COMMITTEE_CHAIR,
  MemberRole.SYSTEM_ADMIN,
  MemberRole.ADMIN,
];

/** Roles permitted to execute loan disbursements and GL journal postings. */
export const LOAN_DISBURSE_ROLES: MemberRole[] = [
  MemberRole.ACCOUNTANT,
  MemberRole.CASHIER,
  MemberRole.ADMIN,
  MemberRole.SYSTEM_ADMIN,
];

/** Roles permitted to collect over-the-counter deposits and issue receipts. */
export const SAVINGS_COLLECT_ROLES: MemberRole[] = [
  MemberRole.CASHIER,
  MemberRole.ACCOUNTANT,
  MemberRole.ADMIN,
  MemberRole.SYSTEM_ADMIN,
];

/** Roles permitted to manage the General Ledger, Chart of Accounts, and Bank Reconciliation. */
export const GL_MANAGEMENT_ROLES: MemberRole[] = [
  MemberRole.ACCOUNTANT,
  MemberRole.ADMIN,
  MemberRole.SYSTEM_ADMIN,
];

/** Roles with full report export and compliance audit capability. */
export const AUDIT_EXPORT_ROLES: MemberRole[] = [
  MemberRole.AUDITOR,
  MemberRole.ACCOUNTANT,
  MemberRole.MANAGER,
  MemberRole.ADMIN,
  MemberRole.SYSTEM_ADMIN,
];

/**
 * Capability-driven permission names (Phase 3 — single permission model).
 *
 * The backend enforces these via `PermissionsGuard`/`@RequirePermissions`;
 * the frontend mirrors them in `constants/roles.ts` (UX layer only).
 */
export enum SaccoPermission {
  MEMBER_READ_OWN = 'member.read.own',
  SAVINGS_DEPOSIT_OWN = 'savings.deposit.own',
  SAVINGS_DEPOSIT_ANY = 'savings.deposit.any',
  SAVINGS_WITHDRAW = 'savings.withdraw',
  LOAN_REQUEST_OWN = 'loan.request.own',
  LOAN_REVIEW = 'loan.review',
  LOAN_APPROVE = 'loan.approve',
  LOAN_DISBURSE = 'loan.disburse',
  REPORTS_VIEW = 'reports.view',
  REPORTS_EXPORT = 'reports.export',
  USERS_MANAGE = 'users.manage',
}

/**
 * Permission grants per role — the single authoritative backend matrix.
 * Kept in lockstep with the frontend `ROLE_PERMISSIONS` map.
 */
export const ROLE_PERMISSIONS: Record<MemberRole, SaccoPermission[]> = {
  [MemberRole.MEMBER]: [
    SaccoPermission.MEMBER_READ_OWN,
    SaccoPermission.SAVINGS_DEPOSIT_OWN,
    SaccoPermission.LOAN_REQUEST_OWN,
    SaccoPermission.REPORTS_VIEW,
  ],
  [MemberRole.STAFF]: [
    SaccoPermission.SAVINGS_DEPOSIT_ANY,
    SaccoPermission.LOAN_REVIEW,
    SaccoPermission.REPORTS_VIEW,
  ],
  [MemberRole.ADMIN]: [
    SaccoPermission.MEMBER_READ_OWN,
    SaccoPermission.SAVINGS_DEPOSIT_OWN,
    SaccoPermission.SAVINGS_DEPOSIT_ANY,
    SaccoPermission.SAVINGS_WITHDRAW,
    SaccoPermission.LOAN_REQUEST_OWN,
    SaccoPermission.LOAN_REVIEW,
    SaccoPermission.LOAN_APPROVE,
    SaccoPermission.LOAN_DISBURSE,
    SaccoPermission.REPORTS_VIEW,
    SaccoPermission.REPORTS_EXPORT,
    SaccoPermission.USERS_MANAGE,
  ],
  [MemberRole.SYSTEM_ADMIN]: [
    SaccoPermission.MEMBER_READ_OWN,
    SaccoPermission.SAVINGS_DEPOSIT_OWN,
    SaccoPermission.SAVINGS_DEPOSIT_ANY,
    SaccoPermission.SAVINGS_WITHDRAW,
    SaccoPermission.LOAN_REQUEST_OWN,
    SaccoPermission.LOAN_REVIEW,
    SaccoPermission.LOAN_APPROVE,
    SaccoPermission.LOAN_DISBURSE,
    SaccoPermission.REPORTS_VIEW,
    SaccoPermission.REPORTS_EXPORT,
    SaccoPermission.USERS_MANAGE,
  ],
  [MemberRole.MANAGER]: [
    SaccoPermission.SAVINGS_DEPOSIT_ANY,
    SaccoPermission.SAVINGS_WITHDRAW,
    SaccoPermission.LOAN_REVIEW,
    SaccoPermission.LOAN_APPROVE,
    SaccoPermission.REPORTS_VIEW,
    SaccoPermission.REPORTS_EXPORT,
  ],
  [MemberRole.COMMITTEE_CHAIR]: [
    SaccoPermission.LOAN_APPROVE,
    SaccoPermission.REPORTS_VIEW,
    SaccoPermission.REPORTS_EXPORT,
  ],
  [MemberRole.ACCOUNTANT]: [
    SaccoPermission.SAVINGS_DEPOSIT_ANY,
    SaccoPermission.SAVINGS_WITHDRAW,
    SaccoPermission.LOAN_REVIEW,
    SaccoPermission.LOAN_DISBURSE,
    SaccoPermission.REPORTS_VIEW,
    SaccoPermission.REPORTS_EXPORT,
  ],
  [MemberRole.CASHIER]: [
    SaccoPermission.SAVINGS_DEPOSIT_ANY,
    SaccoPermission.LOAN_REVIEW,
    SaccoPermission.REPORTS_VIEW,
  ],
  [MemberRole.LOAN_OFFICER]: [
    SaccoPermission.LOAN_REVIEW,
    SaccoPermission.REPORTS_VIEW,
    SaccoPermission.REPORTS_EXPORT,
  ],
  [MemberRole.AUDITOR]: [
    SaccoPermission.REPORTS_VIEW,
    SaccoPermission.REPORTS_EXPORT,
  ],
};

export enum ChartOfAccountType {
  ASSET = 'ASSET',
  LIABILITY = 'LIABILITY',
  EQUITY = 'EQUITY',
  INCOME = 'INCOME',
  EXPENSE = 'EXPENSE',
}

export enum NotificationChannel {
  SMS = 'SMS',
  EMAIL = 'EMAIL',
  PUSH = 'PUSH',
}

export enum NotificationStatus {
  PENDING = 'PENDING',
  SENT = 'SENT',
  FAILED = 'FAILED',
}

export enum ReportConfigType {
  KPI_DASHBOARD = 'KPI_DASHBOARD',
  MEMBER_LIST = 'MEMBER_LIST',
  SAVINGS_COLLECTION = 'SAVINGS_COLLECTION',
  LOAN_PORTFOLIO = 'LOAN_PORTFOLIO',
  PAR_ANALYSIS = 'PAR_ANALYSIS',
  TRIAL_BALANCE = 'TRIAL_BALANCE',
  BALANCE_SHEET = 'BALANCE_SHEET',
  INCOME_STATEMENT = 'INCOME_STATEMENT',
  CASH_FLOW = 'CASH_FLOW',
  SHARE_REGISTER = 'SHARE_REGISTER',
  CUSTOM = 'CUSTOM',
}

export enum EmploymentType {
  EMPLOYED = 'EMPLOYED',
  SELF_EMPLOYED = 'SELF_EMPLOYED',
}

export enum AccountType {
  SHARE_CAPITAL = 'SHARE_CAPITAL',
  REGULAR_SAVINGS = 'REGULAR_SAVINGS',
  VOLUNTARY_SAVINGS = 'VOLUNTARY_SAVINGS',
  MINOR_SAVINGS = 'MINOR_SAVINGS',
  TIME_DEPOSIT = 'TIME_DEPOSIT',
  CAR_PURCHASE_SAVINGS = 'CAR_PURCHASE_SAVINGS',
  HOME_PURCHASE_SAVINGS = 'HOME_PURCHASE_SAVINGS',
  ASSET_SAVINGS = 'ASSET_SAVINGS',
  LOAN_RECEIVABLE = 'LOAN_RECEIVABLE',
  // System / SACCO-level accounts
  INTEREST_INCOME = 'INTEREST_INCOME',
  INTEREST_EXPENSE = 'INTEREST_EXPENSE',
  TAX_PAYABLE = 'TAX_PAYABLE',
  CASH_AND_BANK = 'CASH_AND_BANK',
  BANK_CBE = 'BANK_CBE',
  BANK_AHADU = 'BANK_AHADU',
  BANK_WAGGAGEN = 'BANK_WAGGAGEN',
  CASH_DRAWER = 'CASH_DRAWER',
  FEE_INCOME_SERVICE = 'FEE_INCOME_SERVICE',
  INSURANCE_FUND = 'INSURANCE_FUND',
  PENALTY_INCOME = 'PENALTY_INCOME',
  DIVIDEND_PAYABLE = 'DIVIDEND_PAYABLE',
  REGISTRATION_FEE_INCOME = 'REGISTRATION_FEE_INCOME',
}

export enum LoanProductType {
  BUSINESS_STARTUP = 'BUSINESS_STARTUP',
  BUSINESS_EXPANSION = 'BUSINESS_EXPANSION',
  EDUCATION = 'EDUCATION',
  MEDICAL = 'MEDICAL',
  SOCIAL_SERVICE = 'SOCIAL_SERVICE',
  HOME_APPLIANCE = 'HOME_APPLIANCE',
  HOME_RENOVATION = 'HOME_RENOVATION',
  CONDOMINIUM_PREPAYMENT = 'CONDOMINIUM_PREPAYMENT',
}

export enum LoanStatus {
  SUBMITTED = 'SUBMITTED',
  VERIFIED = 'VERIFIED',
  APPRAISED = 'APPRAISED',
  APPROVED = 'APPROVED',
  DISBURSED = 'DISBURSED',
  CLOSED = 'CLOSED',
  REJECTED = 'REJECTED',
}

export enum LoanScheduleStatus {
  UNPAID = 'UNPAID',
  PARTIAL = 'PARTIAL',
  PAID = 'PAID',
  OVERDUE = 'OVERDUE',
}

export enum GuarantorAllocationStatus {
  ACTIVE = 'ACTIVE',
  RELEASED = 'RELEASED',
  DEFAULT_CLAIMED = 'DEFAULT_CLAIMED',
}

export enum DocumentType {
  KEBELE_ID = 'KEBELE_ID',
  SALARY_CONFIRMATION = 'SALARY_CONFIRMATION',
  MARRIAGE_CERTIFICATE = 'MARRIAGE_CERTIFICATE',
  SINGLE_STATUS_CERTIFICATE = 'SINGLE_STATUS_CERTIFICATE',
  BUSINESS_LICENSE = 'BUSINESS_LICENSE',
  BANK_STATEMENT = 'BANK_STATEMENT',
  BUSINESS_PROPOSAL = 'BUSINESS_PROPOSAL',
  GUARANTOR_LETTER = 'GUARANTOR_LETTER',
  PASSPORT_PHOTO = 'PASSPORT_PHOTO',
  OTHER = 'OTHER',
}
