import React, { useState, useEffect } from "react";
import { flushSync } from "react-dom";
import { LayoutDashboard, ShoppingCart, Package, Users, Settings, Moon, Sun, ChevronLeft, ChevronRight, LogOut, History, BarChart2, Truck, X } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useThemeStore } from "../../store/useThemeStore";
import { cn, getSidebarContrast } from "../../lib/utils";
import { Button } from "../ui/Button";
import { useAuthStore } from "../../store/useAuthStore";
import { SyncStatus } from "./SyncStatus";
import { useBusinessMode } from "../../hooks/useBusinessMode";
import type { Capability } from "../../config/businessModes";
import { ModeIcon } from "../businessMode/ModeIcon";

interface LayoutProps {
  children: React.ReactNode;
  currentPage: string;
  onPageChange: (page: string) => void;
}

const PAGE_TITLES: Record<string, string> = {
  dashboard: "Dashboard",
  pos: "POS",
  "sales-history": "Sales History",
  inventory: "Inventory",
  "purchase-orders": "Procurement",
  reports: "Reports",
  customers: "Customers",
  settings: "Settings",
};

export const Layout: React.FC<LayoutProps> = ({ children, currentPage, onPageChange }) => {
  const [isSidebarExpanded, setIsSidebarExpanded] = useState(true);
  const [isLogoutModalOpen, setIsLogoutModalOpen] = useState(false);
  const { isDarkMode, toggleDarkMode, primaryColor, accentColor, sidebarColor } = useThemeStore();
  const { currentStaff, logout } = useAuthStore();
  const { mode, hasCapability } = useBusinessMode();

  // Default basic theme (sidebarColor === null) matches the Login/Logout brand gradient panel.
  const isGradientSidebar = !sidebarColor;
  const contrast = isGradientSidebar ? "light" : getSidebarContrast(sidebarColor, isDarkMode);
  const isLightSidebar = contrast === "dark";

  useEffect(() => {
    if (!isLogoutModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsLogoutModalOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isLogoutModalOpen]);

  const allMenuItems: Array<{
    id: string;
    icon: React.ReactNode;
    label: string;
    roles: string[];
    requiredCapability?: Capability;
  }> = [
    { id: "dashboard", icon: <LayoutDashboard size={20} />, label: "Dashboard", roles: ["owner", "admin", "manager"] },
    { id: "pos", icon: <ShoppingCart size={20} />, label: "POS", roles: ["owner", "admin", "manager", "cashier"] },
    { id: "sales-history", icon: <History size={20} />, label: "Sales History", roles: ["owner", "admin", "manager", "cashier"] },
    { id: "inventory", icon: <Package size={20} />, label: "Inventory", roles: ["owner", "admin", "manager"] },
    { id: "purchase-orders", icon: <Truck size={20} />, label: "Procurement", roles: ["owner", "admin", "manager"] },
    { id: "reports", icon: <BarChart2 size={20} />, label: "Reports", roles: ["owner", "admin", "manager"] },
    { id: "customers", icon: <Users size={20} />, label: "Customers", roles: ["owner", "admin", "manager", "cashier"] },
    { id: "settings", icon: <Settings size={20} />, label: "Settings", roles: ["owner", "admin", "manager"] },
  ];

  const menuItems = allMenuItems.filter(
    (item) =>
      item.roles.includes(currentStaff?.role || "cashier") &&
      (!item.requiredCapability || hasCapability(item.requiredCapability)),
  );

  const handleConfirmLogout = () => {
    setIsLogoutModalOpen(false);
    logout();
  };

  const handleThemeToggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => { ready: Promise<void>; finished: Promise<void> };
    };
    const prefersReduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!doc.startViewTransition || prefersReduced) {
      toggleDarkMode();
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const endRadius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    const switchingToDark = !isDarkMode;

    document.documentElement.classList.toggle("theme-transition-reverse", !switchingToDark);
    const transition = doc.startViewTransition(() => {
      // Apply the dark class synchronously inside the View Transition callback
      // so the browser captures the exact target theme with zero post-transition flash.
      document.documentElement.classList.toggle("dark", switchingToDark);
      flushSync(() => {
        toggleDarkMode();
      });
    });

    transition.ready
      .then(() => {
        const clipPath = [`circle(0px at ${x}px ${y}px)`, `circle(${endRadius}px at ${x}px ${y}px)`];
        document.documentElement.animate(
          { clipPath: switchingToDark ? clipPath : [...clipPath].reverse() },
          {
            duration: 480,
            easing: "cubic-bezier(0.22, 1, 0.36, 1)",
            fill: "both",
            pseudoElement: switchingToDark ? "::view-transition-new(root)" : "::view-transition-old(root)",
          },
        );
      })
      .catch(() => {});

    transition.finished
      .finally(() => {
        document.documentElement.classList.remove("theme-transition-reverse");
      })
      .catch(() => {});
  };

  return (
    <div className='flex h-screen w-screen bg-gray-100 dark:bg-dark-bg text-slate-900 dark:text-slate-100 transition-colors duration-300 overflow-hidden font-sans'>
      {/* Sidebar */}
      <motion.aside
        initial={false}
        animate={{ width: isSidebarExpanded ? 260 : 80 }}
        style={
          isGradientSidebar
            ? isDarkMode
              ? { background: `linear-gradient(160deg, #0f172a 0%, #172033 55%, #0f172a 100%)` }
              : { background: `linear-gradient(150deg, ${primaryColor} 0%, ${accentColor} 130%)` }
            : { backgroundColor: sidebarColor || undefined }
        }
        className={cn(
          "h-full border-r transition-colors flex flex-col relative z-20",
          isGradientSidebar && isDarkMode
            ? "border-dark-border text-slate-100"
            : isGradientSidebar || !isLightSidebar
              ? "border-white/15 text-white"
              : "border-slate-200 text-slate-900",
        )}
      >
        {/* Subtle Login-page dot texture & dark-mode brand glows */}
        {isGradientSidebar && (
          <div className='pointer-events-none absolute inset-0 overflow-hidden'>
            {isDarkMode && (
              <>
                <div className='absolute -top-20 -left-16 w-56 h-56 rounded-full blur-3xl opacity-20' style={{ background: primaryColor }} />
                <div className='absolute -bottom-24 -right-16 w-56 h-56 rounded-full blur-3xl opacity-15' style={{ background: accentColor }} />
              </>
            )}
            <div
              className={cn("absolute inset-0", isDarkMode ? "opacity-[0.04]" : "opacity-[0.07]")}
              style={{ backgroundImage: "radial-gradient(circle, #fff 1px, transparent 1px)", backgroundSize: "24px 24px" }}
            />
          </div>
        )}

        {/* Logo Section */}
        <div className={cn("relative h-20 flex items-center px-5 border-b overflow-hidden", isLightSidebar ? "border-slate-200/80" : "border-white/15")}>
          <img
            src='./icon.png'
            alt='InventoriMan'
            className='w-10 h-10 rounded-xl flex-shrink-0 shadow-md object-cover'
          />
          {isSidebarExpanded && (
            <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} className='ml-3 font-bold text-xl tracking-tight font-display'>
              InventoriMan
            </motion.span>
          )}
        </div>

        {/* Navigation Items */}
        <nav aria-label='Main navigation' className='relative flex-1 py-5 px-3 space-y-1.5 overflow-y-auto overflow-x-hidden'>
          {isSidebarExpanded && (
            <div
              className={cn(
                "mx-1 mb-3 px-3 py-2 rounded-xl border flex items-center gap-2 text-xs font-bold",
                isLightSidebar
                  ? "bg-slate-100/80 border-slate-200/80 text-slate-700"
                  : "bg-white/10 border-white/15 text-white/90",
              )}
              title={`Active business mode: ${mode.label}`}
            >
              <ModeIcon name={mode.icon} size={15} className='shrink-0' />
              <span className='truncate'>{mode.label}</span>
            </div>
          )}
          {menuItems.map((item) => {
            const isActive = currentPage === item.id;
            return (
              <button
                key={item.id}
                type='button'
                onClick={() => onPageChange(item.id)}
                title={!isSidebarExpanded ? item.label : undefined}
                className={cn(
                  "w-full flex items-center px-3 py-3 rounded-xl cursor-pointer transition-all duration-150 text-left focus-visible:outline-none focus-visible:ring-2",
                  isActive
                    ? isLightSidebar
                      ? "bg-primary/10 text-primary font-semibold focus-visible:ring-primary"
                      : "bg-white/20 text-white border border-white/20 shadow-sm font-semibold focus-visible:ring-white/70"
                    : isLightSidebar
                      ? "hover:bg-slate-100 text-slate-600 focus-visible:ring-primary"
                      : "hover:bg-white/10 text-white/80 hover:text-white focus-visible:ring-white/70",
                )}
              >
                <div className='flex-shrink-0'>{item.icon}</div>
                {isSidebarExpanded && (
                  <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} className='ml-3 text-sm font-medium whitespace-nowrap'>
                    {item.label}
                  </motion.span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Sidebar Toggle */}
        <button
          type='button'
          aria-label={isSidebarExpanded ? "Collapse sidebar" : "Expand sidebar"}
          onClick={() => setIsSidebarExpanded(!isSidebarExpanded)}
          className={cn(
            "absolute -right-3 top-24 w-6 h-6 border rounded-full flex items-center justify-center shadow-sm cursor-pointer transition-colors z-30",
            isLightSidebar
              ? "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
              : "bg-white dark:bg-slate-800 border-slate-200 dark:border-white/20 text-slate-700 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-700",
          )}
        >
          {isSidebarExpanded ? <ChevronLeft size={14} /> : <ChevronRight size={14} />}
        </button>

        {/* Footer Info & Logout */}
        <div className={cn("relative p-4 border-t", isLightSidebar ? "border-slate-200/80 bg-slate-50/50" : "border-white/15 bg-black/10")}>
          <div className='flex items-center justify-between gap-2'>
            <div className='flex items-center min-w-0'>
              <div
                className={cn(
                  "w-9 h-9 rounded-full flex items-center justify-center font-bold text-xs flex-shrink-0",
                  isLightSidebar ? "bg-primary/15 text-primary" : "bg-white/20 border border-white/25 text-white",
                )}
              >
                {currentStaff?.name.slice(0, 2).toUpperCase() || "AD"}
              </div>
              {isSidebarExpanded && (
                <div className='ml-3 overflow-hidden'>
                  <p className='text-sm font-semibold truncate'>{currentStaff?.name || "Staff Member"}</p>
                  <p className={cn("text-[11px] truncate uppercase font-bold tracking-wider", isLightSidebar ? "text-slate-500" : "text-white/70")}>
                    {currentStaff?.role || "cashier"}
                  </p>
                </div>
              )}
            </div>
            {isSidebarExpanded && (
              <button
                type='button'
                aria-label='Log out'
                title='Log out'
                onClick={() => setIsLogoutModalOpen(true)}
                className={cn(
                  "min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2",
                  isLightSidebar
                    ? "text-slate-500 hover:text-rose-600 hover:bg-rose-50 focus-visible:ring-rose-500"
                    : "text-white/75 hover:text-white hover:bg-white/15 focus-visible:ring-white/70",
                )}
              >
                <LogOut size={18} />
              </button>
            )}
          </div>
        </div>
      </motion.aside>

      {/* Main Content */}
      <main className='flex-1 flex flex-col h-full overflow-hidden relative'>
        {/* Top Header */}
        <header className='h-20 bg-white dark:bg-dark-surface border-b border-slate-200 dark:border-dark-border px-8 flex items-center justify-between flex-shrink-0'>
          <h2 className='text-xl font-bold font-display'>{PAGE_TITLES[currentPage] || currentPage}</h2>
          <div className='flex items-center space-x-4'>
            <SyncStatus />
            <Button variant='ghost' size='icon' aria-label='Toggle dark mode' onClick={handleThemeToggle} className='rounded-full cursor-pointer'>
              {isDarkMode ? <Sun size={20} className='text-amber-500' /> : <Moon size={20} className='text-slate-600' />}
            </Button>
            <div className='w-px h-6 bg-slate-200 dark:bg-dark-border' />
            <div className='flex items-center space-x-2 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 px-3 py-1.5 rounded-full text-[10px] font-black uppercase tracking-widest'>
              <span className='w-2 h-2 bg-emerald-500 rounded-full animate-pulse' />
              <span>Session Active</span>
            </div>
          </div>
        </header>

        {/* Page Content Container */}
        <div className='flex-1 overflow-y-auto p-8 scrollbar-hide bg-gray-100 dark:bg-dark-bg/50'>{children}</div>
      </main>

      {/* Styled In-App Logout Confirmation Modal */}
      <AnimatePresence>
        {isLogoutModalOpen && (
          <div className='fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm'>
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              transition={{ duration: 0.16 }}
              role='dialog'
              aria-modal='true'
              aria-labelledby='logout-modal-title'
              className='bg-white dark:bg-dark-surface w-full max-w-sm rounded-2xl shadow-2xl border border-slate-200/80 dark:border-dark-border overflow-hidden text-slate-900 dark:text-white'
            >
              <div className='p-6 space-y-4'>
                <div className='flex items-start justify-between gap-3'>
                  <div className='flex items-center gap-3'>
                    <div className='w-11 h-11 rounded-xl bg-rose-100 dark:bg-rose-500/20 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0'>
                      <LogOut size={20} />
                    </div>
                    <div>
                      <h3 id='logout-modal-title' className='text-base font-bold font-display'>
                        Log out of terminal?
                      </h3>
                      <p className='text-xs text-slate-500 dark:text-slate-400 mt-0.5'>
                        Signed in as <strong className='text-slate-700 dark:text-slate-200'>{currentStaff?.name || "Staff"}</strong>
                      </p>
                    </div>
                  </div>
                  <button
                    type='button'
                    aria-label='Close logout dialog'
                    onClick={() => setIsLogoutModalOpen(false)}
                    className='p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer'
                  >
                    <X size={18} />
                  </button>
                </div>

                <p className='text-sm text-slate-600 dark:text-slate-300 leading-relaxed'>
                  You&apos;ll return to the PIN lock screen. Any active cart or open shift stays safely saved locally.
                </p>

                <div className='flex gap-2.5 pt-2'>
                  <Button
                    variant='outline'
                    className='flex-1 min-h-[44px] cursor-pointer'
                    onClick={() => setIsLogoutModalOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    className='flex-1 min-h-[44px] bg-rose-600 hover:bg-rose-700 text-white gap-2 cursor-pointer'
                    onClick={handleConfirmLogout}
                  >
                    <LogOut size={16} />
                    <span>Log Out</span>
                  </Button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
