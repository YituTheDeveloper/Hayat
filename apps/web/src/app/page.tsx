"use client";

import { useCallback, useEffect, useId, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import {
  Activity, ArrowDownToLine, ArrowRight, Bell, CalendarDays, Check, CheckCircle2,
  ClipboardList, Clock3, FileBadge2, FileSpreadsheet, Filter,
  KeyRound, LayoutDashboard, Loader2, LogOut, Menu, Plus, Search, Settings2, ShieldCheck, Sparkles, Stethoscope, Pencil,
  Users, X, Building2, Upload, UserRound, BadgeCheck,
} from "lucide-react";
import { formatEthiopianDate, todayInAddisAbaba, type UiLocale } from "@hayat/ethiopian-calendar";

const API = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000/api/v1";
type User = { id: string; loginId: string; role: "EMPLOYEE" | "DEPARTMENT_HEAD" | "HR_ADMIN" | "ADMIN" | "SUPER_ADMIN"; employeeId?: string | null; departmentId?: string | null };
type Tab = "admin" | "overview" | "employees" | "departments" | "leave" | "credentials" | "accounts" | "imports" | "reports" | "settings" | "password-resets";
type Employee = { id: string; employeeId: string; fullName: string; gender: string; employmentDate: string; employmentEtYear: number; employmentEtMonth: number; employmentEtDay: number; departmentId: string; departmentName: string; profession: string; education?: string | null; specialization?: string | null; telephone?: string | null; employmentStatus: string };
type DepartmentOption = { id: string; name: string; active: boolean };
type LeaveApproval = { stage: string; action: string; remarks: string | null; reviewedAt: string; reviewerName: string };
type LeaveRequest = { request: { id: string; startEtYear: number; startEtMonth: number; startEtDay: number; returnEtYear: number; returnEtMonth: number; returnEtDay: number; requestedDays: string; approvalStages?: string[]; status: string; reason: string; submittedAt: string; employeeId: string }; employeeId: string; employeeName: string; departmentName: string; approvals?: LeaveApproval[] };
type Certificate = { id: string; employeeId: string; certificateName: string; category: string; qualificationTitle: string; issuingInstitution: string; certificateNumber: string; expiresEtYear: number | null; expiresEtMonth: number | null; expiresEtDay: number | null; status: string; originalFileName: string; mimeType: string; createdAt: string };
type Account = { id: string; loginId: string; role: User["role"]; employeeId: string | null; employeeNumber?: string | null; employeeName?: string | null; active: boolean; lastLoginAt: string | null; createdAt: string };
type Toast = { message: string; error?: boolean } | null;

const labels: Record<string, Record<UiLocale, string>> = {
  admin: { en: "Admin dashboard", am: "የአስተዳደር ዳሽቦርድ" },
  overview: { en: "Overview", am: "አጠቃላይ እይታ" }, employees: { en: "Employees", am: "ሰራተኞች" }, departments: { en: "Departments", am: "የሥራ ክፍሎች" },
  leave: { en: "Annual leave", am: "ዓመታዊ ፈቃድ" }, credentials: { en: "Credentials", am: "ማረጋገጫዎች" },
  accounts: { en: "Accounts & access", am: "መለያዎች" }, imports: { en: "Data imports", am: "የውሂብ ማስገቢያ" }, reports: { en: "Reports & audit", am: "ሪፖርቶች" }, settings: { en: "Settings", am: "ቅንብሮች" },
  "password-resets": { en: "Password resets", am: "የይለፍ ቃል እረፍቶች" },
};
const roleNames: Record<User["role"], string> = { EMPLOYEE: "Employee", DEPARTMENT_HEAD: "Department head", HR_ADMIN: "HR administrator", ADMIN: "Administrator", SUPER_ADMIN: "Super administrator" };

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API}${path}`, { ...init, credentials: "include", headers: { ...(init.body instanceof FormData ? {} : { "Content-Type": "application/json" }), ...init.headers } });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.message ?? `Request failed (${response.status}).`);
  }
  if (response.status === 204) return undefined as T;
  const kind = response.headers.get("content-type") ?? "";
  return kind.includes("application/json") ? response.json() as Promise<T> : response.blob() as T;
}

function initials(name: string) { return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "H"; }
function etDate(year?: number | null, month?: number | null, day?: number | null, locale: UiLocale = "en") {
  if (!year || !month || !day) return "No expiry";
  try { return formatEthiopianDate({ year, month, day }, locale); } catch { return "—"; }
}
function shortDate(value?: string) { return value ? new Date(value).toLocaleDateString("en", { month: "short", day: "numeric" }) : "—"; }
function statusClass(status: string) { return `status ${status.toLowerCase()}`; }

function DepartmentFilter({ departments, value, onChange, label }: { departments: DepartmentOption[]; value: string; onChange: (value: string) => void; label: string }) {
  return <div className="flex items-center gap-2"><Filter size={13} className="text-slate-400" /><select className="select !w-auto !min-w-40 !py-1.5" aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}><option value="">All departments</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}{department.active ? "" : " · Inactive"}</option>)}</select></div>;
}

function EmployeeSearchSelect({ employees, value, onChange, name, label, placeholder, required, className = "" }: {
  employees: Employee[];
  value: string;
  onChange: (employeeId: string) => void;
  name?: string;
  label: string;
  placeholder?: string;
  required?: boolean;
  className?: string;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const listId = `employee-search-${useId().replaceAll(":", "")}`;
  const selected = employees.find((employee) => employee.id === value);
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const matches = useMemo(() => {
    if (!normalizedQuery) return [];
    return employees.filter((employee) => [
      employee.employeeId, employee.fullName, employee.departmentName, employee.profession,
      employee.specialization, employee.education, employee.telephone, employee.employmentStatus,
    ].some((attribute) => attribute?.toLocaleLowerCase().includes(normalizedQuery))).slice(0, 20);
  }, [employees, normalizedQuery]);

  function choose(employee: Employee) {
    onChange(employee.id);
    setQuery("");
    setOpen(false);
  }

  return <div className={`employee-picker ${className}`} onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) { setOpen(false); setQuery(""); }
  }}>
    <div className="employee-picker-control">
      <Search size={16} aria-hidden="true" />
      <input
        className="input employee-picker-input"
        type="search"
        role="combobox"
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-required={required || undefined}
        placeholder={placeholder ?? "Search by ID, name, department, profession…"}
        value={open ? query : selected ? `${selected.employeeId} · ${selected.fullName}` : ""}
        onFocus={() => { setQuery(""); setOpen(true); }}
        onChange={(event) => { setQuery(event.target.value); setOpen(true); onChange(""); }}
        onKeyDown={(event) => {
          if (event.key === "Escape") { setOpen(false); setQuery(""); }
          if (event.key === "Enter" && open && matches.length) { event.preventDefault(); choose(matches[0]); }
        }}
      />
      {value && <button className="employee-picker-clear" type="button" aria-label="Clear selected employee" onClick={() => { onChange(""); setQuery(""); setOpen(false); }}><X size={15} /></button>}
    </div>
    {name && <input type="hidden" name={name} value={value} />}
    {open && <div className="employee-picker-menu" id={listId} role="listbox" aria-label="Employee search results">
      {!normalizedQuery ? <div className="employee-picker-empty">Start typing to search {employees.length.toLocaleString()} employees.</div> : matches.length ? <>
        {matches.map((employee) => <button className="employee-picker-option" type="button" role="option" aria-selected={employee.id === value} key={employee.id} onMouseDown={(event) => event.preventDefault()} onClick={() => choose(employee)}>
          <strong>{employee.employeeId} · {employee.fullName}</strong>
          <span>{[employee.departmentName, employee.profession, employee.specialization, employee.employmentStatus.replaceAll("_", " ")].filter(Boolean).join(" · ")}</span>
        </button>)}
        {matches.length === 20 && <div className="employee-picker-count">Showing the first 20 matches. Add more search details to narrow results.</div>}
      </> : <div className="employee-picker-empty">No employees match “{query.trim()}”.</div>}
    </div>}
  </div>;
}

const ETHIOPIAN_MONTH_NAMES = ["Meskerem", "Tikimt", "Hidar", "Tahsas", "Tir", "Yekatit", "Megabit", "Miyazya", "Ginbot", "Sene", "Hamle", "Nehase", "Pagume"];
function setEthiopianFormDate(form: FormData, name: string, required: boolean): string | undefined {
  const partNames = [`${name}Day`, `${name}Month`, `${name}Year`];
  const [dayText, monthText, yearText] = partNames.map((key) => String(form.get(key) ?? "").trim());
  if (!dayText && !monthText && !yearText && !required) { form.delete(name); partNames.forEach((key) => form.delete(key)); return undefined; }
  if (!dayText || !monthText || !yearText) throw new Error("Enter the day, month, and Ethiopian year to complete this date.");
  const day = Number(dayText); const month = Number(monthText); const year = Number(yearText);
  const maxDay = month === 13 ? ((year + 1) % 4 === 0 ? 6 : 5) : 30;
  if (!Number.isInteger(day) || !Number.isInteger(month) || !Number.isInteger(year) || year < 1 || year > 9999 || month < 1 || month > 13 || day < 1 || day > maxDay) {
    throw new Error("Enter a valid Ethiopian calendar date. Pagume has five days, or six in a leap year.");
  }
  const value = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  form.set(name, value); partNames.forEach((key) => form.delete(key));
  return value;
}

export default function Home() {
  const pathname = usePathname();
  const [user, setUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [locale, setLocale] = useState<UiLocale>("en");
  const [tab, setTab] = useState<Tab>("overview");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [unread, setUnread] = useState(0);
  const [toast, setToast] = useState<Toast>(null);
  const [modal, setModal] = useState<ReactNode>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [overview, setOverview] = useState<any>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [departmentOptions, setDepartmentOptions] = useState<DepartmentOption[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [certificates, setCertificates] = useState<Certificate[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [balance, setBalance] = useState<any>(null);
  const [selectedEmployee, setSelectedEmployee] = useState("");
  const [selectedLeaveEmployee, setSelectedLeaveEmployee] = useState("");
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [employeeStatusFilter, setEmployeeStatusFilter] = useState("");
  const [employeeDepartmentFilter, setEmployeeDepartmentFilter] = useState("");
  const [importType, setImportType] = useState("EMPLOYEES");
  const [importPreview, setImportPreview] = useState<any>(null);

  const notify = useCallback((message: string, error = false) => {
    setToast({ message, error });
    window.setTimeout(() => setToast(null), 4200);
  }, []);
  const refresh = useCallback(() => setRefreshKey((key) => key + 1), []);
  const navigateToTab = useCallback((nextTab: Tab) => {
    if (window.location.pathname !== `/${nextTab}`) window.history.pushState(null, "", `/${nextTab}`);
    setTab(nextTab);
    setMobileNav(false);
  }, []);

  useEffect(() => {
    api<{ user: User }>("/auth/me").then((result) => setUser(result.user)).catch(() => setUser(null)).finally(() => setAuthChecked(true));
  }, []);

  useEffect(() => {
    if (!user || user.role === "EMPLOYEE") return;
    api<DepartmentOption[]>("/departments").then(setDepartmentOptions).catch(() => undefined);
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const pathTab = pathname.replace(/^\/+|\/+$/g, "");
    const requested = (pathTab || new URLSearchParams(window.location.search).get("tab")) as Tab | null;
    const allTabs: Tab[] = ["admin", "overview", "employees", "departments", "leave", "credentials", "accounts", "imports", "reports", "settings", "password-resets"];
    const accessible = user.role === "SUPER_ADMIN" || user.role === "ADMIN"
      ? allTabs
      : user.role === "HR_ADMIN"
        ? allTabs.filter((item) => item !== "settings")
        : user.role === "DEPARTMENT_HEAD"
          ? allTabs.filter((item) => !["admin", "accounts", "imports", "departments", "settings", "password-resets"].includes(item))
          : allTabs.filter((item) => !["admin", "employees", "departments", "accounts", "imports", "settings", "password-resets"].includes(item));
    if (requested && allTabs.includes(requested) && accessible.includes(requested)) {
      setTab(requested);
      if (pathTab !== requested) window.history.replaceState(null, "", `/${requested}`);
    } else {
      const defaultTab = user.role === "HR_ADMIN" || user.role === "ADMIN" || user.role === "SUPER_ADMIN" ? "admin" : "overview";
      setTab(defaultTab);
      window.history.replaceState(null, "", `/${defaultTab}`);
    }
  }, [user, pathname]);

  useEffect(() => {
    const onToast = (event: Event) => notify((event as CustomEvent<string>).detail, true);
    const onClose = () => setModal(null);
    const onCertificateUpload = (event: Event) => {
      const { save, supersedesId } = (event as CustomEvent<{ save: (event: FormEvent<HTMLFormElement>) => Promise<boolean>; supersedesId?: string }>).detail;
      const submit = async (formEvent: FormEvent<HTMLFormElement>) => { if (await save(formEvent)) setModal(null); };
      setModal(<div className="modal-overlay" onMouseDown={(mouseEvent) => { if (mouseEvent.target === mouseEvent.currentTarget) setModal(null); }}><section className="modal"><div className="modal-head"><div><h2>{supersedesId ? "Renew a credential" : "Upload a credential"}</h2><p>{supersedesId ? "The previous record stays in the employee’s renewal history. HR will verify the new document." : "HR will verify the document before it appears as current."}</p></div><button className="close-button" onClick={() => setModal(null)} aria-label="Close"><X size={16} /></button></div><form onSubmit={submit}><div className="form-grid"><Field label="Credential name"><input className="input" name="certificateName" required minLength={2} maxLength={180} /></Field><Field label="Category"><select className="select" name="category" required><option value="PROFESSIONAL_LICENSE">Professional license</option><option value="EDUCATION">Education</option><option value="CLINICAL_TRAINING">Clinical training</option><option value="FIRST_AID_NURSING_ANESTHESIA_LAB">First aid / nursing / anesthesia / lab</option><option value="OTHER">Other</option></select></Field><Field label="Qualification title"><input className="input" name="qualificationTitle" required minLength={2} /></Field><Field label="Issuing institution"><input className="input" name="issuingInstitution" required minLength={2} /></Field><Field label="Issuing authority"><input className="input" name="issuingAuthority" required minLength={2} /></Field><Field label="Certificate number"><input className="input" name="certificateNumber" required /></Field><Field label="Issue date · E.C."><EthiopianDateInputs name="issueDateEt" required /><span className="field-hint">Enter day, month, and year separately. Issue dates cannot be in the future.</span></Field><Field label="Expiration date · E.C. (optional)"><EthiopianDateInputs name="expiresOnEt" /><span className="field-hint">Leave all three parts blank if it does not expire. Otherwise, expiration must be on or after the issue date.</span></Field><Field label="Certificate file" full><input className="input" name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" required /></Field></div><div className="form-actions"><button className="button outline" type="button" onClick={() => setModal(null)}>Cancel</button><button className="button" type="submit"><Upload size={14} /> {supersedesId ? "Upload renewal for verification" : "Upload for verification"}</button></div></form></section></div>);
    };
    window.addEventListener("hayat:toast", onToast);
    window.addEventListener("hayat:close-modal", onClose);
    window.addEventListener("hayat:upload-certificate", onCertificateUpload);
    return () => { window.removeEventListener("hayat:toast", onToast); window.removeEventListener("hayat:close-modal", onClose); window.removeEventListener("hayat:upload-certificate", onCertificateUpload); };
  }, [notify]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      try {
        if (tab === "overview") setOverview(await api("/reports/overview"));
        if (tab === "admin" && (user.role === "HR_ADMIN" || user.role === "ADMIN" || user.role === "SUPER_ADMIN")) {
          const [snapshot, accountRows, audit] = await Promise.all([api<any>("/reports/overview"), api<Account[]>("/accounts"), api<any[]>("/reports/audit?limit=8")]);
          if (!cancelled) setOverview({ ...snapshot, accounts: accountRows, audit });
        }
        if (tab === "employees" && user.role !== "EMPLOYEE") {
          const params = new URLSearchParams();
          if (search.trim()) params.set("q", search.trim());
          if (employeeStatusFilter) params.set("employmentStatus", employeeStatusFilter);
          if (employeeDepartmentFilter) params.set("departmentId", employeeDepartmentFilter);
          setEmployees(await api(`/employees?${params.toString()}`));
        }
        if (tab === "accounts") {
          const [accountRows, staff] = await Promise.all([api<Account[]>("/accounts"), api<Employee[]>("/employees")]);
          if (!cancelled) { setAccounts(accountRows); setEmployees(staff); }
        }
        if (tab === "leave") {
          const [requests, staff] = await Promise.all([api<LeaveRequest[]>("/leave/requests"), user.role === "EMPLOYEE" ? Promise.resolve([] as Employee[]) : api<Employee[]>("/employees")]);
          if (!cancelled) {
            setLeaveRequests(requests);
            if (user.role !== "EMPLOYEE") setEmployees(staff);
            const employeeId = user.role === "EMPLOYEE" ? user.employeeId : selectedLeaveEmployee;
            if (employeeId) setBalance(await api(`/leave/balance?employeeId=${encodeURIComponent(employeeId)}`));
            else setBalance(null);
          }
        }
        if (tab === "credentials") {
          const staff = user.role === "EMPLOYEE" ? [] : await api<Employee[]>("/employees");
          if (staff.length && !selectedEmployee) setSelectedEmployee(staff[0].id);
          if (!cancelled && user.role !== "EMPLOYEE") setEmployees(staff);
          const employeeId = user.role === "EMPLOYEE" ? user.employeeId : selectedEmployee || staff[0]?.id;
          if (employeeId) setCertificates(await api(`/certificates?employeeId=${encodeURIComponent(employeeId)}`));
        }
        if (tab === "settings") {
          const policy = await api("/settings/leave-policy");
          if (!cancelled) setOverview({ policy, holidays: await api("/settings/holidays") });
        }
        if (tab === "reports") setOverview({ audit: user.role === "EMPLOYEE" || user.role === "HR_ADMIN" || user.role === "ADMIN" || user.role === "SUPER_ADMIN" ? await api("/reports/audit?limit=30") : [] });
        if (tab === "password-resets" && (user.role === "HR_ADMIN" || user.role === "ADMIN" || user.role === "SUPER_ADMIN")) setOverview({ resetRequests: await api("/password-resets") });
      } catch (error) {
        if (!cancelled) notify(error instanceof Error ? error.message : "Could not load this section.", true);
      } finally { if (!cancelled) setLoading(false); }
    };
    void load();
    return () => { cancelled = true; };
  }, [user, tab, refreshKey, search, employeeStatusFilter, employeeDepartmentFilter, selectedEmployee, selectedLeaveEmployee, notify]);

  const loadNotifications = useCallback(async () => {
    try {
      const [items, count] = await Promise.all([api<any[]>("/notifications"), api<{ count: number }>("/notifications/unread-count")]);
      setNotifications(items); setUnread(count.count);
    } catch { /* session may have expired while the panel was open */ }
  }, []);

  useEffect(() => { if (user) void loadNotifications(); }, [user, loadNotifications, refreshKey]);

  useEffect(() => {
    if (!user || tab !== "password-resets" || !["HR_ADMIN", "ADMIN", "SUPER_ADMIN"].includes(user.role)) return;
    const timer = window.setInterval(() => {
      void api<any[]>("/password-resets").then((resetRequests) => setOverview((current: any) => ({ ...current, resetRequests }))).catch(() => undefined);
    }, 15000);
    return () => window.clearInterval(timer);
  }, [user, tab]);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    try { const result = await api<{ user: User; loginSummary?: string }>("/auth/login", { method: "POST", body: JSON.stringify({ loginId: form.get("loginId"), password: form.get("password") }) }); setUser(result.user); notify(result.loginSummary ?? "Welcome to Hayat Hospital."); }
    catch (error) { notify(error instanceof Error ? error.message : "Sign in failed.", true); }
  }

  async function logout() {
    try { await api("/auth/logout", { method: "POST" }); } finally { setUser(null); setTab("overview"); window.history.replaceState(null, "", "/"); }
  }

  function showModal(title: string, description: string, content: ReactNode, onClose?: () => void) {
    setModal(<div className="modal-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) { setModal(null); onClose?.(); } }}><section className="modal"><div className="modal-head"><div><h2>{title}</h2><p>{description}</p></div><button className="close-button" onClick={() => { setModal(null); onClose?.(); }} aria-label="Close"><X size={16} /></button></div>{content}</section></div>);
  }

  async function markNotification(id: string) { await api(`/notifications/${id}/read`, { method: "PATCH", body: JSON.stringify({ read: true }) }); await loadNotifications(); }

  const currentDate = useMemo(() => formatEthiopianDate(todayInAddisAbaba(), locale), [locale]);
  if (!authChecked) return <div className="min-h-screen grid place-items-center text-sm text-slate-500">Loading Hayat workspace…</div>;
  if (!user) return <Login onSubmit={login} toast={toast} onDismiss={() => setToast(null)} />;

  const navItems: { id: Tab; icon: typeof LayoutDashboard }[] = [
    { id: "admin", icon: ShieldCheck },
    { id: "overview", icon: LayoutDashboard }, { id: "employees", icon: Users }, { id: "departments", icon: Building2 }, { id: "leave", icon: CalendarDays },
    { id: "credentials", icon: FileBadge2 }, { id: "accounts", icon: UserRound }, { id: "imports", icon: FileSpreadsheet }, { id: "reports", icon: ClipboardList }, { id: "settings", icon: Settings2 }, { id: "password-resets", icon: KeyRound },
  ];
  const name = employees.find((item) => item.id === user.employeeId)?.fullName ?? overview?.profile?.fullName ?? user.loginId;
  const allowed = (id: Tab) => {
    if (id === "settings") return user.role === "SUPER_ADMIN";
    if (id === "admin" || id === "imports" || id === "accounts" || id === "password-resets") return user.role === "HR_ADMIN" || user.role === "ADMIN" || user.role === "SUPER_ADMIN";
    if (id === "employees") return user.role !== "EMPLOYEE";
    return true;
  };

  return <div className={`app-frame ${sidebarCollapsed ? "sidebar-collapsed" : ""}`}>
    <aside className={`sidebar ${mobileNav ? "open" : ""}`}>
      <div className="brand"><img src="/hayat-logo-transparent.png" alt="Hayat Hospital logo" /><div className="brand-name">HAYAT HOSPITAL</div></div>
      <div className="nav-label">Workspace</div>
      <nav id="primary-navigation" className="nav-list">{navItems.filter((item) => allowed(item.id)).map(({ id, icon: Icon }) => <button key={id} className={`nav-item ${tab === id ? "active" : ""}`} onClick={() => navigateToTab(id)} title={labels[id][locale]} aria-label={labels[id][locale]}><Icon size={17} strokeWidth={2} /><span>{labels[id][locale]}</span></button>)}</nav>
      <div className="sidebar-bottom"><div className="sidebar-user"><div className="profile-identity"><div className="avatar profile-avatar">{initials(name)}</div><div className="profile-copy"><div className="user-name">{name}</div><div className="user-role">{roleNames[user.role]}</div></div></div><div className="profile-actions"><button className="profile-action" onClick={() => showModal("Manage login credentials", user.role === "HR_ADMIN" || user.role === "ADMIN" || user.role === "SUPER_ADMIN" ? "Change your Login ID and six-digit administrator password." : "Change your six-digit password.", <CredentialsForm user={user} onCancel={() => setModal(null)} onSave={async (values) => { const result = await api<{ success: boolean; user: User }>("/auth/credentials", { method: "PATCH", body: JSON.stringify(values) }); setUser(result.user); setModal(null); notify("Login credentials updated and recorded."); }} />)} title="Manage login credentials" aria-label="Manage login credentials"><KeyRound size={16} /><span className="sr-only">Manage login credentials</span></button><button className="profile-action signout" onClick={logout} title="Sign out" aria-label="Sign out"><LogOut size={16} /><span className="sr-only">Sign out</span></button></div></div></div>
    </aside>
    {mobileNav && <button className="sidebar-backdrop" onClick={() => setMobileNav(false)} aria-label="Close navigation menu" />}
    <main className="main">
      <header className="topbar"><div className="flex items-center gap-3"><button className="icon-button menu-toggle" onClick={() => { if (window.matchMedia("(max-width: 760px)").matches) setMobileNav((open) => !open); else setSidebarCollapsed((collapsed) => !collapsed); }} aria-label="Toggle navigation menu" aria-controls="primary-navigation" title="Toggle navigation menu"><Menu size={18} strokeWidth={2.2} /></button><div className="page-title">{labels[tab][locale]}</div></div><div className="top-actions"><span className="navbar-date hidden sm:inline">{currentDate}</span><button className="locale-button" onClick={() => setLocale((value) => value === "en" ? "am" : "en")}>{locale === "en" ? "አማ" : "EN"}</button><button className="icon-button" onClick={() => { setNotificationsOpen((open) => !open); void loadNotifications(); }} aria-label="Notifications"><Bell size={16} />{unread > 0 && <i className="badge-dot" />}</button></div></header>
      {notificationsOpen && <div className="notification-panel"><div className="flex items-center justify-between px-4 py-3"><strong className="text-xs text-slate-700">Notification center</strong><button className="link-button" onClick={async () => { await api("/notifications/read-all", { method: "POST" }); await loadNotifications(); }}>Mark all read</button></div>{notifications.length ? notifications.map((item) => <button key={item.id} className={`notification-item w-full text-left ${!item.readAt ? "unread" : ""}`} onClick={() => void markNotification(item.id)}><strong>{item.title}</strong><p>{item.message}</p><p>{shortDate(item.createdAt)}</p></button>) : <div className="empty !py-8">You’re all caught up.</div>}</div>}
      <div className="content page-content" key={tab}>
        {tab === "admin" && (user.role === "HR_ADMIN" || user.role === "ADMIN" || user.role === "SUPER_ADMIN") && <AdminOverview data={overview} user={user} locale={locale} loading={loading} onRefresh={refresh} onNavigate={navigateToTab} onAddEmployee={() => showModal("Add employee", "Create an employee record using the original Ethiopian employment date.", <EmployeeForm onCancel={() => setModal(null)} onSave={async (values) => { await api("/employees", { method: "POST", body: JSON.stringify(values) }); setModal(null); notify("Employee added."); refresh(); }} />)} />}
        {tab === "overview" && <Overview user={user} data={overview} locale={locale} loading={loading} onNavigate={navigateToTab} />}
        {tab === "employees" && user.role !== "EMPLOYEE" && <EmployeesView rows={employees} loading={loading} search={search} setSearch={setSearch} statusFilter={employeeStatusFilter} setStatusFilter={setEmployeeStatusFilter} departments={departmentOptions} departmentFilter={employeeDepartmentFilter} setDepartmentFilter={setEmployeeDepartmentFilter} canAdd={user.role === "HR_ADMIN" || user.role === "ADMIN" || user.role === "SUPER_ADMIN"} onEdit={(employee) => showModal("Edit employee record", `Update ${employee.fullName}’s profile, department or employment status.`, <EmployeeEditForm employee={employee} onCancel={() => setModal(null)} onSave={async (values) => { await api(`/employees/${employee.id}`, { method: "PATCH", body: JSON.stringify(values) }); setModal(null); notify("Employee record updated and audit-logged."); refresh(); }} />)} onAdd={() => showModal("Add employee", "Create an employee record using the original Ethiopian employment date.", <EmployeeForm onCancel={() => setModal(null)} onSave={async (values) => { await api("/employees", { method: "POST", body: JSON.stringify(values) }); setModal(null); notify("Employee added."); refresh(); }} />)} />}
        {tab === "leave" && <LeaveView user={user} requests={leaveRequests} balance={balance} employees={employees} departments={departmentOptions} selectedEmployee={selectedLeaveEmployee} setSelectedEmployee={setSelectedLeaveEmployee} loading={loading} onRefresh={refresh} notify={notify} onAdjust={(allocation) => showModal("Adjust leave balance", `Service year ${allocation.serviceYear} · add or subtract days with a recorded reason.`, <AdjustmentForm onCancel={() => setModal(null)} onSave={async (values) => { await api(`/leave/allocations/${allocation.id}/adjust`, { method: "POST", body: JSON.stringify(values) }); setModal(null); notify("Leave allocation adjusted and audit-logged."); refresh(); }} />)} onCreate={() => showModal("Request annual leave", "Choose dates in the Ethiopian calendar. Return date is your first day back at work.", <LeaveForm user={user} employees={employees} onCancel={() => setModal(null)} onSave={async (values) => { await api("/leave/requests", { method: "POST", body: JSON.stringify(values) }); setModal(null); notify("Leave request submitted; your eligible balance is reserved."); refresh(); }} />)} />}
        {tab === "credentials" && <CredentialsView user={user} employees={employees} certificates={certificates} selectedEmployee={selectedEmployee} setSelectedEmployee={setSelectedEmployee} loading={loading} onRefresh={refresh} notify={notify} />}
        {tab === "accounts" && <AccountsView user={user} rows={accounts} employees={employees} departments={departmentOptions} loading={loading} notify={notify} onRefresh={refresh} onShowCredentials={(items) => showModal("New account credentials", "Share each temporary password privately through the approved channel. Users must change it after signing in.", <BulkCredentials items={items} onClose={() => setModal(null)} />)} onManage={(account) => showModal("Manage account access", `Update the role or issue a temporary password for ${account.loginId}.`, <AccountManageForm user={user} account={account} onCancel={() => setModal(null)} onSave={async (values) => { await api(`/accounts/${account.id}`, { method: "PATCH", body: JSON.stringify(values) }); setModal(null); notify("Account access updated and audit-logged."); refresh(); }} />)} onAdd={() => showModal("Provision an account", "HR creates employee access. Use a temporary password and share it through an approved channel.", <AccountForm role={user.role} employees={employees.filter((employee) => !accounts.some((account) => account.employeeId === employee.id))} onCancel={() => setModal(null)} onSave={async (values) => { await api("/accounts", { method: "POST", body: JSON.stringify(values) }); setModal(null); notify("Account provisioned."); refresh(); }} />)} />}
        {tab === "imports" && <ImportsView type={importType} setType={setImportType} preview={importPreview} setPreview={setImportPreview} notify={notify} />}
        {tab === "reports" && <ReportsView user={user} audit={overview?.audit ?? []} notify={notify} />}
        {tab === "settings" && <SettingsView data={overview} notify={notify} onRefresh={refresh} />}
        {tab === "departments" && <DepartmentsView notify={notify} />}
        {tab === "password-resets" && (user.role === "HR_ADMIN" || user.role === "ADMIN" || user.role === "SUPER_ADMIN") && <PasswordResetsView requests={overview?.resetRequests ?? []} loading={loading} notify={notify} onRefresh={refresh} />}
      </div>
    </main>
    {modal}{toast && <ToastMessage toast={toast} onDismiss={() => setToast(null)} />}
  </div>;
}

function Login({ onSubmit, toast, onDismiss }: { onSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>; toast: Toast; onDismiss: () => void }) {
  const [signingIn, setSigningIn] = useState(false);
  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    if (signingIn) { event.preventDefault(); return; }
    setSigningIn(true);
    try { await onSubmit(event); } finally { setSigningIn(false); }
  }
  return <main className="login-screen"><section className="login-visual"><div className="login-brand"><img src="/hayat-logo-transparent.png" alt="Hayat Hospital logo" className="login-brand-logo" /><div><strong>HAYAT HOSPITAL</strong><span>Care starts with our people</span></div></div><div className="login-copy"><div className="eyebrow">People operations portal</div><h1>Support the teams behind every moment of care.</h1><p>One clear place for annual leave, professional credentials and the people who keep the hospital moving.</p></div><div className="login-note">Hospital operations &amp; leave portal · Addis Ababa, Ethiopia</div></section><section className="login-form-side"><form className="login-form" onSubmit={handleSubmit}><div className="eyebrow">Welcome back</div><h2>Sign in to Hayat</h2><p>Use your Employee / Login ID and 6-digit password.</p><div className="field"><div className="input-with-icon"><UserRound size={18} className="input-icon" /><input className="input" name="loginId" type="text" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required minLength={2} maxLength={80} placeholder="e.g. HH/EMP/001 or HH/SUPER/001" disabled={signingIn} aria-label="Employee / Login ID" /></div><span className="field-hint">Login IDs are case-sensitive. Enter the ID exactly as issued.</span></div><div className="field"><div className="input-with-icon"><KeyRound size={18} className="input-icon" /><input className="input" name="password" type="password" autoComplete="current-password" required minLength={6} maxLength={6} pattern="[0-9]{6}" inputMode="numeric" placeholder="Enter 6-digit password" disabled={signingIn} aria-label="6-digit password" /></div></div><button className={`button ${signingIn ? "!bg-teal-800 !text-white !opacity-90 !cursor-wait" : ""}`} type="submit" disabled={signingIn}>{signingIn ? <><Loader2 size={15} className="animate-spin" /> Signing in…</> : <>Sign in <ArrowRight size={15} /></>}</button><div className="login-foot"><a href="/forgot-password" className="link-button">Forgot password?</a></div></form></section>{toast && <ToastMessage toast={toast} onDismiss={onDismiss} />}</main>;
}

function Heading({ eyebrow, title, description, action }: { eyebrow: string; title: string; description: string; action?: ReactNode }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{action}</div>;
}

function AdminOverview({ data, user, locale, loading, onRefresh, onNavigate, onAddEmployee }: { data: any; user: User; locale: UiLocale; loading: boolean; onRefresh: () => void; onNavigate: (tab: Tab) => void; onAddEmployee: () => void }) {
  const totals = data?.totals ?? {};
  const departments = data?.byDepartment ?? [];
  const accounts: Account[] = data?.accounts ?? [];
  const activeAccounts = accounts.filter((account) => account.active);
  const maxDepartment = Math.max(1, ...departments.map((department: any) => Number(department.employees ?? 0)));
  const leaveBars = [
    { label: locale === "am" ? "የተገኙ" : "Earned", value: Number(totals.leaveEarned ?? 0), color: "#55b7df" },
    { label: locale === "am" ? "ያገለገሉ" : "Used", value: Number(totals.leaveUsed ?? 0), color: "#d39436" },
    { label: locale === "am" ? "የሚገኙ" : "Available", value: Number(totals.leaveAvailable ?? 0), color: "#258f83" },
  ];
  const maxLeave = Math.max(1, ...leaveBars.map((item) => item.value));
  const roleBreakdown = ([
    { role: "EMPLOYEE", label: locale === "am" ? "ሰራተኞች" : "Employees", color: "#55b7df" },
    { role: "DEPARTMENT_HEAD", label: locale === "am" ? "የክፍል ኃላፊዎች" : "Department heads", color: "#258f83" },
    { role: "HR_ADMIN", label: locale === "am" ? "የHR አስተዳዳሪዎች" : "HR admins", color: "#d39436" },
    { role: "ADMIN", label: locale === "am" ? "አስተዳዳሪዎች" : "Admins", color: "#15394d" },
    { role: "SUPER_ADMIN", label: locale === "am" ? "ሱፐር አስተዳዳሪዎች" : "Super admins", color: "#0f2838" },
  ] as const).map((item) => ({ ...item, count: activeAccounts.filter((account) => account.role === item.role).length }));
  const roleTotal = roleBreakdown.reduce((sum, item) => sum + item.count, 0);
  let roleCursor = 0;
  const roleSegments = roleBreakdown.map((item) => {
    const start = roleCursor;
    roleCursor += roleTotal ? (item.count / roleTotal) * 100 : 0;
    return `${item.color} ${start}% ${roleCursor}%`;
  });
  const audit: any[] = data?.audit ?? [];
  const isAmharic = locale === "am";
  const policy = data?.policy;
  const metrics = [
    { label: isAmharic ? "የሰራተኞች መዝገብ" : "Employee records", value: totals.employees, icon: Users, tint: "blue", detail: isAmharic ? "በሆስፒታሉ ክፍሎች" : "Across hospital departments" },
    { label: isAmharic ? "ክፍት የፈቃድ ጥያቄዎች" : "Open leave requests", value: totals.openLeaveRequests, icon: CalendarDays, tint: "amber", detail: isAmharic ? "በማጽደቅ ሂደት ላይ" : "Moving through approval" },
    { label: isAmharic ? "ማረጋገጫ የሚጠብቁ" : "Credentials to verify", value: totals.pendingCredentials, icon: ShieldCheck, tint: "teal", detail: isAmharic ? "የHR ግምገማ ይጠብቃሉ" : "Awaiting HR review" },
    { label: isAmharic ? "በ30 ቀን የሚያበቁ" : "Expiring within 30 days", value: totals.credentialsExpiringIn30Days, icon: Clock3, tint: "rose", detail: isAmharic ? "የሙያ ሰነዶች" : "Professional credentials" },
  ];
  const quickActions = [
    { label: isAmharic ? "ሰራተኛ መመዝገብ" : "Register an employee", detail: isAmharic ? "የሰራተኛ መገለጫ ይፍጠሩ" : "Create an employee profile", icon: Plus, onClick: onAddEmployee, tone: "sky" },
    { label: isAmharic ? "መለያ ማቀናበር" : "Manage accounts", detail: isAmharic ? "ሚናዎችንና መዳረሻን ያስተዳድሩ" : "Provision roles and access", icon: UserRound, onClick: () => onNavigate("accounts"), tone: "teal" },
    { label: isAmharic ? "የዓመት ፈቃድ" : "Review annual leave", detail: isAmharic ? "ጥያቄዎችንና ቀሪ ሂሳቦችን ይመልከቱ" : "Review requests and balances", icon: CalendarDays, onClick: () => onNavigate("leave"), tone: "amber" },
    { label: isAmharic ? "ፈቃዶችና ሰርተፊኬቶች" : "Upload credentials", detail: isAmharic ? "ፋይል ይጫኑ ወይም ያረጋግጡ" : "Upload or verify documents", icon: FileBadge2, onClick: () => onNavigate("credentials"), tone: "violet" },
    { label: isAmharic ? "ሰራተኞችን ማስገባት" : "Import employee data", detail: isAmharic ? "ቅድመ ማረጋገጫና ማስታረቅ" : "Validate and reconcile first", icon: FileSpreadsheet, onClick: () => onNavigate("imports"), tone: "blue" },
    { label: isAmharic ? "ሪፖርቶችና ኦዲት" : "Reports & audit", detail: isAmharic ? "ውሂብ ያውጡ፣ ለውጦችን ይከታተሉ" : "Export data and trace changes", icon: ClipboardList, onClick: () => onNavigate("reports"), tone: "navy" },
  ];

  return <>
    <div className="admin-hero">
      <div className="admin-hero-copy"><div className="admin-overline"><span className="admin-live-dot" />{isAmharic ? "የሆስፒታሉ አስተዳደር" : "HAYAT HOSPITAL · ADMINISTRATION"}</div><h1>{isAmharic ? "የሰው ኃይል አስተዳደር ማዕከል" : "People operations, at a glance"}</h1><p>{isAmharic ? "የሰራተኞችን፣ የፈቃድ ጥያቄዎችንና የሙያ ማረጋገጫዎችን ከአንድ ቦታ ያስተዳድሩ።" : "A live control room for employee records, annual leave, credentials and system access."}</p></div>
      <div className="admin-hero-meta"><div className="admin-date-card"><span>{isAmharic ? "የዛሬ ቀን · ዓ.ም" : "TODAY · ETHIOPIAN CALENDAR"}</span><strong>{formatEthiopianDate(todayInAddisAbaba(), locale)}</strong></div><div className="admin-hero-controls"><div className="admin-data-state"><Activity size={14} />{loading ? (isAmharic ? "ውሂብ በመጫን ላይ" : "Refreshing live data") : (isAmharic ? "የቀጥታ ውሂብ ተገናኝቷል" : "Live management data")}</div><button className="admin-refresh-button" onClick={onRefresh} disabled={loading}><Activity size={13} />{isAmharic ? "አድስ" : "Refresh"}</button></div></div>
    </div>
    <div className="admin-stat-grid">{metrics.map(({ label, value, icon: Icon, tint, detail }) => <article className={`admin-stat-card ${tint}`} key={label}><div className="admin-stat-top"><span>{label}</span><span className="admin-stat-icon"><Icon size={17} /></span></div><div className="admin-stat-value">{loading ? "—" : Number(value ?? 0).toLocaleString()}</div><div className="admin-stat-detail">{detail}</div><div className="admin-stat-bottom"><span>{isAmharic ? "የአሁኑ ሁኔታ" : "Current records"}</span><span className="admin-stat-glyph"><Activity size={13} /></span></div></article>)}</div>

    <div className="admin-chart-grid">
      <section className="card admin-panel"><div className="admin-panel-head"><div><div className="admin-kicker">{isAmharic ? "የሰራተኞች ክፍፍል" : "WORKFORCE DISTRIBUTION"}</div><h2>{isAmharic ? "ሰራተኞች በክፍል" : "Employees by department"}</h2><p>{isAmharic ? "በእያንዳንዱ የሆስፒታል ክፍል ያሉ የሰራተኞች መዝገቦች" : "Employee records grouped by hospital unit"}</p></div><button className="admin-text-action" onClick={() => onNavigate("employees")}>{isAmharic ? "ዝርዝሩን ክፈት" : "Open directory"}<ArrowRight size={14} /></button></div>
        {departments.length ? <div className="admin-bars" role="img" aria-label="Employee record counts by department">{departments.slice(0, 8).map((item: any, index: number) => <div className="admin-bar-row" key={item.name}><div className="admin-bar-label"><span>{item.name}</span><b>{Number(item.employees ?? 0).toLocaleString()}</b></div><div className="admin-bar-track"><div className={`admin-bar-fill band-${index % 4}`} style={{ width: `${Math.max(2, Number(item.employees ?? 0) / maxDepartment * 100)}%` }} /></div></div>)}</div> : <div className="admin-chart-empty"><Building2 size={20} /><span>{isAmharic ? "የክፍል ስታቲስቲክስ ለማሳየት የሰራተኞች መዝገብ ያስገቡ።" : "Add employee records to see department distribution."}</span><button className="button button-small" onClick={onAddEmployee}>{isAmharic ? "ሰራተኛ ይመዝግቡ" : "Register employee"}</button></div>}
      </section>
      <section className="card admin-panel"><div className="admin-panel-head"><div><div className="admin-kicker">{isAmharic ? "ዓመታዊ ፈቃድ" : "ANNUAL LEAVE"}</div><h2>{isAmharic ? "የፈቃድ ቀሪ ሂሳብ" : "Leave balance overview"}</h2><p>{isAmharic ? "በሰራተኞች የተጠቃለለ ስታቲስቲክስ" : "Hospital-wide allocation totals"}</p></div><button className="admin-icon-action" onClick={() => onNavigate("leave")} aria-label="Open annual leave"><ArrowRight size={15} /></button></div>
        <div className="admin-leave-chart" role="img" aria-label="Annual leave days earned, used and available">{leaveBars.map((item) => <div className="admin-leave-row" key={item.label}><div className="admin-leave-label"><span><i style={{ background: item.color }} />{item.label}</span><strong>{loading ? "—" : item.value.toLocaleString()} <small>{isAmharic ? "ቀናት" : "days"}</small></strong></div><div className="admin-leave-track"><div style={{ width: `${item.value / maxLeave * 100}%`, background: item.color }} /></div></div>)}</div>
        <div className="admin-policy-strip"><Sparkles size={15} /><div><strong>{isAmharic ? "የአሁኑ ፖሊሲ" : "Active leave policy"}</strong><span>{policy ? `${isAmharic ? "16 ቀን፤ በየ2 የአገልግሎት ዓመቱ +1" : "16 days; +1 every 2 service years"} · ${policy.expirationYears} ${isAmharic ? "የኢትዮጵያ ዓመት ማብቂያ" : "Ethiopian-year expiry"} · ${policy.approvalStages.length} ${isAmharic ? "የማጽደቅ ደረጃዎች" : "approval stages"}` : (isAmharic ? "የፖሊሲ ቅንብር አልተገኘም" : "No active policy configured")}</span></div>{user.role === "SUPER_ADMIN" && <button className="admin-text-action" onClick={() => onNavigate("settings")}>{isAmharic ? "አስተካክል" : "Configure"}<ArrowRight size={13} /></button>}</div>
      </section>
    </div>

    <div className="admin-section-heading"><div><div className="admin-kicker">{isAmharic ? "ተግባራት" : "MANAGEMENT SHORTCUTS"}</div><h2>{isAmharic ? "የተለመዱ የአስተዳደር ተግባራት" : "Manage the system"}</h2><p>{isAmharic ? "በድረ-ገጹ ውስጥ በቀጥታ ለውጦችን ያድርጉ፤ ኮድ ማሻሻል አያስፈልግም።" : "Run routine administration directly in the website. No code changes needed."}</p></div><span className="admin-role-badge"><ShieldCheck size={14} />{roleNames[user.role]}</span></div>
    <div className="admin-quick-grid">{quickActions.map(({ label, detail, icon: Icon, onClick, tone }) => <button className={`admin-quick-card ${tone}`} key={label} onClick={onClick}><span className="admin-quick-icon"><Icon size={18} /></span><span className="admin-quick-copy"><strong>{label}</strong><small>{detail}</small></span><ArrowRight className="admin-quick-arrow" size={15} /></button>)}</div>

    <div className="admin-lower-grid">
      <section className="card admin-panel"><div className="admin-panel-head"><div><div className="admin-kicker">{isAmharic ? "የመዳረሻ ቁጥጥር" : "ACCESS CONTROL"}</div><h2>{isAmharic ? "ንቁ መለያዎች በሚና" : "Active accounts by role"}</h2><p>{isAmharic ? "ንቁ የተጠቃሚ መለያዎች" : "Enabled user accounts"}</p></div><button className="admin-text-action" onClick={() => onNavigate("accounts")}>{isAmharic ? "መለያዎችን አስተዳድር" : "Manage access"}<ArrowRight size={14} /></button></div>
        <div className="admin-role-chart"><div className="admin-donut-wrap"><div className="admin-donut" style={{ background: roleTotal ? `conic-gradient(${roleSegments.join(",")})` : "conic-gradient(#e8eef1 0 100%)" }}><div><strong>{loading ? "—" : roleTotal}</strong><span>{isAmharic ? "ንቁ" : "active"}</span></div></div></div><div className="admin-role-legend">{roleBreakdown.map((item) => <div className="admin-role-line" key={item.role}><span><i style={{ background: item.color }} />{item.label}</span><strong>{loading ? "—" : item.count}</strong></div>)}</div></div>
      </section>
      <section className="card admin-panel"><div className="admin-panel-head"><div><div className="admin-kicker">{isAmharic ? "የለውጥ ታሪክ" : "AUDIT TRAIL"}</div><h2>{isAmharic ? "የቅርብ ጊዜ እንቅስቃሴ" : "Recent administrative activity"}</h2><p>{isAmharic ? "በስርዓቱ ላይ የተመዘገቡ ድርጊቶች" : "Recorded changes across the system"}</p></div><button className="admin-text-action" onClick={() => onNavigate("reports")}>{isAmharic ? "ሁሉንም ይመልከቱ" : "View all"}<ArrowRight size={14} /></button></div>
        {audit.length ? <div className="admin-audit-list">{audit.slice(0, 5).map((item) => <div className="admin-audit-row" key={item.id}><span className="admin-audit-icon"><Activity size={14} /></span><div className="admin-audit-copy"><strong>{String(item.action ?? "System event").replaceAll("_", " ").toLowerCase()}</strong><span>{item.entityType?.replaceAll("_", " ")} · {item.actorRole?.replaceAll("_", " ") ?? (isAmharic ? "ተጠቃሚ" : "user")}</span></div><time>{shortDate(item.createdAt)}</time></div>)}</div> : <div className="admin-chart-empty"><ClipboardList size={18} /><span>{loading ? (isAmharic ? "የኦዲት ውሂብ በመጫን ላይ…" : "Loading audit activity…") : (isAmharic ? "እስካሁን የተመዘገበ እንቅስቃሴ የለም።" : "No administrative activity has been recorded yet.")}</span></div>}
      </section>
    </div>
  </>;
}

function Overview({ user, data, locale, loading, onNavigate }: { user: User; data: any; locale: UiLocale; loading: boolean; onNavigate: (tab: Tab) => void }) {
  const totals = data?.totals ?? {};
  const isEmployee = user.role === "EMPLOYEE";
  const profile = data?.profile;
  if (isEmployee) {
    const employeeCards = [
      { label: "Available leave", value: `${Number(totals.leaveAvailable ?? 0).toLocaleString()}`, sub: "Days ready to request", icon: CalendarDays, color: "#e9f5fa", ink: "#328eb0" },
      { label: "Open leave requests", value: totals.openLeaveRequests ?? "—", sub: "Moving through approval", icon: Clock3, color: "#fdf4e4", ink: "#c48930" },
      { label: "Pending credentials", value: totals.pendingCredentials ?? "—", sub: "Awaiting HR verification", icon: ShieldCheck, color: "#edf6f0", ink: "#4a9679" },
      { label: "Expiring in 30 days", value: totals.credentialsExpiringIn30Days ?? "—", sub: "Your credentials", icon: FileBadge2, color: "#f9ecec", ink: "#bd6b70" },
    ];
    return <>
      <Heading eyebrow="My workspace" title={locale === "am" ? "የግል ማዕከል" : `Welcome${profile?.fullName ? `, ${profile.fullName}` : " back"}.`} description="Your personal annual leave balances, profile details and professional credentials." action={<div className="flex gap-2"><button className="button" onClick={() => onNavigate("leave")}><CalendarDays size={14} /> My leave</button><button className="button secondary" onClick={() => onNavigate("reports")}><ArrowDownToLine size={14} /> My reports</button></div>} />
      <div className="grid stats-grid">{employeeCards.map(({ label, value, sub, icon: Icon, color, ink }) => <article className="card stat-card" key={label}><div className="stat-top"><span>{label}</span><span className="stat-icon" style={{ background: color, color: ink }}><Icon size={16} /></span></div><div className="stat-value">{loading ? "…" : value}</div><div className="stat-foot"><span className="positive"><Activity size={12} /></span>{sub}</div></article>)}</div>
      <div className="grid dashboard-grid">
        <section className="card section-card">
          <div className="section-head"><div><h2>My employee profile</h2><p>Your HR record on file</p></div><span className={statusClass(profile?.employmentStatus ?? "ACTIVE")}>{(profile?.employmentStatus ?? "ACTIVE").replaceAll("_", " ")}</span></div>
          {profile ? <div className="grid grid-cols-2 gap-3 text-[11px]">
            <div><span className="text-slate-400">Employee ID</span><div className="mt-0.5 font-bold text-slate-700">{profile.employeeId}</div></div>
            <div><span className="text-slate-400">Department</span><div className="mt-0.5 font-bold text-slate-700">{profile.departmentName}</div></div>
            <div><span className="text-slate-400">Profession</span><div className="mt-0.5 font-bold text-slate-700">{profile.profession}</div></div>
            <div><span className="text-slate-400">Completed service</span><div className="mt-0.5 font-bold text-slate-700">{profile.completedServiceYears} year(s)</div></div>
            <div><span className="text-slate-400">Employment date · E.C.</span><div className="mt-0.5 font-bold text-slate-700">{etDate(profile.employmentEtYear, profile.employmentEtMonth, profile.employmentEtDay)}</div></div>
            <div><span className="text-slate-400">Specialization</span><div className="mt-0.5 font-bold text-slate-700">{profile.specialization ?? "—"}</div></div>
            <div><span className="text-slate-400">Education</span><div className="mt-0.5 font-bold text-slate-700">{profile.education ?? "—"}</div></div>
            <div><span className="text-slate-400">Phone</span><div className="mt-0.5 font-bold text-slate-700">{profile.telephone ?? "—"}</div></div>
          </div> : <Empty title="Profile loading" text="Your employee details will appear here." />}
        </section>
        <section className="card section-card">
          <div className="section-head"><div><h2>My leave balance snapshot</h2><p>Year-by-year FIFO summary</p></div><button className="link-button" onClick={() => onNavigate("leave")}>Request or view leave <ArrowRight className="inline" size={13} /></button></div>
          <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
            <div className="rounded-xl bg-sky-50 p-3"><div className="text-lg font-bold text-sky-800">{Number(totals.leaveEarned ?? 0).toLocaleString()}</div><div className="mt-1 text-[9px] text-slate-500">Earned</div></div>
            <div className="rounded-xl bg-teal-50 p-3"><div className="text-lg font-bold text-teal-800">{Number(totals.leaveAvailable ?? 0).toLocaleString()}</div><div className="mt-1 text-[9px] text-slate-500">Available</div></div>
            <div className="rounded-xl bg-amber-50 p-3"><div className="text-lg font-bold text-amber-800">{Number(totals.leaveReserved ?? 0).toLocaleString()}</div><div className="mt-1 text-[9px] text-slate-500">Reserved</div></div>
            <div className="rounded-xl bg-slate-100 p-3"><div className="text-lg font-bold text-slate-700">{Number(totals.leaveUsed ?? 0).toLocaleString()}</div><div className="mt-1 text-[9px] text-slate-500">Used</div></div>
          </div>
          <div className="mt-5 rounded-xl border border-slate-100 p-3.5"><div className="flex items-center gap-2 text-[11px] font-bold text-slate-600"><Sparkles size={14} className="text-sky-500" /> Active leave rules</div><p className="mb-0 mt-2 text-[10px] leading-5 text-slate-500">{data?.policy ? `${"16 days; +1 every 2 service years"} · 2 Ethiopian-year bucket expiry · ${data.policy.approvalStages.length}-stage approval · Expired total: ${Number(totals.leaveExpired ?? 0).toLocaleString()} days` : "Standard hospital leave policy applies."}</p></div>
        </section>
      </div>
      <div className="grid dashboard-grid">
        <section className="card section-card"><div className="section-head"><div><h2>Quick access</h2><p>Your self-service tools</p></div></div><div className="grid grid-cols-1 gap-3 sm:grid-cols-3">{[[CalendarDays,"My annual leave","leave"],[FileBadge2,"My credentials","credentials"],[ClipboardList,"My reports & activity","reports"]].map(([Icon,label,tabId]: any) => <button key={label} onClick={() => onNavigate(tabId)} className="rounded-xl border border-slate-100 p-3 text-left transition hover:border-sky-200 hover:bg-sky-50"><Icon size={16} className="text-sky-700" /><span className="mt-3 block text-[10px] font-bold text-slate-600">{label}</span></button>)}</div></section>
        <section className="card section-card"><div className="section-head"><div><h2>How annual leave works</h2><p>Hospital policy summary</p></div><span className="status active">Active</span></div><div className="activity-list"><div className="activity-row"><div className="activity-icon"><Clock3 size={15} /></div><div><div className="activity-title">FIFO reservation &amp; deduction</div><div className="activity-sub">Oldest unexpired entitlement is reserved on submission and deducted when leave starts</div></div></div><div className="activity-row"><div className="activity-icon !bg-teal-50 !text-teal-700"><Bell size={15} /></div><div><div className="activity-title">Expiration reminders</div><div className="activity-sub">Alerts arrive 90, 60, 30, 15, 7 days before and on expiry</div></div></div></div></section>
      </div>
    </>;
  }
  const canImport = user.role === "HR_ADMIN" || user.role === "ADMIN" || user.role === "SUPER_ADMIN";
  const cards = [
    { label: "Active employees", value: totals.employees ?? "—", sub: "Current staff records", icon: Users, color: "#e9f5fa", ink: "#328eb0" },
    { label: "Open leave requests", value: totals.openLeaveRequests ?? "—", sub: "Moving through approval", icon: CalendarDays, color: "#fdf4e4", ink: "#c48930" },
    { label: "Credentials to verify", value: totals.pendingCredentials ?? "—", sub: "Awaiting HR review", icon: ShieldCheck, color: "#edf6f0", ink: "#4a9679" },
    { label: "Expiring this month", value: totals.credentialsExpiringIn30Days ?? "—", sub: "Professional credentials", icon: Clock3, color: "#f9ecec", ink: "#bd6b70" },
  ];
  const departments = data?.byDepartment ?? [];
  const max = Math.max(1, ...departments.map((item: any) => Number(item.employees)));
  return <>
    <Heading eyebrow="Hospital workforce" title={locale === "am" ? "የሰራተኞች ማዕከል" : "Good morning, your teams are in view."} description="A live view of staff, annual leave and professional credentials." action={<button className="button secondary" onClick={() => onNavigate("reports")}><ArrowDownToLine size={14} /> Export report</button>} />
    <div className="grid stats-grid">{cards.map(({ label, value, sub, icon: Icon, color, ink }) => <article className="card stat-card" key={label}><div className="stat-top"><span>{label}</span><span className="stat-icon" style={{ background: color, color: ink }}><Icon size={16} /></span></div><div className="stat-value">{loading ? "…" : value}</div><div className="stat-foot"><span className="positive"><Activity size={12} /></span>{sub}</div></article>)}</div>
    <div className="grid dashboard-grid"><section className="card section-card"><div className="section-head"><div><h2>Employees by department</h2><p>Active staff distribution across hospital units</p></div><button className="link-button" onClick={() => onNavigate("employees")}>View directory <ArrowRight className="inline" size={13} /></button></div>{departments.length ? <div className="department-bars">{departments.slice(0, 8).map((item: any, index: number) => <div className="department-row" key={item.name}><span className="truncate">{item.name}</span><div className="bar-track"><div className="bar-fill" style={{ width: `${Math.max(4, Number(item.employees) / max * 100)}%`, opacity: 1 - (index % 3) * .1 }} /></div><span className="department-count">{item.employees}</span></div>)}</div> : <Empty title="Your department view is ready" text="Employee totals will appear here once HR loads the hospital roster." />}</section><section className="card section-card"><div className="section-head"><div><h2>Leave balance snapshot</h2><p>Across employee allocations</p></div><button className="link-button" onClick={() => onNavigate("leave")}>Open leave <ArrowRight className="inline" size={13} /></button></div><div className="grid grid-cols-3 gap-2 text-center"><div className="rounded-xl bg-sky-50 p-3"><div className="text-lg font-bold text-sky-800">{Number(totals.leaveEarned ?? 0).toLocaleString()}</div><div className="mt-1 text-[9px] text-slate-500">Days earned</div></div><div className="rounded-xl bg-teal-50 p-3"><div className="text-lg font-bold text-teal-800">{Number(totals.leaveAvailable ?? 0).toLocaleString()}</div><div className="mt-1 text-[9px] text-slate-500">Days available</div></div><div className="rounded-xl bg-amber-50 p-3"><div className="text-lg font-bold text-amber-800">{Number(totals.leaveUsed ?? 0).toLocaleString()}</div><div className="mt-1 text-[9px] text-slate-500">Days used</div></div></div><div className="mt-5 rounded-xl border border-slate-100 p-3.5"><div className="flex items-center gap-2 text-[11px] font-bold text-slate-600"><Sparkles size={14} className="text-sky-500" /> Policy snapshot</div><p className="mb-0 mt-2 text-[10px] leading-5 text-slate-500">{data?.policy ? `${"16 days; +1 every 2 service years"} · 2 Ethiopian-year bucket expiry · ${data.policy.approvalStages.length}-stage approval` : "Policy defaults are prepared. Super Admin can activate the hospital-approved schedule in Settings."}</p></div></section></div>
    <div className="grid dashboard-grid"><section className="card section-card"><div className="section-head"><div><h2>Quick access</h2><p>Common people operations</p></div></div><div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{[[Users,"Employee directory","employees"],[CalendarDays,"Leave requests","leave"],[FileBadge2,"Credentials","credentials"],[FileSpreadsheet,"Data imports","imports"]].filter((item) => item[2] !== "imports" || canImport).map(([Icon,label,tabId]: any) => <button key={label} onClick={() => onNavigate(tabId)} className="rounded-xl border border-slate-100 p-3 text-left transition hover:border-sky-200 hover:bg-sky-50"><Icon size={16} className="text-sky-700" /><span className="mt-3 block text-[10px] font-bold text-slate-600">{label}</span></button>)}</div></section><section className="card section-card"><div className="section-head"><div><h2>Operations</h2><p>Scheduled processing</p></div><span className="status active">Ready</span></div><div className="activity-list"><div className="activity-row"><div className="activity-icon"><Clock3 size={15} /></div><div><div className="activity-title">Daily expiry & accrual check</div><div className="activity-sub">Scheduled in Addis Ababa time</div></div><span className="date-pill">00:05</span></div><div className="activity-row"><div className="activity-icon !bg-teal-50 !text-teal-700"><BadgeCheck size={15} /></div><div><div className="activity-title">Private credential storage</div><div className="activity-sub">Signed access links · 5 minutes</div></div><span className="date-pill">R2</span></div></div></section></div>
  </>;
}

function EmployeesView({ rows, loading, search, setSearch, statusFilter, setStatusFilter, departments, departmentFilter, setDepartmentFilter, canAdd, onAdd, onEdit }: { rows: Employee[]; loading: boolean; search: string; setSearch: (value: string) => void; statusFilter: string; setStatusFilter: (value: string) => void; departments: DepartmentOption[]; departmentFilter: string; setDepartmentFilter: (value: string) => void; canAdd: boolean; onAdd: () => void; onEdit: (employee: Employee) => void }) {
  const filtered = rows;
  return <><Heading eyebrow="Staff directory" title="Employees" description="Register and maintain employee profiles, departments and employment status." action={canAdd && <button className="button" onClick={onAdd}><Plus size={15} /> Add employee</button>} /><section className="card table-card"><div className="table-toolbar"><div className="search-wrap"><Search size={14} /><input className="input" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, ID or profession" /></div><div className="flex flex-wrap items-center gap-2"><DepartmentFilter departments={departments} value={departmentFilter} onChange={setDepartmentFilter} label="Filter employees by department" /><div className="flex items-center gap-2"><Filter size={13} className="text-slate-400" /><select className="select !w-auto !min-w-36 !py-1.5" aria-label="Filter employees by status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="">All statuses</option><option value="ACTIVE">Active</option><option value="ON_LEAVE">On leave</option><option value="SUSPENDED">Suspended</option><option value="TERMINATED">Terminated</option></select></div></div></div><div className="table-scroll"><table><thead><tr><th>Employee</th><th>Department</th><th>Profession</th><th>Employment date · E.C.</th><th>Status</th>{canAdd && <th>Actions</th>}</tr></thead><tbody>{filtered.map((employee) => <tr key={employee.id}><td><div className="person-cell"><div className="mini-avatar">{initials(employee.fullName)}</div><div>{employee.fullName}<div className="mt-1 text-[9px] font-normal text-slate-400">{employee.employeeId}</div></div></div></td><td>{employee.departmentName}</td><td>{employee.profession}{employee.specialization && <div className="mt-1 text-[9px] text-slate-400">{employee.specialization}</div>}</td><td>{etDate(employee.employmentEtYear, employee.employmentEtMonth, employee.employmentEtDay)}</td><td><span className={statusClass(employee.employmentStatus)}>{employee.employmentStatus.replaceAll("_", " ")}</span></td>{canAdd && <td><button className="button outline button-small" onClick={() => onEdit(employee)}>Edit record</button></td>}</tr>)}</tbody></table>{loading && <div className="empty">Loading employee records…</div>}{!loading && !filtered.length && <Empty title="No employee records found" text="Clear your search or add the first employee record." />}</div></section></>;
}

function LeaveView({ user, requests, balance, employees, departments, selectedEmployee, setSelectedEmployee, loading, onRefresh, notify, onCreate, onAdjust }: { user: User; requests: LeaveRequest[]; balance: any; employees: Employee[]; departments: DepartmentOption[]; selectedEmployee: string; setSelectedEmployee: (value: string) => void; loading: boolean; onRefresh: () => void; notify: (message: string, error?: boolean) => void; onCreate: () => void; onAdjust: (allocation: any) => void }) {
  const [departmentFilter, setDepartmentFilter] = useState("");
  const selectedDepartmentName = departments.find((department) => department.id === departmentFilter)?.name;
  const filteredRequests = selectedDepartmentName ? requests.filter((item) => item.departmentName === selectedDepartmentName) : requests;
  function handleCreate() {
    if (user.role === "EMPLOYEE" && balance && Number(balance.totals?.available ?? 0) <= 0) {
      notify("You have no available annual leave days.", true);
      return;
    }
    onCreate();
  }
  async function review(id: string, decision: "APPROVE" | "REJECT") {
    const remarks = decision === "REJECT" ? window.prompt("Add a reason for rejection") ?? "" : "";
    if (decision === "REJECT" && !remarks.trim()) return;
    try { await api(`/leave/requests/${id}/review`, { method: "POST", body: JSON.stringify({ decision, remarks }) }); notify(decision === "APPROVE" ? "Approval recorded." : "Request rejected."); onRefresh(); }
    catch (error) { notify(error instanceof Error ? error.message : "Could not update this request.", true); }
  }
  async function cancel(id: string) {
    const reason = window.prompt("Why are you cancelling this leave request?");
    if (!reason?.trim()) return;
    try { await api(`/leave/requests/${id}/cancel`, { method: "POST", body: JSON.stringify({ reason }) }); notify("Leave request cancelled and its reservation released."); onRefresh(); }
    catch (error) { notify(error instanceof Error ? error.message : "Could not cancel request.", true); }
  }
  const totals = balance?.totals;
  return <><Heading eyebrow="Annual leave" title="Leave & balances" description="Requests move through hospital-approved stages. Balances are reserved on submission and deducted when leave starts." action={user.role !== "DEPARTMENT_HEAD" && <button className="button" onClick={handleCreate}><Plus size={15} /> Request leave</button>} />
    {user.role !== "EMPLOYEE" && employees.length > 0 && <div className="mb-4 flex flex-wrap items-center gap-3"><label className="text-sm font-bold text-slate-600">Balance for</label><EmployeeSearchSelect className="employee-picker-compact" employees={employees} value={selectedEmployee} onChange={setSelectedEmployee} label="Search leave balance by employee" placeholder="Search ID, name, department or profession" /></div>}
    {totals && <div className="grid stats-grid mb-4">{[["Available",totals.available,"#eff7fa"],["Reserved",totals.reserved,"#fcf4e5"],["Used",totals.used,"#eef7f1"],["Expired",totals.expired,"#f9eded"]].map(([label,value,color]: any) => <div className="card stat-card !py-3.5" key={label}><div className="stat-top">{label}<span className="rounded-lg px-2 py-1" style={{ background:color }}><CalendarDays size={14} /></span></div><div className="stat-value !mt-2 !text-2xl">{Number(value).toLocaleString()} <small className="text-xs font-medium text-slate-400">days</small></div></div>)}</div>}
    {balance?.allocations?.length > 0 && <section className="card table-card mb-4"><div className="table-toolbar"><div><strong className="text-xs text-slate-700">Leave entitlement buckets</strong><div className="mt-1 text-[10px] text-slate-400">Each bucket is valid for 2 leave years (current + carry-forward). FIFO deducts oldest eligible bucket first.</div></div>{(totals?.carryForward > 0 || totals?.currentYearEntitlement > 0) && <div className="flex flex-wrap gap-2 text-[10px]"><span className="tag">Current year: {Number(totals.currentYearEntitlement ?? 0).toLocaleString()} d</span><span className="tag">Carry-forward: {Number(totals.carryForward ?? 0).toLocaleString()} d</span></div>}</div><div className="table-scroll"><table><thead><tr><th>Service year</th><th>Earning period · E.C.</th><th>Available from</th><th>Original</th><th>Adjusted</th><th>Used</th><th>Reserved</th><th>Available</th><th>Expires · E.C.</th><th>Status</th><th></th></tr></thead><tbody>{balance.allocations.map((allocation: any) => <tr key={allocation.id}><td className="font-semibold text-slate-700">{allocation.serviceYear}</td><td>{allocation.earningStartEtYear && allocation.earningStartEtMonth && allocation.earningStartEtDay ? `${etDate(allocation.earningStartEtYear, allocation.earningStartEtMonth, allocation.earningStartEtDay)} – ${etDate(allocation.earnedEtYear, allocation.earnedEtMonth, allocation.earnedEtDay)}` : allocation.earnedEtYear}</td><td>{etDate(allocation.earnedEtYear, allocation.earnedEtMonth, allocation.earnedEtDay)}</td><td>{Number(allocation.originalDays).toLocaleString()}</td><td title={Number(allocation.closedDays ?? 0) > 0 ? `${Number(allocation.closedDays).toLocaleString()} closed day(s) (rest days & holidays) inside deducted leave periods` : undefined}>{(Number(allocation.adjustedDays) + Number(allocation.closedDays ?? 0)).toLocaleString()}</td><td>{Number(allocation.usedDays).toLocaleString()}</td><td>{Number(allocation.reservedDays).toLocaleString()}</td><td className="font-bold text-teal-800">{Number(allocation.availableDays).toLocaleString()}</td><td>{etDate(allocation.expiresEtYear,allocation.expiresEtMonth,allocation.expiresEtDay)}</td><td><span className={statusClass(allocation.bucketStatus ?? allocation.status)}>{String(allocation.bucketStatus ?? allocation.status).replaceAll("_", " ")}</span></td><td>{(user.role === "HR_ADMIN" || user.role === "ADMIN" || user.role === "SUPER_ADMIN") && !allocation.isExpired && allocation.status === "ACTIVE" && <button className="button outline button-small" onClick={() => onAdjust(allocation)}>Adjust</button>}</td></tr>)}</tbody></table></div></section>}<section className="card table-card"><div className="table-toolbar"><div><strong className="text-xs text-slate-700">Leave requests</strong><div className="mt-1 text-[10px] text-slate-400">FIFO reservation by oldest eligible allocation</div></div><div className="flex flex-wrap items-center gap-2">{(user.role === "HR_ADMIN" || user.role === "ADMIN" || user.role === "SUPER_ADMIN") && <DepartmentFilter departments={departments} value={departmentFilter} onChange={setDepartmentFilter} label="Filter leave requests by department" />}<button className="button outline button-small" onClick={onRefresh}><Activity size={13} /> Refresh</button></div></div><div className="table-scroll"><table><thead><tr><th>Employee</th><th>Dates · E.C.</th><th>Days</th><th>Reason</th><th>Status &amp; approvals</th><th>Actions</th></tr></thead><tbody>{filteredRequests.map(({ request, employeeName, employeeId, departmentName, approvals = [] }) => {
      const completedStages = new Set(approvals.filter((a) => a.action === "APPROVED").map((a) => a.stage));
      const stages = request.approvalStages ?? ["DEPARTMENT", "HR", "FINAL"];
      const nextStage = ["PENDING", "DEPARTMENT_APPROVED", "HR_APPROVED"].includes(request.status) ? stages.find((s) => !completedStages.has(s)) : undefined;
      const canAct = (nextStage === "DEPARTMENT" && user.role === "DEPARTMENT_HEAD") || (nextStage === "HR" && (user.role === "HR_ADMIN" || user.role === "ADMIN" || user.role === "SUPER_ADMIN")) || (nextStage === "FINAL" && user.role === "SUPER_ADMIN");
      return <tr key={request.id}><td><div className="person-cell"><div className="mini-avatar">{initials(employeeName)}</div><div>{employeeName}<div className="mt-1 text-[9px] font-normal text-slate-400">{employeeId} · {departmentName}</div></div></div></td><td>{etDate(request.startEtYear,request.startEtMonth,request.startEtDay)}<div className="mt-1 text-[9px] text-slate-400">Return {etDate(request.returnEtYear,request.returnEtMonth,request.returnEtDay)}</div></td><td className="font-bold text-slate-700">{Number(request.requestedDays).toLocaleString()}</td><td className="max-w-48 truncate" title={request.reason}>{request.reason}</td><td><span className={statusClass(request.status)}>{request.status.replaceAll("_", " ")}</span>{approvals.length > 0 && <div className="mt-1.5 space-y-0.5 text-[10px] text-slate-500">{approvals.map((a, idx) => <div key={idx}>{a.stage}: {a.action} by {a.reviewerName} ({shortDate(a.reviewedAt)}){a.remarks ? ` · "${a.remarks}"` : ""}</div>)}</div>}</td><td><div className="flex gap-1.5">{canAct && <><button className="button button-small" onClick={() => void review(request.id,"APPROVE")}>Approve</button><button className="button danger button-small" onClick={() => void review(request.id,"REJECT")}>Reject</button></>}{user.role !== "DEPARTMENT_HEAD" && ["PENDING","DEPARTMENT_APPROVED","HR_APPROVED","FINAL_APPROVED"].includes(request.status) && <button className="button outline button-small" onClick={() => void cancel(request.id)}>Cancel</button>}</div></td></tr>;
    })}</tbody></table>{loading && <div className="empty">Loading leave requests…</div>}{!loading && !filteredRequests.length && <Empty title={departmentFilter ? "No leave requests in this department" : "No leave requests yet"} text={departmentFilter ? "Choose another department or clear the filter." : "Submitted requests and approval progress will appear here."} />}</div></section>
  </>;
}

function CredentialsView({ user, employees, certificates, selectedEmployee, setSelectedEmployee, loading, onRefresh, notify }: { user: User; employees: Employee[]; certificates: Certificate[]; selectedEmployee: string; setSelectedEmployee: (value: string) => void; loading: boolean; onRefresh: () => void; notify: (message: string, error?: boolean) => void }) {
  const target = user.role === "EMPLOYEE" ? user.employeeId ?? "" : selectedEmployee;
  async function download(id: string, originalFileName: string) {
    try {
      const result = await api<{ url: string } | Blob>(`/certificates/${id}/download`);
      if (result instanceof Blob) {
        const url = URL.createObjectURL(result); const link = document.createElement("a");
        link.href = url; link.download = originalFileName; link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else window.open(result.url, "_blank", "noopener,noreferrer");
    }
    catch (error) { notify(error instanceof Error ? error.message : "Could not open the certificate.", true); }
  }
  async function review(id: string, decision: "VERIFIED" | "REJECTED") {
    const remarks = decision === "REJECTED" ? window.prompt("Reason for rejection") ?? "" : "";
    if (decision === "REJECTED" && !remarks.trim()) return;
    try { await api(`/certificates/${id}/review`, { method: "POST", body: JSON.stringify({ decision, remarks }) }); notify(decision === "VERIFIED" ? "Credential verified." : "Credential rejected with a recorded reason."); onRefresh(); }
    catch (error) { notify(error instanceof Error ? error.message : "Review failed.", true); }
  }
  return <><Heading eyebrow="Professional qualifications" title="Credentials & licenses" description="Private employee records with verification, renewal history and expiration tracking." action={(user.role === "EMPLOYEE" || user.role === "HR_ADMIN" || user.role === "ADMIN" || user.role === "SUPER_ADMIN") && <button className="button" onClick={() => target ? showCertificateUpload(target, notify, onRefresh) : notify("Select an employee first.", true)}><Upload size={14} /> Upload certificate</button>} />
    {user.role !== "EMPLOYEE" && <div className="mb-4 flex flex-wrap items-center gap-3"><label className="text-sm font-bold text-slate-600">Employee</label><EmployeeSearchSelect className="employee-picker-compact" employees={employees} value={selectedEmployee} onChange={setSelectedEmployee} label="Search credentials by employee" placeholder="Search ID, name, department or profession" /></div>}
    <section className="card table-card"><div className="table-toolbar"><div><strong className="text-xs text-slate-700">Credential register</strong><div className="mt-1 text-[10px] text-slate-400">Allowed files: PDF, JPG, PNG · up to 10 MB · private storage</div></div><button className="button outline button-small" onClick={onRefresh}><Activity size={13} /> Refresh</button></div><div className="table-scroll"><table><thead><tr><th>Credential</th><th>Category</th><th>Certificate No.</th><th>Expires · E.C.</th><th>Status</th><th>Actions</th></tr></thead><tbody>{certificates.map((item) => <tr key={item.id}><td><div className="person-cell"><div className="mini-avatar !bg-violet-50 !text-violet-700"><FileBadge2 size={15} /></div><div>{item.certificateName}<div className="mt-1 text-[9px] font-normal text-slate-400">{item.qualificationTitle}</div></div></div></td><td>{item.category.replaceAll("_", " ").toLowerCase()}</td><td>{item.certificateNumber}</td><td>{etDate(item.expiresEtYear,item.expiresEtMonth,item.expiresEtDay)}</td><td><span className={statusClass(item.status)}>{item.status}</span></td><td><div className="flex gap-1.5"><button className="button outline button-small" onClick={() => void download(item.id, item.originalFileName)}><ArrowDownToLine size={12} /> File</button>{item.status === "PENDING" && (user.role === "HR_ADMIN" || user.role === "ADMIN" || user.role === "SUPER_ADMIN") && <><button className="button button-small" onClick={() => void review(item.id,"VERIFIED")}>Verify</button><button className="button danger button-small" onClick={() => void review(item.id,"REJECTED")}>Reject</button></>}{(user.role === "HR_ADMIN" || user.role === "ADMIN" || user.role === "SUPER_ADMIN") && target && ["VERIFIED","EXPIRED"].includes(item.status) && <button className="button secondary button-small" onClick={() => showCertificateUpload(target, notify, onRefresh, item.id)}>Renew</button>}</div></td></tr>)}</tbody></table>{loading && <div className="empty">Loading credentials…</div>}{!loading && !certificates.length && <Empty title="No credentials for this employee" text="Upload professional licenses, qualifications or training certificates." />}</div></section>
  </>;
}

function AccountsView({ user, rows, employees, departments, loading, notify, onRefresh, onAdd, onManage, onShowCredentials }: { user: User; rows: Account[]; employees: Employee[]; departments: DepartmentOption[]; loading: boolean; notify: (message: string, error?: boolean) => void; onRefresh: () => void; onAdd: () => void; onManage: (account: Account) => void; onShowCredentials: (items: { name: string; loginId: string; password: string }[]) => void }) {
  const [departmentFilter, setDepartmentFilter] = useState("");
  const [provisioning, setProvisioning] = useState(false);
  const employeeById = new Map(employees.map((employee) => [employee.id, employee]));
  const filteredRows = rows.filter((account) => !departmentFilter || employeeById.get(account.employeeId ?? "")?.departmentId === departmentFilter);
  const unlinkedEmployees = employees.filter((employee) => (!departmentFilter || employee.departmentId === departmentFilter) && !rows.some((account) => account.employeeId === employee.id));
  async function provisionAll() {
    setProvisioning(true);
    const created: { name: string; loginId: string; password: string }[] = [];
    const failed: string[] = [];
    const usedPasswords = new Set<string>();
    for (const employee of unlinkedEmployees) {
      let temporaryPassword = "";
      do { temporaryPassword = String(Math.floor(100000 + Math.random() * 900000)); } while (usedPasswords.has(temporaryPassword));
      usedPasswords.add(temporaryPassword);
      try {
        const account = await api<{ loginId: string }>("/accounts", { method: "POST", body: JSON.stringify({ role: "EMPLOYEE", employeeId: employee.id, temporaryPassword }) });
        created.push({ name: employee.fullName, loginId: account.loginId ?? employee.employeeId, password: temporaryPassword });
      } catch { failed.push(employee.fullName); }
    }
    setProvisioning(false);
    if (created.length) onShowCredentials(created);
    notify(created.length ? `Provisioned ${created.length} account${created.length === 1 ? "" : "s"}${failed.length ? `; ${failed.length} failed.` : "."}` : "No accounts could be provisioned.", failed.length > 0 && created.length === 0);
    onRefresh();
  }
  async function setActive(account: Account) {
    try { await api(`/accounts/${account.id}/status`, { method: "PATCH", body: JSON.stringify({ active: !account.active }) }); notify(account.active ? "Account deactivated." : "Account activated."); onRefresh(); }
    catch (error) { notify(error instanceof Error ? error.message : "Could not update account.", true); }
  }
  return <><Heading eyebrow="Access control" title="Accounts & access" description="Provision accounts only after an employee record exists. Department-head scope comes from the linked employee’s department." action={<button className="button" onClick={onAdd}><Plus size={15} /> Provision account</button>} /><div className="notice mb-4">Accounts do not self-register. Share temporary credentials using the hospital’s approved internal channel, and have each user change their password after sign-in.</div><section className="card table-card"><div className="table-toolbar"><div><strong className="text-xs text-slate-700">User accounts</strong><div className="mt-1 text-[10px] text-slate-400">Passwords are never listed or exported.</div></div><div className="flex flex-wrap items-center gap-2"><DepartmentFilter departments={departments} value={departmentFilter} onChange={setDepartmentFilter} label="Filter accounts by employee department" /><button className="button outline button-small" onClick={onRefresh}><Activity size={13} /> Refresh</button></div></div><div className="table-scroll"><table><thead><tr><th>Account</th><th>Linked employee</th><th>Role</th><th>Last sign in</th><th>Status</th><th>Actions</th></tr></thead><tbody>{filteredRows.map((account) => <tr key={account.id}><td><div className="person-cell"><div className="mini-avatar"><UserRound size={14} /></div><div>{account.loginId ?? account.employeeNumber ?? "—"}<div className="mt-1 text-[9px] font-normal text-slate-400">Created {shortDate(account.createdAt)}</div></div></div></td><td>{account.employeeName ? <>{account.employeeName}<div className="mt-1 text-[9px] text-slate-400">{account.employeeNumber}</div></> : <span className="muted">—</span>}</td><td>{roleNames[account.role]}</td><td>{account.lastLoginAt ? new Date(account.lastLoginAt).toLocaleString() : <span className="muted">Never</span>}</td><td><span className={`status ${account.active ? "active" : "suspended"}`}>{account.active ? "Active" : "Inactive"}</span></td><td><div className="flex gap-1.5">{(account.role !== "SUPER_ADMIN" || user.role === "SUPER_ADMIN") && <button className="button outline button-small" onClick={() => onManage(account)}>Manage</button>}<button className={`button button-small ${account.active ? "outline" : "secondary"}`} disabled={account.id === user.id || (account.role === "SUPER_ADMIN" && user.role !== "SUPER_ADMIN")} onClick={() => void setActive(account)}>{account.active ? "Deactivate" : "Activate"}</button></div></td></tr>)}</tbody></table>{loading && <div className="empty">Loading accounts…</div>}{!loading && !filteredRows.length && <Empty title={departmentFilter ? "No accounts in this department" : "No accounts yet"} text={departmentFilter ? "Choose another department or clear the filter." : "Provision the first HR or employee account to get started."} />}</div></section><section className="card table-card mt-4"><div className="table-toolbar"><div><strong className="text-xs text-slate-700">Unlinked employee records</strong><div className="mt-1 text-[10px] text-slate-400">These employees do not have a portal account yet.</div></div><div className="flex items-center gap-2">{unlinkedEmployees.length > 0 && <button className="button button-small" disabled={provisioning} onClick={() => void provisionAll()}>{provisioning ? "Provisioning…" : "Provision all"}</button>}<span className="tag">{unlinkedEmployees.length} unlinked</span><Users size={16} className="text-sky-700" /></div></div><div className="table-scroll"><table><thead><tr><th>Employee</th><th>Employee ID</th><th>Department</th><th>Profession</th><th>Status</th></tr></thead><tbody>{unlinkedEmployees.map((employee) => <tr key={employee.id}><td><div className="person-cell"><div className="mini-avatar">{initials(employee.fullName)}</div><div>{employee.fullName}</div></div></td><td>{employee.employeeId}</td><td>{employee.departmentName}</td><td>{employee.profession}</td><td><span className={statusClass(employee.employmentStatus)}>{employee.employmentStatus.replaceAll("_", " ")}</span></td></tr>)}</tbody></table>{!unlinkedEmployees.length && <Empty title="No unlinked employee records" text={departmentFilter ? "All employees in this department have linked accounts." : "All listed employees have linked accounts."} />}</div></section></>;
}

function BulkCredentials({ items, onClose }: { items: { name: string; loginId: string; password: string }[]; onClose: () => void }) {
  const text = items.map((item) => `${item.name} — Login ID: ${item.loginId} — Temporary password: ${item.password}`).join("\n");
  return <div className="grid gap-3"><div className="notice">These temporary passwords are shown once. Share each Login ID and password privately through the approved channel.</div><div className="max-h-96 overflow-auto rounded-lg border border-slate-200"><table><thead><tr><th>Employee</th><th>Login ID</th><th>Temporary password</th></tr></thead><tbody>{items.map((item) => <tr key={item.loginId}><td>{item.name}</td><td>{item.loginId}</td><td><code className="rounded bg-slate-100 px-2 py-0.5 font-mono">{item.password}</code></td></tr>)}</tbody></table></div><div className="form-actions"><button className="button outline" type="button" onClick={onClose}>Close</button><button className="button secondary" type="button" onClick={() => void navigator.clipboard?.writeText(text)}>Copy all</button></div></div>;
}

function AccountManageForm({ user, account, onCancel, onSave }: { user: User; account: Account; onCancel: () => void; onSave: (values: Record<string, unknown>) => Promise<void> }) {
  const [role, setRole] = useState<Account["role"]>(account.role);
  const [saving, setSaving] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [generatedPassword, setGeneratedPassword] = useState<string | null>(null);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const temporaryPassword = String(form.get("temporaryPassword") ?? "").trim();
    if (!temporaryPassword) {
      window.dispatchEvent(new CustomEvent("hayat:toast", { detail: role === account.role ? "Enter a new temporary password or click Regenerate password." : "Set a new password when changing the account role." }));
      return;
    }
    if (!/^\d{6}$/.test(temporaryPassword)) {
      window.dispatchEvent(new CustomEvent("hayat:toast", { detail: "Temporary passwords must be exactly six digits." }));
      return;
    }
    setSaving(true);
    try { await onSave({ role, ...(temporaryPassword ? { temporaryPassword } : {}) }); }
    catch (error) { window.dispatchEvent(new CustomEvent("hayat:toast", { detail: error instanceof Error ? error.message : "Could not update this account." })); }
    finally { setSaving(false); }
  }
  async function regenerate() {
    setRegenerating(true);
    try {
      const result = await api<{ temporaryPassword: string }>(`/accounts/${account.id}/regenerate-password`, { method: "POST" });
      setGeneratedPassword(result.temporaryPassword);
    } catch (error) {
      window.dispatchEvent(new CustomEvent("hayat:toast", { detail: error instanceof Error ? error.message : "Could not regenerate password." }));
    } finally {
      setRegenerating(false);
    }
  }
  const roles: Account["role"][] = user.role === "SUPER_ADMIN" ? ["EMPLOYEE", "DEPARTMENT_HEAD", "HR_ADMIN", "ADMIN"] : ["EMPLOYEE", "DEPARTMENT_HEAD", "HR_ADMIN"];
  return <form onSubmit={submit}><div className="form-grid"><Field label="Access role" full><select className="select" value={role} onChange={(event) => setRole(event.target.value as Account["role"])} disabled={account.id === user.id}>{roles.map((value) => <option key={value} value={value} disabled={!account.employeeId && (value === "EMPLOYEE" || value === "DEPARTMENT_HEAD")}>{roleNames[value]}</option>)}</select><span className="field-hint">Employee and department-head roles require a linked employee profile. The system allows only one Super Admin account. Admin roles can only be granted by the Super Admin.</span></Field><Field label="New temporary password" full><input className="input" name="temporaryPassword" type="password" minLength={6} maxLength={6} pattern="[0-9]{6}" inputMode="numeric" autoComplete="new-password" /><span className="field-hint">Exactly six digits. Share privately and ask the user to change it after signing in.</span></Field></div>{generatedPassword && <div className="notice mt-3 flex flex-wrap items-center justify-between gap-2"><div><strong>New temporary password:</strong> <code className="ml-1 rounded bg-white px-2 py-0.5 font-mono text-xs text-slate-900">{generatedPassword}</code><div className="mt-1 text-[10px] text-slate-500">Copy and share this privately; it will not be shown again.</div></div><button className="button outline button-small" type="button" onClick={() => void navigator.clipboard?.writeText(generatedPassword)}>Copy</button></div>}<div className="form-actions"><button className="button outline" type="button" onClick={onCancel}>Close</button><button className="button secondary" type="button" disabled={regenerating} onClick={() => void regenerate()}>{regenerating ? "Regenerating…" : "Regenerate password"}</button><button className="button" disabled={saving}>{saving ? "Saving…" : "Save account"}</button></div></form>;
}

function AccountForm({ role, employees, onCancel, onSave }: { role: User["role"]; employees: Employee[]; onCancel: () => void; onSave: (values: Record<string, unknown>) => Promise<void> }) {
  const [accountRole, setAccountRole] = useState("EMPLOYEE"); const [employeeId, setEmployeeId] = useState(""); const [adminLoginId, setAdminLoginId] = useState(""); const [saving, setSaving] = useState(false);
  const requiresEmployee = accountRole === "EMPLOYEE" || accountRole === "DEPARTMENT_HEAD";
  const selectedEmployee = employees.find((item) => item.id === employeeId);
  useEffect(() => {
    if (requiresEmployee) { setAdminLoginId(""); return; }
    api<{ loginId: string }>(`/accounts/next-id?role=${encodeURIComponent(accountRole)}`)
      .then((res) => setAdminLoginId(res.loginId))
      .catch(() => setAdminLoginId(accountRole === "SUPER_ADMIN" ? "HH/SUPER/001" : "HH/ADMIN/001"));
  }, [accountRole, requiresEmployee]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (requiresEmployee && !employeeId) { window.dispatchEvent(new CustomEvent("hayat:toast", { detail: "Search for and select an employee record." })); return; }
    setSaving(true);
    const payload: Record<string, unknown> = Object.fromEntries(form);
    if (!requiresEmployee) delete payload.employeeId;
    if (requiresEmployee && selectedEmployee) payload.loginId = selectedEmployee.employeeId;
    try { await onSave(payload); } catch (error) { window.dispatchEvent(new CustomEvent("hayat:toast", { detail: error instanceof Error ? error.message : "Could not provision the account." })); } finally { setSaving(false); }
  }
  return <form onSubmit={submit}><div className="form-grid"><Field label="Access role"><select className="select" name="role" value={accountRole} onChange={(event) => setAccountRole(event.target.value)}><option value="EMPLOYEE">Employee</option><option value="DEPARTMENT_HEAD">Department head</option><option value="HR_ADMIN">HR administrator</option>{role === "SUPER_ADMIN" && <option value="ADMIN">Administrator</option>}</select><span className="field-hint">Admin roles can only be created by the Super Admin. The system allows only one Super Admin account.</span></Field>{requiresEmployee ? <div className="field"><div className="input-with-icon"><UserRound size={18} className="input-icon" /><input className="input" value={selectedEmployee?.employeeId ?? ""} readOnly placeholder="Auto-filled from employee" /></div></div> : <div className="field"><div className="input-with-icon"><UserRound size={18} className="input-icon" /><input className="input" name="loginId" value={adminLoginId} onChange={(event) => setAdminLoginId(event.target.value)} required minLength={2} maxLength={80} placeholder="e.g. HH/ADMIN/001" /></div></div>}{requiresEmployee && <div className="field full"><span>Employee record</span><EmployeeSearchSelect employees={employees.filter((employee) => !employee.employmentStatus.includes("TERMINATED"))} value={employeeId} onChange={setEmployeeId} name="employeeId" label="Search employee record for account" required /><span className="field-hint">Search by ID, name, department or profession. Their Employee ID becomes their Login ID.</span></div>}<div className="field full"><div className="input-with-icon"><KeyRound size={18} className="input-icon" /><input className="input" name="temporaryPassword" type="password" required minLength={6} maxLength={6} pattern="[0-9]{6}" inputMode="numeric" autoComplete="new-password" placeholder="Six-digit temporary password" /></div><span className="field-hint">Exactly six digits. Share privately with the Login ID.</span></div></div><div className="form-actions"><button className="button outline" type="button" onClick={onCancel}>Cancel</button><button className="button" disabled={saving}>{saving ? "Provisioning…" : "Create account"}</button></div></form>;
}

function CredentialsForm({ user, onCancel, onSave }: { user: User; onCancel: () => void; onSave: (values: Record<string, unknown>) => Promise<void> }) {
  const [saving, setSaving] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [generatedPassword, setGeneratedPassword] = useState<string | null>(null);
  const isAdmin = user.role === "HR_ADMIN" || user.role === "ADMIN" || user.role === "SUPER_ADMIN";
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const loginId = String(form.get("loginId") ?? "").trim();
    const newPassword = String(form.get("newPassword") ?? "");
    const confirmation = String(form.get("confirmPassword") ?? "");
    if (!loginId && !newPassword) { window.dispatchEvent(new CustomEvent("hayat:toast", { detail: "Enter a new login ID or six-digit password." })); return; }
    if (newPassword && !/^\d{6}$/.test(newPassword)) { window.dispatchEvent(new CustomEvent("hayat:toast", { detail: "Passwords must be exactly six digits." })); return; }
    if (newPassword && newPassword !== confirmation) { window.dispatchEvent(new CustomEvent("hayat:toast", { detail: "New password confirmation does not match." })); return; }
    setSaving(true);
    try { await onSave({ currentPassword: form.get("currentPassword"), ...(loginId ? { loginId } : {}), ...(newPassword ? { newPassword } : {}) }); }
    catch (error) { window.dispatchEvent(new CustomEvent("hayat:toast", { detail: error instanceof Error ? error.message : "Could not update your login credentials." })); }
    finally { setSaving(false); }
  }
  async function regenerateOwn() {
    setRegenerating(true);
    try {
      const result = await api<{ temporaryPassword: string }>("/auth/credentials/regenerate", { method: "POST" });
      setGeneratedPassword(result.temporaryPassword);
    } catch (error) {
      window.dispatchEvent(new CustomEvent("hayat:toast", { detail: error instanceof Error ? error.message : "Could not regenerate your credentials." }));
    } finally {
      setRegenerating(false);
    }
  }
  return <form onSubmit={submit}><div className="grid gap-3"><Field label="Current password"><input className="input" name="currentPassword" type="password" required autoComplete="current-password" /></Field>{isAdmin && <Field label="New Login ID (optional)"><input className="input" name="loginId" type="text" minLength={2} maxLength={80} placeholder={user.loginId ?? "HH/SUPER/001"} /><span className="field-hint">Leave blank to keep your current Login ID.</span></Field>}<Field label="New six-digit password (optional)"><input className="input" name="newPassword" type="password" minLength={6} maxLength={6} pattern="[0-9]{6}" inputMode="numeric" autoComplete="new-password" /><span className="field-hint">Exactly six digits. Leave blank if you are only changing another credential.</span></Field><Field label="Confirm new password (if changing it)"><input className="input" name="confirmPassword" type="password" minLength={6} maxLength={6} pattern="[0-9]{6}" inputMode="numeric" autoComplete="new-password" /></Field><p className="field-hint">Your current password is required to confirm any manual credential change.</p></div>{generatedPassword && <div className="notice mt-3 flex flex-wrap items-center justify-between gap-2"><div><strong>Regenerated 6-digit password:</strong> <code className="ml-1 rounded bg-white px-2 py-0.5 font-mono text-xs text-slate-900">{generatedPassword}</code></div><button className="button outline button-small" type="button" onClick={() => void navigator.clipboard?.writeText(generatedPassword)}>Copy</button></div>}<div className="form-actions"><button className="button outline" type="button" onClick={onCancel}>Close</button>{isAdmin && <button className="button secondary" type="button" disabled={regenerating} onClick={() => void regenerateOwn()}>{regenerating ? "Regenerating…" : "Regenerate 6-digit password"}</button>}<button className="button" disabled={saving}>{saving ? "Updating…" : "Save credentials"}</button></div></form>;
}

function showCertificateUpload(employeeId: string, notify: (message: string, error?: boolean) => void, onRefresh: () => void, supersedesId?: string) {
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const form = new FormData(event.currentTarget); setEthiopianFormDate(form, "issueDateEt", true); setEthiopianFormDate(form, "expiresOnEt", false); form.set("file", form.get("file") as File);
    if (supersedesId) form.set("supersedesId", supersedesId);
    try { await api(`/certificates/employees/${employeeId}`, { method: "POST", body: form }); notify("Credential uploaded for verification."); onRefresh(); return true; }
    catch (error) { notify(error instanceof Error ? error.message : "Upload failed.", true); return false; }
  };
  // The dialog root is owned by the page. Use a browser event so this helper stays outside its state scope.
  window.dispatchEvent(new CustomEvent("hayat:upload-certificate", { detail: { employeeId, supersedesId, save } }));
}

function ImportsView({ type, setType, preview, setPreview, notify }: { type: string; setType: (value: string) => void; preview: any; setPreview: (value: any) => void; notify: (message: string, error?: boolean) => void }) {
  const [working, setWorking] = useState(false);
  async function previewFile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = new FormData(event.currentTarget); setWorking(true);
    try { const result = await api<any>("/imports/preview", { method: "POST", body: form }); setPreview(result); notify("Dry-run validation complete. Review errors and reconciliation before commit."); }
    catch (error) { notify(error instanceof Error ? error.message : "Import preview failed.", true); }
    finally { setWorking(false); }
  }
  async function commit() {
    if (!preview?.batchId) return;
    setWorking(true);
    try { const result = await api<any>(`/imports/${preview.batchId}/commit`, { method: "POST" }); setPreview({ ...preview, status: "COMMITTED", committed: result }); notify(`${result.created} records imported without overwriting existing records.`); }
    catch (error) { notify(error instanceof Error ? error.message : "Import could not be committed.", true); }
    finally { setWorking(false); }
  }
  return <><Heading eyebrow="Starting data" title="Import & reconcile" description="Load employees first, then historical allocations. Every file gets a dry-run report before the commit step." /><div className="grid dashboard-grid !mt-0"><section className="card section-card"><div className="section-head"><div><h2>Start a dry-run</h2><p>Existing IDs are validated; records are never silently replaced.</p></div><span className="status active">Preview first</span></div><form onSubmit={previewFile} className="grid gap-4"><label className="field">Import type<select className="select" name="type" value={type} onChange={(event) => setType(event.target.value)}><option value="EMPLOYEES">Employees</option><option value="HISTORICAL_ALLOCATIONS">Historical leave allocations</option></select></label><label className="upload-zone grid justify-items-center gap-2"><FileSpreadsheet size={22} className="text-sky-600" />Choose an Excel or CSV workbook<input name="file" type="file" accept=".xlsx,.csv" required className="mt-1 text-[10px]" /><span className="field-hint">Maximum 10 MB · first worksheet · header row required</span></label><div className="notice">{type === "EMPLOYEES" ? "Required headers: full_name, gender, employment_date, department, profession, employment_status. Optional: education, specialization, phone. Employee IDs (HH/EMP/001, HH/EMP/002…) are assigned automatically and cannot be changed." : "Required headers: employee_id, service_year, earned_date_et, expires_on_et. employee_id must be the system-assigned ID shown in the employee directory. Include days (or original_days), used_days and expired_days to reconcile balances."}</div><button className="button" disabled={working}>{working ? "Validating…" : "Validate & preview"} <ArrowRight size={14} /></button></form></section><section className="card section-card"><div className="section-head"><div><h2>Import sequence</h2><p>Three safe stages</p></div></div><div className="activity-list"><div className="activity-row"><div className="activity-icon">1</div><div><div className="activity-title">Employee roster</div><div className="activity-sub">Create department units in Settings first.</div></div></div><div className="activity-row"><div className="activity-icon !bg-amber-50 !text-amber-700">2</div><div><div className="activity-title">Historical allocations</div><div className="activity-sub">Match each row using employee_id and service_year.</div></div></div><div className="activity-row"><div className="activity-icon !bg-teal-50 !text-teal-700"><Check size={15} /></div><div><div className="activity-title">HR reconciliation</div><div className="activity-sub">Resolve invalid rows before cutover.</div></div></div></div></section></div>
    {preview && <section className="card table-card mt-4"><div className="table-toolbar"><div><strong className="text-xs text-slate-700">Dry-run reconciliation · {preview.fileName}</strong><div className="mt-1 text-[10px] text-slate-400">{preview.rowCount} rows · {preview.validRows} valid · {preview.invalidRows} need attention</div></div><div className="flex gap-2">{preview.status !== "COMMITTED" && <button className="button" disabled={working || preview.invalidRows > 0} onClick={() => void commit()}><CheckCircle2 size={14} /> Commit valid file</button>}<button className="button outline button-small" onClick={() => setPreview(null)}>Clear</button></div></div>{preview.committed && <div className="p-4 text-xs text-teal-700">Committed {preview.committed.created} records.</div>}{preview.type === "HISTORICAL_ALLOCATIONS" && <div className="flex flex-wrap gap-4 p-4 text-[10px] text-slate-500">Imported days <b className="text-slate-700">{Number(preview.importedDays ?? 0).toLocaleString()}</b> Used <b className="text-slate-700">{Number(preview.usedDays ?? 0).toLocaleString()}</b> Remaining <b className="text-slate-700">{Number(preview.remainingDays ?? 0).toLocaleString()}</b></div>}<div className="table-scroll max-h-[400px]"><table><thead><tr><th>Source row</th><th>Employee ID</th><th>Record summary</th><th>Validation</th></tr></thead><tbody>{(preview.rows ?? []).map((row: any) => <tr key={row.rowNumber}><td>{row.rowNumber}</td><td>{row.rowData.employee_id ?? <span className="text-slate-400">Auto-assigned</span>}</td><td className="max-w-72 truncate">{row.rowData.full_name ?? `Service year ${row.rowData.service_year}`} · {row.rowData.department ?? row.rowData.days ?? row.rowData.original_days ?? ""}</td><td>{row.errors?.length ? <span className="text-rose-700">{row.errors.join(" · ")}</span> : <span className="text-teal-700">Ready to import</span>}</td></tr>)}</tbody></table></div></section>}
  </>;
}

function ReportsView({ user, audit, notify }: { user: User; audit: any[]; notify: (message: string, error?: boolean) => void }) {
  const [downloading, setDownloading] = useState(false);
  async function exportLeave() {
    setDownloading(true);
    try { const file = await api<Blob>("/reports/leave.xlsx"); const href = URL.createObjectURL(file); const link = document.createElement("a"); link.href = href; link.download = "hayat-annual-leave-report.xlsx"; link.click(); URL.revokeObjectURL(href); }
    catch (error) { notify(error instanceof Error ? error.message : "Report export failed.", true); }
    finally { setDownloading(false); }
  }
  async function exportCredentials() {
    setDownloading(true);
    try { const file = await api<Blob>("/reports/credentials.xlsx"); const href = URL.createObjectURL(file); const link = document.createElement("a"); link.href = href; link.download = "hayat-professional-credentials-report.xlsx"; link.click(); window.setTimeout(() => URL.revokeObjectURL(href), 1000); }
    catch (error) { notify(error instanceof Error ? error.message : "Credential report export failed.", true); }
    finally { setDownloading(false); }
  }
  const isEmployee = user.role === "EMPLOYEE";
  const canViewAudit = isEmployee || user.role === "HR_ADMIN" || user.role === "ADMIN" || user.role === "SUPER_ADMIN";
  return <><Heading eyebrow={isEmployee ? "My records" : "Reporting & traceability"} title={isEmployee ? "My reports & activity" : "Reports & audit"} description={isEmployee ? "Download your personal annual leave and credential spreadsheets and review your own account activity." : "Export operational data in a reviewable format and inspect the change history."} action={<div className="flex gap-2"><button className="button" onClick={() => void exportLeave()} disabled={downloading}><ArrowDownToLine size={14} /> {isEmployee ? "My leave workbook" : "Leave workbook"}</button><button className="button secondary" onClick={() => void exportCredentials()} disabled={downloading}><FileBadge2 size={14} /> {isEmployee ? "My credentials" : "Credentials"}</button></div>} /><div className="grid dashboard-grid !mt-0"><article className="card section-card"><div className="section-head"><div><h2>{isEmployee ? "My annual leave report" : "Annual leave report"}</h2><p>{isEmployee ? "Personal spreadsheet export of your leave requests" : "Spreadsheet export · scoped by role"}</p></div><FileSpreadsheet size={19} className="text-teal-700" /></div><p className="text-[11px] leading-6 text-slate-500">Includes employee ID, name, department, Ethiopian date range, working days, current approval status and request reason.</p><button className="button secondary mt-3" onClick={() => void exportLeave()} disabled={downloading}>Download Excel report <ArrowDownToLine size={14} /></button></article><article className="card section-card"><div className="section-head"><div><h2>{isEmployee ? "My activity & audit trail" : "Audit trail"}</h2><p>{isEmployee ? "Your leave, credential and account events" : user.role === "DEPARTMENT_HEAD" ? "Department-head access excludes system audit logs" : "Recent HR and administrative events"}</p></div><ShieldCheck size={19} className="text-sky-700" /></div><p className="text-[11px] leading-6 text-slate-500">{isEmployee ? "Shows only events linked to your own employee profile, leave requests, credentials and login updates." : "Sensitive changes record the actor, action, entity, previous and new state, timestamp and reason where supplied."}</p></article></div>{canViewAudit && <section className="card table-card mt-4"><div className="table-toolbar"><strong className="text-xs text-slate-700">{isEmployee ? "My recent audit events" : "Recent audit events"}</strong><span className="text-[10px] text-slate-400">Latest 30</span></div><div className="table-scroll"><table><thead><tr><th>Action</th><th>Entity</th><th>Record</th><th>Reason</th><th>Time</th></tr></thead><tbody>{audit.map((event) => <tr key={event.id}><td className="font-semibold text-slate-700">{event.action.replaceAll("_", " ").toLowerCase()}</td><td>{event.entityType}</td><td className="font-mono text-[10px]">{event.entityId.slice(0, 12)}…</td><td className="max-w-52 truncate">{event.reason ?? "—"}</td><td>{new Date(event.createdAt).toLocaleString()}</td></tr>)}</tbody></table>{!audit.length && <Empty title="No recent audit events" text={isEmployee ? "Your leave, credential and account activity will appear here." : "Changes will appear here as the workspace is used."} />}</div></section>}</>;
}

function DepartmentsView({ notify }: { notify: (message: string, error?: boolean) => void }) {
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [departmentName, setDepartmentName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  async function loadDepartments() {
    try { setDepartments(await api<DepartmentOption[]>("/departments")); }
    catch (error) { notify(error instanceof Error ? error.message : "Could not load departments.", true); }
    finally { setLoading(false); }
  }
  useEffect(() => { void loadDepartments(); }, []);

  async function addDepartment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = departmentName.trim();
    if (name.length < 2) { notify("Enter a department name with at least two characters.", true); return; }
    setSaving(true);
    try {
      const created = await api<DepartmentOption>("/departments", { method: "POST", body: JSON.stringify({ name }) });
      setDepartments((items) => [...items, created].sort((a, b) => a.name.localeCompare(b.name)));
      setDepartmentName("");
      notify("Department added.");
    } catch (error) { notify(error instanceof Error ? error.message : "Could not add department.", true); }
    finally { setSaving(false); }
  }

  async function saveDepartment(id: string) {
    const name = editingName.trim();
    if (name.length < 2) { notify("Enter a department name with at least two characters.", true); return; }
    setSaving(true);
    try {
      const updated = await api<DepartmentOption>(`/departments/${id}`, { method: "PATCH", body: JSON.stringify({ name }) });
      setDepartments((items) => items.map((item) => item.id === id ? updated : item).sort((a, b) => a.name.localeCompare(b.name)));
      setEditingId(null);
      notify("Department name updated.");
    } catch (error) { notify(error instanceof Error ? error.message : "Could not update department.", true); }
    finally { setSaving(false); }
  }

  async function toggleDepartment(department: DepartmentOption) {
    setSaving(true);
    try {
      const updated = await api<DepartmentOption>(`/departments/${department.id}`, { method: "PATCH", body: JSON.stringify({ active: !department.active }) });
      setDepartments((items) => items.map((item) => item.id === updated.id ? updated : item));
      notify(`Department ${updated.active ? "activated" : "deactivated"}.`);
    } catch (error) { notify(error instanceof Error ? error.message : "Could not update department.", true); }
    finally { setSaving(false); }
  }

  const activeCount = departments.filter((department) => department.active).length;
  return <>
    <Heading eyebrow="Hospital organization" title="Departments" description="Create hospital units, rename existing departments, and control which units are available for new employee records." />
    <section className="card section-card department-admin-card">
      <div className="section-head"><div><h2>Department directory</h2><p>{activeCount} active · {departments.length - activeCount} inactive</p></div><Building2 size={18} className="text-sky-700" /></div>
      <form className="department-admin-add" onSubmit={addDepartment}>
        <label className="field">New department<input className="input" value={departmentName} onChange={(event) => setDepartmentName(event.target.value)} required minLength={2} maxLength={120} placeholder="e.g. Cardiology" /></label>
        <button className="button" type="submit" disabled={saving}>{saving ? "Saving…" : <><Plus size={14} /> Add department</>}</button>
      </form>
      {loading ? <div className="empty">Loading departments…</div> : departments.length ? <div className="department-admin-list">
        {departments.map((department) => <div className="department-admin-row" key={department.id}>
          <div className="department-admin-icon"><Stethoscope size={17} /></div>
          <div className="department-admin-main">
            {editingId === department.id ? <input className="input department-admin-edit" value={editingName} onChange={(event) => setEditingName(event.target.value)} maxLength={120} autoFocus aria-label={`Rename ${department.name}`} /> : <strong>{department.name}</strong>}
            <span>{department.active ? "Available for new employee records" : "Unavailable for new employee records"}</span>
          </div>
          <span className={`status ${department.active ? "active" : "suspended"}`}>{department.active ? "Active" : "Inactive"}</span>
          {editingId === department.id ? <div className="department-admin-actions">
            <button className="button button-small" type="button" disabled={saving} onClick={() => void saveDepartment(department.id)}><Check size={13} /> Save</button>
            <button className="button outline button-small" type="button" disabled={saving} onClick={() => setEditingId(null)}><X size={13} /> Cancel</button>
          </div> : <div className="department-admin-actions">
            <button className="button outline button-small" type="button" disabled={saving} onClick={() => { setEditingId(department.id); setEditingName(department.name); }}><Pencil size={13} /> Rename</button>
            <button className="button outline button-small" type="button" disabled={saving} onClick={() => void toggleDepartment(department)}>{department.active ? "Deactivate" : "Activate"}</button>
          </div>}
        </div>)}
      </div> : <Empty title="No departments found" text="Add the first hospital unit to begin assigning employees." />}
    </section>
  </>;
}

function SettingsView({ data, notify, onRefresh }: { data: any; notify: (message: string, error?: boolean) => void; onRefresh: () => void }) {
  const [policy, setPolicy] = useState<any>(data?.policy ?? null);
  const [holidays, setHolidays] = useState<any[]>(data?.holidays ?? []);
  const [departments, setDepartments] = useState<any[]>([]);
  useEffect(() => { if (!data?.policy) return; setPolicy(data.policy); setHolidays(data.holidays ?? []); api<any[]>("/settings/departments").then(setDepartments).catch(() => undefined); }, [data]);
  const [saving, setSaving] = useState(false);
  async function savePolicy() {
    setSaving(true);
    try { const updated = await api("/settings/leave-policy", { method: "PUT", body: JSON.stringify({ entitlementSchedule: "PROGRESSIVE_16_17_18", expirationYears: 2, weeklyRestDays: policy.weeklyRestDays, approvalStages: policy.approvalStages }) }); setPolicy(updated); notify("Leave policy saved."); onRefresh(); }
    catch (error) { notify(error instanceof Error ? error.message : "Could not save policy.", true); }
    finally { setSaving(false); }
  }
  function toggleList(field: "weeklyRestDays" | "approvalStages", value: any) { setPolicy((previous: any) => { const list = previous[field] as any[]; return { ...previous, [field]: list.includes(value) ? list.filter((item) => item !== value) : [...list, value] }; }); }
  async function addHoliday(event: FormEvent<HTMLFormElement>) { event.preventDefault(); const form = new FormData(event.currentTarget); try { const holiday = await api("/settings/holidays", { method: "POST", body: JSON.stringify({ name: form.get("name"), dateEt: setEthiopianFormDate(form, "dateEt", true) }) }); setHolidays((items) => [...items, holiday]); event.currentTarget.reset(); notify("Holiday added."); } catch (error) { notify(error instanceof Error ? error.message : "Could not add holiday.", true); } }
  if (!policy) return <div className="empty">Loading settings…</div>;
  return <><Heading eyebrow="Hospital policy" title="Settings" description="The annual leave algorithm follows the approved service-anniversary and two-year bucket rules. Weekly rest days and approval stages remain configurable." /><div className="grid dashboard-grid !mt-0"><section className="card section-card"><div className="section-head"><div><h2>Annual leave policy</h2><p>Changes are audit-logged and apply to new accruals and requests.</p></div><Settings2 size={18} className="text-sky-700" /></div><div className="policy-grid"><div className="field"><span>Annual entitlement</span><div className="field-hint">16 days after the first completed service year; add 1 day for every 2 completed service years.</div></div><div className="field"><span>Carry-over and expiry</span><div className="field-hint">Use the current and preceding entitlement buckets only. Each bucket expires after 2 Ethiopian years.</div></div><div className="field"><span>Weekly rest days</span><div className="pill-row">{[[0,"Sunday"],[1,"Monday"],[2,"Tuesday"],[3,"Wednesday"],[4,"Thursday"],[5,"Friday"],[6,"Saturday"]].map(([day,name]: any) => <button key={day} className={`tag ${policy.weeklyRestDays.includes(day) ? "selected" : ""}`} onClick={() => toggleList("weeklyRestDays", day)}>{name}</button>)}</div></div><div className="field"><span>Approval stages</span><div className="pill-row">{[["DEPARTMENT","Department"],["HR","HR"],["FINAL","Final"]].map(([stage,name]: any) => <button key={stage} className={`tag ${policy.approvalStages.includes(stage) ? "selected" : ""}`} onClick={() => toggleList("approvalStages", stage)}>{name}</button>)}</div></div></div><div className="notice mt-4">Annual leave accrues on each employee’s Ethiopian hire anniversary. The system grants 16 days after the first completed service year, adds one day every two completed years, uses FIFO, and expires each bucket after two Ethiopian years.</div><button className="button mt-4" onClick={() => void savePolicy()} disabled={saving}>{saving ? "Saving…" : "Save policy"} <Check size={14} /></button></section><section className="card section-card"><div className="section-head"><div><h2>Departments</h2><p>Units currently available for employee assignment</p></div><Building2 size={18} className="text-teal-700" /></div>{departments.length ? <div className="activity-list">{departments.map((department) => <div className="activity-row" key={department.id}><div className="activity-icon"><Stethoscope size={15} /></div><div><div className="activity-title">{department.name}</div><div className="activity-sub">{department.active ? "Available for new employees" : "Inactive"}</div></div><span className={`status ${department.active ? "active" : "suspended"}`}>{department.active ? "Active" : "Inactive"}</span></div>)}</div> : <Empty title="Department list is ready" text="Seed the confirmed hospital departments before importing employees." />}</section></div><section className="card section-card mt-4"><div className="section-head"><div><h2>Hospital holidays</h2><p>Holiday dates are entered in Ethiopian calendar format and excluded from working-day calculations.</p></div><CalendarDays size={18} className="text-amber-700" /></div><form className="grid grid-cols-1 items-start gap-4 md:grid-cols-[minmax(200px,1fr)_minmax(320px,1.3fr)_auto]" onSubmit={addHoliday}><Field label="Holiday name"><input className="input" name="name" required minLength={2} placeholder="e.g. Enkutatash" /><span className="field-hint">Official holiday name excluded from leave days.</span></Field><Field label="Holiday date · E.C."><EthiopianDateInputs name="dateEt" required layout="inline" /><span className="field-hint">Enter the day, Ethiopian month, and year separately.</span></Field><div className="field"><span className="invisible" aria-hidden="true">Add holiday</span><button className="button w-full md:w-auto" type="submit"><Plus size={14} /> Add holiday</button></div></form>{holidays.length > 0 && <div className="mt-4 table-scroll"><table><thead><tr><th>Holiday</th><th>Date</th><th>Active</th><th></th></tr></thead><tbody>{holidays.filter((holiday) => holiday.active).map((holiday) => <tr key={holiday.id}><td>{holiday.name}</td><td>{etDate(holiday.etYear,holiday.etMonth,holiday.etDay)}</td><td><span className="status active">Active</span></td><td><button className="button outline button-small" onClick={async () => { try { await api(`/settings/holidays/${holiday.id}`, { method: "DELETE" }); setHolidays((list) => list.filter((item) => item.id !== holiday.id)); notify("Holiday deactivated."); } catch (error) { notify(error instanceof Error ? error.message : "Could not deactivate holiday.", true); } }}>Remove</button></td></tr>)}</tbody></table></div>}</section></>;
}

function EmployeeForm({ onCancel, onSave }: { onCancel: () => void; onSave: (values: Record<string, unknown>) => Promise<void> }) {
  const [departments, setDepartments] = useState<any[]>([]); const [saving, setSaving] = useState(false);
  useEffect(() => { api<any[]>("/departments").then(setDepartments).catch(() => undefined); }, []);
  async function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setSaving(true); const form = new FormData(event.currentTarget); try { setEthiopianFormDate(form, "employmentDateEt", true); await onSave(Object.fromEntries(form)); } catch (error) { window.dispatchEvent(new CustomEvent("hayat:toast", { detail: error instanceof Error ? error.message : "Could not add employee." })); } finally { setSaving(false); } }
  return <form onSubmit={submit}><div className="form-grid"><Field label="Employee ID" full><input className="input" value="Auto-assigned on save (HH/EMP/…)" disabled /><span className="field-hint">IDs are generated sequentially by the system and cannot be changed.</span></Field><Field label="Full name"><input className="input" name="fullName" required minLength={2} maxLength={180} /></Field><Field label="Gender"><select className="select" name="gender" required><option value="">Select</option><option>Female</option><option>Male</option><option>Other</option></select></Field><Field label="Employment date · E.C."><EthiopianDateInputs name="employmentDateEt" required /><span className="field-hint">Past dates are accepted for paper-era staff. Future employment dates are not allowed.</span></Field><Field label="Department"><select className="select !h-9 !min-h-0 !w-56 !px-3 !py-1.5 !text-sm" name="departmentId" required><option value="">Select department</option>{departments.filter((item) => item.active).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field><Field label="Profession"><input className="input" name="profession" required minLength={2} maxLength={120} /></Field><Field label="Education (optional)"><input className="input" name="education" maxLength={160} /></Field><Field label="Specialization (optional)"><input className="input" name="specialization" maxLength={160} /></Field><Field label="Phone (optional)"><input className="input" name="telephone" maxLength={40} /></Field></div><div className="form-actions"><button className="button outline" type="button" onClick={onCancel}>Cancel</button><button className="button" disabled={saving}>{saving ? "Saving…" : "Create employee"}</button></div></form>;
}

function EmployeeEditForm({ employee, onCancel, onSave }: { employee: Employee; onCancel: () => void; onSave: (values: Record<string, unknown>) => Promise<void> }) {
  const [departments, setDepartments] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);
  useEffect(() => { api<any[]>("/departments").then(setDepartments).catch(() => undefined); }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true);
    const form = new FormData(event.currentTarget);
    const values = Object.fromEntries(form);
    try { await onSave(values); }
    catch (error) { window.dispatchEvent(new CustomEvent("hayat:toast", { detail: error instanceof Error ? error.message : "Could not update employee." })); }
    finally { setSaving(false); }
  }
  return <form onSubmit={submit}><div className="form-grid"><Field label="Employee ID"><input className="input" value={employee.employeeId} disabled /><span className="field-hint">Employee IDs are fixed after creation.</span></Field><Field label="Full name"><input className="input" name="fullName" defaultValue={employee.fullName} required minLength={2} maxLength={180} /></Field><Field label="Gender"><select className="select" name="gender" defaultValue={employee.gender} required><option>Female</option><option>Male</option><option>Other</option></select></Field><Field label="Department"><select className="select" name="departmentId" defaultValue={employee.departmentId} required>{departments.filter((item) => item.active || item.id === employee.departmentId).map((item) => <option key={item.id} value={item.id}>{item.name}{!item.active ? " · Inactive" : ""}</option>)}</select></Field><Field label="Profession"><input className="input" name="profession" defaultValue={employee.profession} required minLength={2} maxLength={120} /></Field><Field label="Employment status"><select className="select" name="employmentStatus" defaultValue={employee.employmentStatus} required><option value="ACTIVE">Active</option><option value="ON_LEAVE">On leave</option><option value="SUSPENDED">Suspended</option><option value="TERMINATED">Terminated</option></select></Field><Field label="Education"><input className="input" name="education" defaultValue={employee.education ?? ""} maxLength={160} /></Field><Field label="Specialization"><input className="input" name="specialization" defaultValue={employee.specialization ?? ""} maxLength={160} /></Field><Field label="Phone"><input className="input" name="telephone" defaultValue={employee.telephone ?? ""} maxLength={40} /></Field></div><div className="form-actions"><button className="button outline" type="button" onClick={onCancel}>Cancel</button><button className="button" disabled={saving}>{saving ? "Saving…" : "Save employee record"}</button></div></form>;
}

function LeaveForm({ user, employees, onCancel, onSave }: { user: User; employees: Employee[]; onCancel: () => void; onSave: (values: Record<string, unknown>) => Promise<void> }) {
  const [employeeId, setEmployeeId] = useState("");
  const [saving, setSaving] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState<{ requestedDays: number; sufficient: boolean; uncoveredDays: number; allocations: Array<{ allocationId: string; serviceYear: number; etEntitlementYear: number; expiresEtYear: number; expiresEtMonth: number; expiresEtDay: number; days: number }> } | null>(null);
  async function runPreview(formElement: HTMLFormElement) {
    setPreviewing(true);
    try {
      const form = new FormData(formElement);
      if (user.role !== "EMPLOYEE" && !String(form.get("employeeId") ?? "")) throw new Error("Select an employee first.");
      const startDateEt = setEthiopianFormDate(form, "startDateEt", true);
      const returnDateEt = setEthiopianFormDate(form, "returnDateEt", true);
      const reason = String(form.get("reason") ?? "").trim() || "Leave preview";
      const result = await api<typeof preview>("/leave/preview", { method: "POST", body: JSON.stringify({ ...(user.role !== "EMPLOYEE" ? { employeeId: String(form.get("employeeId")) } : {}), startDateEt, returnDateEt, reason }) });
      setPreview(result);
    } catch (error) {
      setPreview(null);
      window.dispatchEvent(new CustomEvent("hayat:toast", { detail: error instanceof Error ? error.message : "Could not preview leave balance." }));
    } finally {
      setPreviewing(false);
    }
  }
  async function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setSaving(true); const form = new FormData(event.currentTarget); try { if (user.role !== "EMPLOYEE" && !String(form.get("employeeId") ?? "")) throw new Error("Search for and select an employee before submitting."); setEthiopianFormDate(form, "startDateEt", true); setEthiopianFormDate(form, "returnDateEt", true); await onSave(Object.fromEntries(form)); } catch (error) { window.dispatchEvent(new CustomEvent("hayat:toast", { detail: error instanceof Error ? error.message : "Could not submit leave request." })); } finally { setSaving(false); } }
  return <form onSubmit={submit}><div className="form-grid">{user.role !== "EMPLOYEE" && <div className="field full"><span>Employee</span><EmployeeSearchSelect employees={employees} value={employeeId} onChange={setEmployeeId} name="employeeId" label="Search leave request employee" required /><span className="field-hint">Search by employee ID, name, department, profession or other profile details.</span></div>}<Field label="First day of leave · E.C."><EthiopianDateInputs name="startDateEt" required /><span className="field-hint">Leave cannot start in the past; use day, month, and Ethiopian year.</span></Field><Field label="First day back at work · E.C."><EthiopianDateInputs name="returnDateEt" required /><span className="field-hint">This date must be after the first day of leave.</span></Field><Field label="Reason" full><textarea className="textarea" name="reason" minLength={4} maxLength={1000} required placeholder="Add a short reason for your leave request." /></Field></div>{preview && <div className="notice mt-3"><div className="font-bold text-slate-700">Calculated working days: {preview.requestedDays.toLocaleString()} day(s)</div>{!preview.sufficient && <div className="mt-1 text-rose-700">Insufficient balance: short by {preview.uncoveredDays.toLocaleString()} day(s).</div>}{preview.allocations.length > 0 && <div className="mt-1.5 space-y-0.5 text-[11px] text-slate-600"><div>FIFO allocations to be reserved:</div>{preview.allocations.map((item) => <div key={item.allocationId}>• Service year {item.serviceYear} ({item.etEntitlementYear} E.C.): <strong>{item.days.toLocaleString()}</strong> day(s) · expires {etDate(item.expiresEtYear, item.expiresEtMonth, item.expiresEtDay)}</div>)}</div>}</div>}<p className="field-hint mt-3">Working days are calculated using active rest days and configured hospital holidays. Eligible balance is reserved at submission.</p><div className="form-actions"><button className="button outline" type="button" onClick={onCancel}>Cancel</button><button className="button secondary" type="button" disabled={previewing} onClick={(event) => { const formEl = event.currentTarget.form; if (formEl) void runPreview(formEl); }}>{previewing ? "Calculating…" : "Preview days & FIFO"}</button><button className="button" disabled={saving}>{saving ? "Submitting…" : "Submit request"}</button></div></form>;
}

function AdjustmentForm({ onCancel, onSave }: { onCancel: () => void; onSave: (values: Record<string, unknown>) => Promise<void> }) {
  const [saving, setSaving] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setSaving(true); const form = new FormData(event.currentTarget); try { await onSave({ amountDays: Number(form.get("amountDays")), reason: form.get("reason") }); } catch (error) { window.dispatchEvent(new CustomEvent("hayat:toast", { detail: error instanceof Error ? error.message : "Could not adjust leave balance." })); } finally { setSaving(false); } }
  return <form onSubmit={submit}><div className="form-grid"><Field label="Adjustment in days"><input className="input" name="amountDays" type="number" step="1" min="-365" max="365" required placeholder="5 or -2" /><span className="field-hint">Positive adds days; negative subtracts. Existing reservations must remain covered.</span></Field><Field label="Reason" full><textarea className="textarea" name="reason" minLength={4} maxLength={1000} required placeholder="Record the HR-approved reason for this correction." /></Field></div><div className="form-actions"><button className="button outline" type="button" onClick={onCancel}>Cancel</button><button className="button" disabled={saving}>{saving ? "Saving…" : "Save adjustment"}</button></div></form>;
}

function EthiopianDateInputs({ name, required, layout = "stacked" }: { name: string; required?: boolean; layout?: "stacked" | "inline" }) {
  const [month, setMonth] = useState("");
  const [year, setYear] = useState("");
  const maxDay = month === "13" ? (year && (Number(year) + 1) % 4 !== 0 ? 5 : 6) : 30;
  return <div className={`et-date-parts${layout === "inline" ? " et-date-parts-inline" : ""}`} role="group" aria-label="Enter day, month, and Ethiopian year">
    <div className="et-date-part"><span className="et-date-part-label">Day</span><input className="input" name={`${name}Day`} type="number" min="1" max={maxDay} step="1" inputMode="numeric" placeholder="DD" required={required} aria-label="Day" /></div>
    <div className="et-date-part"><span className="et-date-part-label">Month</span><select className="select" name={`${name}Month`} value={month} onChange={(event) => setMonth(event.target.value)} required={required} aria-label="Month"><option value="">Select</option>{ETHIOPIAN_MONTH_NAMES.map((monthName, index) => <option key={monthName} value={index + 1}>{index + 1} · {monthName}</option>)}</select></div>
    <div className="et-date-part"><span className="et-date-part-label">Year · E.C.</span><input className="input" name={`${name}Year`} type="number" min="1" max="9999" step="1" inputMode="numeric" placeholder="YYYY" value={year} onChange={(event) => setYear(event.target.value)} required={required} aria-label="Ethiopian year" /></div>
  </div>;
}
function Field({ label, full, children }: { label: string; full?: boolean; children: ReactNode }) { return <label className={`field ${full ? "full" : ""}`}>{label}{children}</label>; }
function Empty({ title, text }: { title: string; text: string }) { return <div className="empty"><strong>{title}</strong>{text}</div>; }
function ToastMessage({ toast, onDismiss }: { toast: NonNullable<Toast>; onDismiss: () => void }) {
  return <div className={`toast ${toast.error ? "error" : "success"}`} role={toast.error ? "alert" : "status"} aria-live={toast.error ? "assertive" : "polite"}>
    <span className="toast-indicator" aria-hidden="true" />
    <span className="toast-message">{toast.message}</span>
    <button className="toast-close" type="button" onClick={onDismiss} aria-label="Dismiss notification"><X size={16} /></button>
  </div>;
}

function PasswordResetsView({ requests, loading, notify, onRefresh }: { requests: any[]; loading: boolean; notify: (message: string, error?: boolean) => void; onRefresh: () => void }) {
  const [processing, setProcessing] = useState<string | null>(null);
  const [generatedPasswords, setGeneratedPasswords] = useState<Record<string, string>>({});

  async function reviewRequest(id: string, status: "APPROVED" | "REJECTED", remarks?: string) {
    setProcessing(id);
    try {
      await api(`/password-resets/${id}/review`, { method: "PATCH", body: JSON.stringify({ status, remarks }) });
      notify(`Request ${status.toLowerCase()}.`);
      onRefresh();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Failed to review request.", true);
    } finally {
      setProcessing(null);
    }
  }

  async function generatePassword(id: string) {
    setProcessing(id);
    try {
      const result = await api<{ temporaryPassword: string }>(`/password-resets/${id}/generate-password`, { method: "POST" });
      setGeneratedPasswords((prev) => ({ ...prev, [id]: result.temporaryPassword }));
      notify("Password generated. Copy and send to the employee.");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Failed to generate password.", true);
    } finally {
      setProcessing(null);
    }
  }

  async function markSent(id: string) {
    setProcessing(id);
    try {
      await api(`/password-resets/${id}/mark-sent`, { method: "PATCH" });
      notify("Request marked as completed.");
      onRefresh();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Failed to mark as sent.", true);
    } finally {
      setProcessing(null);
    }
  }

  function copyPassword(id: string) {
    const password = generatedPasswords[id];
    if (password) {
      navigator.clipboard.writeText(password);
      notify("Password copied to clipboard.");
    }
  }

  const pending = requests.filter((r) => r.status === "PENDING");
  const approved = requests.filter((r) => r.status === "APPROVED");
  const completed = requests.filter((r) => r.status === "COMPLETED" || r.status === "REJECTED");

  return (
    <div className="grid gap-5">
      <div className="card section-card">
        <div className="section-head">
          <div>
            <h2>Password reset requests</h2>
            <p>Review employee password reset requests and generate temporary passwords.</p>
          </div>
          <button className="button outline button-small" onClick={onRefresh} disabled={loading}>
            {loading ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
            Refresh
          </button>
        </div>

        {requests.length === 0 ? (
          <Empty title="No reset requests" text="Employees can submit password reset requests from the login screen." />
        ) : (
          <div className="grid gap-4">
            {pending.length > 0 && (
              <div>
                <h3 className="text-sm font-bold text-slate-700 mb-2">Pending requests ({pending.length})</h3>
                <div className="card !p-0 overflow-hidden">
                  <table>
                    <thead>
                      <tr>
                        <th>Employee</th>
                        <th>Contact method</th>
                        <th>Contact address</th>
                        <th>Submitted</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pending.map((request) => (
                        <tr key={request.id}>
                          <td>
                            <div className="person-cell">
                              <div className="mini-avatar">{initials(request.employeeName)}</div>
                              <div>
                                <div className="font-bold">{request.employeeName}</div>
                                <div className="text-xs text-slate-500">{request.employeeId}</div>
                              </div>
                            </div>
                          </td>
                          <td>{request.contactMethod}</td>
                          <td className="text-slate-600">{request.contactAddress}</td>
                          <td>{shortDate(request.createdAt)}</td>
                          <td>
                            <div className="flex gap-2">
                              <button
                                className="button button-small"
                                onClick={() => reviewRequest(request.id, "APPROVED")}
                                disabled={processing === request.id}
                              >
                                {processing === request.id ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                                Approve
                              </button>
                              <button
                                className="button outline button-small"
                                onClick={() => reviewRequest(request.id, "REJECTED")}
                                disabled={processing === request.id}
                              >
                                Reject
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {approved.length > 0 && (
              <div>
                <h3 className="text-sm font-bold text-slate-700 mb-2">Approved — Generate password ({approved.length})</h3>
                <div className="card !p-0 overflow-hidden">
                  <table>
                    <thead>
                      <tr>
                        <th>Employee</th>
                        <th>Contact method</th>
                        <th>Contact address</th>
                        <th>Approved</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {approved.map((request) => {
                        const password = generatedPasswords[request.id];
                        return (
                          <tr key={request.id}>
                            <td>
                              <div className="person-cell">
                                <div className="mini-avatar">{initials(request.employeeName)}</div>
                                <div>
                                  <div className="font-bold">{request.employeeName}</div>
                                  <div className="text-xs text-slate-500">{request.employeeId}</div>
                                </div>
                              </div>
                            </td>
                            <td>{request.contactMethod}</td>
                            <td className="text-slate-600">{request.contactAddress}</td>
                            <td>{shortDate(request.reviewedAt)}</td>
                            <td>
                              <div className="flex gap-2">
                                {!password ? (
                                  <button
                                    className="button button-small"
                                    onClick={() => generatePassword(request.id)}
                                    disabled={processing === request.id}
                                  >
                                    {processing === request.id ? <Loader2 size={12} className="animate-spin" /> : <KeyRound size={12} />}
                                    Generate
                                  </button>
                                ) : (
                                  <>
                                    <button
                                      className="button button-small"
                                      onClick={() => copyPassword(request.id)}
                                    >
                                      <ClipboardList size={12} />
                                      Copy
                                    </button>
                                    <button
                                      className="button outline button-small"
                                      onClick={() => markSent(request.id)}
                                      disabled={processing === request.id}
                                    >
                                      {processing === request.id ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle2 size={12} />}
                                      Mark sent
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {completed.length > 0 && (
              <div>
                <h3 className="text-sm font-bold text-slate-700 mb-2">Completed / Rejected ({completed.length})</h3>
                <div className="card !p-0 overflow-hidden">
                  <table>
                    <thead>
                      <tr>
                        <th>Employee</th>
                        <th>Status</th>
                        <th>Contact method</th>
                        <th>Completed</th>
                      </tr>
                    </thead>
                    <tbody>
                      {completed.map((request) => (
                        <tr key={request.id}>
                          <td>
                            <div className="person-cell">
                              <div className="mini-avatar">{initials(request.employeeName)}</div>
                              <div>
                                <div className="font-bold">{request.employeeName}</div>
                                <div className="text-xs text-slate-500">{request.employeeId}</div>
                              </div>
                            </div>
                          </td>
                          <td><span className={`status ${statusClass(request.status)}`}>{request.status}</span></td>
                          <td>{request.contactMethod}</td>
                          <td>{shortDate(request.reviewedAt || request.sentAt || request.createdAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
