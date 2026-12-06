import { ReactNode, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Bell, BarChart3, Bot, Calendar, Check, ChevronDown, Cloud, CreditCard, Globe, Home, Languages, Leaf, LogOut, MapPin, MessageCircle, Package, Sprout, Settings, Star, SunMedium, MoonStar, Tag, Tractor, Users, Wallet, User, Menu, X, Wifi, WifiOff, ShoppingBag, Phone, IndianRupee, Search } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useTheme } from "@/contexts/ThemeContext";
import { LANGUAGES, useLanguage } from "@/contexts/LanguageContext";
import { useNotifications } from "@/contexts/NotificationsContext";
import { useSocket } from "@/contexts/SocketContext";
import { NotificationDropdown } from "@/components/dashboard/NotificationDropdown";
import { AgriSakhiWidget } from "@/components/assistant/AgriSakhiWidget";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

interface DashboardLayoutProps {
  children: ReactNode;
  role: "farmer" | "worker" | "admin" | "owner";
}

const navKeyMap: Record<string, string> = {
  Dashboard: "dashboard",
  Equipment: "equipment",
  Seeds: "seeds",
  Fertilizer: "fertilizer",
  "My Rentals": "myRentals",
  Workers: "workers",
  Bookings: "bookings",
  Payments: "payments",
  Chat: "chat",
  Weather: "weather",
  "GPS Map": "gpsMap",
  Notifications: "notifications",
  "My Listings": "myListings",
  "Sell Products": "sellProducts",
  "Rented Out": "rentedOut",
  Earnings: "earnings",
  Users: "users",
  Analytics: "analytics",
  Settings: "settings",
  "My Jobs": "myJobs",
  Reviews: "reviews",
  "EMI / Loans": "emi",
  Search: "search",
  "AI Assistant": "aiAssistant",
  Offers: "offers",
};

const roleNavItems = {
  farmer: [
    { icon: Home, label: "Dashboard", path: "/dashboard/farmer" },
    { icon: Search, label: "Search", path: "/dashboard/farmer/search" },
    { icon: MapPin, label: "GPS Map", path: "/dashboard/farmer/map" },
    { icon: Tractor, label: "Equipment", path: "/dashboard/farmer/equipment" },
    { icon: Sprout, label: "Seeds", path: "/dashboard/farmer/seeds" },
    { icon: Leaf, label: "Fertilizer", path: "/dashboard/farmer/fertilizers" },
    { icon: Package, label: "My Rentals", path: "/dashboard/farmer/rentals" },
    { icon: Users, label: "Workers", path: "/dashboard/farmer/workers" },
    { icon: Calendar, label: "Bookings", path: "/dashboard/farmer/bookings" },
    { icon: Tag, label: "Offers", path: "/dashboard/farmer/offers" },
    { icon: CreditCard, label: "Payments", path: "/dashboard/farmer/payments" },
    { icon: IndianRupee, label: "EMI / Loans", path: "/dashboard/farmer/emi" },
    { icon: MessageCircle, label: "Chat", path: "/dashboard/farmer/chat" },
    { icon: Cloud, label: "Weather", path: "/dashboard/farmer/weather" },
    { icon: Bot, label: "AI Assistant", path: "/dashboard/farmer/ai" },
    { icon: Bell, label: "Notifications", path: "/dashboard/farmer/notifications" },
    { icon: Settings, label: "Settings", path: "/dashboard/farmer/settings" },
  ],
  owner: [
    { icon: Home, label: "Dashboard", path: "/dashboard/owner" },
    { icon: MapPin, label: "GPS Map", path: "/dashboard/owner/map" },
    { icon: Tractor, label: "My Listings", path: "/dashboard/owner/listings" },
    { icon: ShoppingBag, label: "Sell Products", path: "/dashboard/owner/sell-products" },
    { icon: Package, label: "Rented Out", path: "/dashboard/owner/rentals" },
    { icon: Wallet, label: "Earnings", path: "/dashboard/owner/earnings" },
    { icon: Cloud, label: "Weather", path: "/dashboard/owner/weather" },
    { icon: Bot, label: "AI Assistant", path: "/dashboard/owner/ai" },
    { icon: MessageCircle, label: "Chat", path: "/dashboard/owner/chat" },
    { icon: Bell, label: "Notifications", path: "/dashboard/owner/notifications" },
    { icon: Settings, label: "Settings", path: "/dashboard/owner/settings" },
  ],
  worker: [
    { icon: Home, label: "Dashboard", path: "/dashboard/worker" },
    { icon: MapPin, label: "GPS Map", path: "/dashboard/worker/map" },
    { icon: Calendar, label: "My Jobs", path: "/dashboard/worker/jobs" },
    { icon: Star, label: "Reviews", path: "/dashboard/worker/reviews" },
    { icon: CreditCard, label: "Earnings", path: "/dashboard/worker/earnings" },
    { icon: Cloud, label: "Weather", path: "/dashboard/worker/weather" },
    { icon: Bot, label: "AI Assistant", path: "/dashboard/worker/ai" },
    { icon: MessageCircle, label: "Chat", path: "/dashboard/worker/chat" },
    { icon: Bell, label: "Notifications", path: "/dashboard/worker/notifications" },
    { icon: Settings, label: "Settings", path: "/dashboard/worker/settings" },
  ],
  admin: [
    { icon: Home, label: "Dashboard", path: "/dashboard/admin" },
    { icon: MapPin, label: "GPS Map", path: "/dashboard/admin/map" },
    { icon: Users, label: "Users", path: "/dashboard/admin/users" },
    { icon: Tractor, label: "Equipment", path: "/dashboard/admin/equipment" },
    { icon: Users, label: "Workers", path: "/dashboard/admin/workers" },
    { icon: Calendar, label: "Bookings", path: "/dashboard/admin/bookings" },
    { icon: BarChart3, label: "Analytics", path: "/dashboard/admin/analytics" },
    { icon: CreditCard, label: "Payments", path: "/dashboard/admin/payments" },
    { icon: Tag, label: "Offers", path: "/dashboard/admin/offers" },
    { icon: IndianRupee, label: "EMI / Loans", path: "/dashboard/admin/emi" },
    { icon: Cloud, label: "Weather", path: "/dashboard/admin/weather" },
    { icon: Bot, label: "AI Assistant", path: "/dashboard/admin/ai" },
    { icon: Bell, label: "Notifications", path: "/dashboard/admin/notifications" },
    { icon: Settings, label: "Settings", path: "/dashboard/admin/settings" },
  ],
};

const DashboardLayout = ({ children, role }: DashboardLayoutProps) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { theme, toggle } = useTheme();
  const { lang, setLang, t } = useLanguage();
  const { unreadCount } = useNotifications();
  const { isConnected } = useSocket();
  const [mobileOpen, setMobileOpen] = useState(false);
  const items = roleNavItems[role];

  const resolvedUserName = user?.name || "User";
  const resolvedUserEmail = user?.email || "";
  const resolvedUserAvatar = user?.avatar || "";
  const notificationsPath = role === "owner" ? "/dashboard/owner/notifications" : role === "worker" ? "/dashboard/worker/notifications" : role === "admin" ? "/dashboard/admin/notifications" : "/dashboard/farmer/notifications";
  const currentLanguage = LANGUAGES.find((l) => l.code === lang) || LANGUAGES[0];

  const handleLogout = async () => { await logout(); navigate("/login"); };

  const navLinks = (
    <nav className="space-y-1">
      {items.map((item) => {
        const active = location.pathname === item.path || location.pathname.startsWith(`${item.path}/`);
        const isBell = item.icon === Bell;
        return (
          <Link
            key={item.path}
            to={item.path}
            onClick={() => setMobileOpen(false)}
            className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
              active
                ? "bg-sidebar-accent text-sidebar-primary"
                : "text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
            }`}
          >
            <item.icon className="h-4 w-4 shrink-0" />
            <span className="flex-1">{t(`dashboardNav.${navKeyMap[item.label] || item.label.toLowerCase().replace(/\s+/g, "")}`)}</span>
            {isBell && unreadCount > 0 && (
              <span className="ml-auto bg-red-500 text-white text-[10px] font-bold rounded-full w-5 h-5 flex items-center justify-center">
                {unreadCount > 99 ? "99+" : unreadCount}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );

  const sidebarContent = (
    <>
      <div className="border-b border-sidebar-border px-5 py-4 flex items-center justify-between">
        <Link to="/" className="flex items-center gap-2 min-w-0">
          <Leaf className="h-6 w-6 text-sidebar-primary shrink-0" />
          <span className="text-lg font-bold text-sidebar-foreground truncate">AgroLink</span>
        </Link>
        <div className="flex items-center gap-2 shrink-0">
          {isConnected ? (
            <span title={t("app.layout.connected")}><Wifi className="h-3.5 w-3.5 text-emerald-500" aria-label={t("app.layout.connected")} /></span>
          ) : (
            <span title={t("app.layout.disconnected")}><WifiOff className="h-3.5 w-3.5 text-muted-foreground" aria-label={t("app.layout.disconnected")} /></span>
          )}
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="lg:hidden rounded-md p-1 text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground"
            aria-label="Close menu"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>
      <nav className="flex-1 min-h-0 overflow-y-auto px-3 py-3">{navLinks}</nav>
      <div className="shrink-0 border-t border-sidebar-border p-3">
        <div className="flex items-center gap-3 rounded-lg px-3 py-2">
          <div className="w-8 h-8 overflow-hidden rounded-full bg-sidebar-primary/20 flex items-center justify-center text-sidebar-primary font-bold text-sm">
            {resolvedUserAvatar.startsWith("data:") || resolvedUserAvatar.startsWith("http") ? <img src={resolvedUserAvatar} alt={resolvedUserName} className="h-full w-full object-cover" /> : resolvedUserName.charAt(0).toUpperCase()}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-medium text-sidebar-foreground truncate">{resolvedUserName}</p>
            <p className="text-[10px] text-sidebar-foreground/50 truncate">{resolvedUserEmail}</p>
          </div>
        </div>
        <div className="flex gap-2 mt-2 px-3">
          <button onClick={toggle} className="text-sidebar-foreground/50 hover:text-sidebar-foreground transition-colors" title={t("app.settings.darkMode")} aria-label={t("app.settings.darkMode")}>
            {theme === "dark" ? <SunMedium className="h-4 w-4" /> : <MoonStar className="h-4 w-4" />}
          </button>
          {/* Language Switcher moved to top bar */}
          <button onClick={handleLogout} className="ml-auto text-sidebar-foreground/50 hover:text-destructive transition-colors" title={t("app.layout.logout")} aria-label={t("app.layout.logout")}>
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </>
  );

  return (
    <div className="h-dvh w-full overflow-hidden bg-background flex">
      {/* Desktop sidebar: locked to full viewport height, never moves on page scroll */}
      <aside className="hidden lg:flex h-full w-64 shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground">
        {sidebarContent}
      </aside>

      {/* Mobile sidebar drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 h-full w-64 max-w-[85vw] flex flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main content column */}
      <div className="flex flex-1 min-w-0 h-full flex-col overflow-hidden">
        {/* Top bar: permanently pinned at the top of the main content area */}
        <header className="shrink-0 z-30 border-b border-border bg-background/95 backdrop-blur-sm px-3 sm:px-4 lg:px-6 py-3 flex items-center justify-between gap-2 sm:gap-4">
          <button
            className="lg:hidden text-foreground p-1 -ml-1 shrink-0"
            onClick={() => setMobileOpen(true)}
            aria-label={t("app.layout.menu")}
          >
            <Menu className="h-5 w-5" />
          </button>
          <h1 className="text-sm sm:text-base font-semibold text-foreground capitalize truncate min-w-0">
            {t(`dashboardTitles.${role}`)}
          </h1>
          <div className="flex items-center gap-1 sm:gap-2 ml-auto shrink-0">
            <Popover>
              <PopoverTrigger asChild>
                <button className="flex items-center gap-1.5 px-3 py-1.5 rounded-md hover:bg-muted transition-colors text-sm font-medium text-muted-foreground" title={t("dashboard.changeLanguage")}>
                  <Globe className="h-4 w-4" />
                  <span className="hidden sm:inline-block">{currentLanguage.label}</span>
                </button>
              </PopoverTrigger>
              <PopoverContent side="bottom" align="end" className="w-44 p-1 z-50">
                {LANGUAGES.map((l) => (
                  <button key={l.code} onClick={() => setLang(l.code)} className={`w-full text-left px-3 py-2 text-sm rounded hover:bg-muted transition-colors flex items-center gap-2 ${lang === l.code ? "text-primary font-medium" : ""}`}>
                    {lang === l.code && <Check className="h-3 w-3" />}
                    <span>{l.native}</span>
                  </button>
                ))}
              </PopoverContent>
            </Popover>
            <NotificationDropdown role={role} notificationsPath={notificationsPath} />
          </div>
        </header>
        {/* Independent vertical scroll container */}
        <main id="dashboard-scroll-container" className="flex-1 min-h-0 min-w-0 overflow-y-auto overflow-x-hidden p-4 lg:p-6">
          {children}
        </main>
      </div>
      <AgriSakhiWidget />
    </div>
  );
};

export default DashboardLayout;
