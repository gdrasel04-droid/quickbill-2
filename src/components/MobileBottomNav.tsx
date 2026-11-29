import React from 'react';
import {
  LayoutDashboard,
  Home,
  ShoppingCart,
  Package,
  FileText,
  Coins,
  Menu,
  Plus,
  X,
} from 'lucide-react';
import { AppTab, AuthSession } from '../types';
import { Language } from '../utils/i18n';
import { canAccessTab } from '../utils/rbac';

interface MobileBottomNavProps {
  currentTab: AppTab;
  setCurrentTab: (tab: AppTab) => void;
  onOpenMobileMenu: () => void;
  isMobileDrawerOpen?: boolean;
  onOpenNewSale?: () => void;
  lowStockCount?: number;
  language?: Language;
  session?: AuthSession | null;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  currentTab,
  setCurrentTab,
  onOpenMobileMenu,
  isMobileDrawerOpen = false,
  onOpenNewSale,
  lowStockCount = 0,
  language = 'en',
  session = null,
}) => {
  const isBn = language === 'bn';
  const allowTab = (tab: AppTab) => (session ? canAccessTab(session, tab) : true);

  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-60 bg-white/95 backdrop-blur-lg border-t border-slate-200/90 shadow-[0_-4px_25px_rgba(0,0,0,0.08)] px-1.5 py-1 transition-all select-none no-print"
      style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 0.35rem)' }}
    >
      <div className="max-w-lg mx-auto flex items-center justify-around">
        {/* 1. Home */}
        {allowTab('home') && (
          <button
            type="button"
            onClick={() => setCurrentTab('home')}
            className={`flex flex-col items-center justify-center flex-1 py-1 px-1 rounded-xl transition-all cursor-pointer ${
              currentTab === 'home'
                ? 'text-blue-600 font-extrabold scale-105'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <div
              className={`p-1 rounded-lg transition-colors ${
                currentTab === 'home' ? 'bg-blue-50 text-blue-600' : ''
              }`}
            >
              <Home className="w-5 h-5" />
            </div>
            <span className="text-[10px] tracking-tight mt-0.5 leading-tight">
              {isBn ? 'হোম' : 'Home'}
            </span>
          </button>
        )}

        {/* 2. Stock / Inventory */}
        {allowTab('inventory') && (
          <button
            type="button"
            onClick={() => setCurrentTab('inventory')}
            className={`flex flex-col items-center justify-center flex-1 py-1 px-1 rounded-xl transition-all relative cursor-pointer ${
              currentTab === 'inventory'
                ? 'text-blue-600 font-extrabold scale-105'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <div
              className={`p-1 rounded-lg transition-colors relative ${
                currentTab === 'inventory' ? 'bg-blue-50 text-blue-600' : ''
              }`}
            >
              <Package className="w-5 h-5" />
              {lowStockCount > 0 && (
                <span className="absolute -top-1 -right-1.5 bg-amber-500 text-white font-black text-[9px] px-1 py-0.2 rounded-full min-w-3.5 text-center shadow-xs">
                  {lowStockCount}
                </span>
              )}
            </div>
            <span className="text-[10px] tracking-tight mt-0.5 leading-tight">
              {isBn ? 'স্টক' : 'Stock'}
            </span>
          </button>
        )}

        {/* 3. Center Elevated + Sale / POS Button */}
        {allowTab('pos') && (
          <div className="flex-1 flex flex-col items-center justify-center -mt-4">
            <button
              type="button"
              onClick={() => {
                if (onOpenNewSale) {
                  onOpenNewSale();
                } else {
                  setCurrentTab('pos');
                }
              }}
              className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-emerald-600 to-teal-500 text-white flex flex-col items-center justify-center shadow-lg shadow-emerald-600/40 active:scale-95 transition-transform border-2 border-white cursor-pointer group"
              title={isBn ? 'নতুন বিক্রি শুরু করুন' : 'Start New Sale'}
            >
              <ShoppingCart className="w-5 h-5 mb-0.5 group-hover:scale-110 transition-transform" />
              <span className="text-[8px] font-black uppercase tracking-wider leading-none">
                {isBn ? 'বিক্রি' : 'Sale'}
              </span>
            </button>
          </div>
        )}

        {/* 4. Invoices / রসিদ */}
        {allowTab('invoices') && (
          <button
            type="button"
            onClick={() => setCurrentTab('invoices')}
            className={`flex flex-col items-center justify-center flex-1 py-1 px-1 rounded-xl transition-all cursor-pointer ${
              currentTab === 'invoices'
                ? 'text-blue-600 font-extrabold scale-105'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <div
              className={`p-1 rounded-lg transition-colors ${
                currentTab === 'invoices' ? 'bg-blue-50 text-blue-600' : ''
              }`}
            >
              <FileText className="w-5 h-5" />
            </div>
            <span className="text-[10px] tracking-tight mt-0.5 leading-tight">
              {isBn ? 'ইনভয়েস' : 'Bills'}
            </span>
          </button>
        )}

        {/* 5. Cash Register / ক্যাশ সমাপনী */}
        {allowTab('cashregister') && (
          <button
            type="button"
            onClick={() => setCurrentTab('cashregister')}
            className={`flex flex-col items-center justify-center flex-1 py-1 px-1 rounded-xl transition-all cursor-pointer ${
              currentTab === 'cashregister'
                ? 'text-blue-600 font-extrabold scale-105'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <div
              className={`p-1 rounded-lg transition-colors ${
                currentTab === 'cashregister' ? 'bg-blue-50 text-blue-600' : ''
              }`}
            >
              <Coins className="w-5 h-5" />
            </div>
            <span className="text-[10px] tracking-tight mt-0.5 leading-tight">
              {isBn ? 'ক্যাশ' : 'Cash'}
            </span>
          </button>
        )}

        {/* 6. More Menu (Drawer opener & toggler) */}
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className={`flex flex-col items-center justify-center flex-1 py-1 px-1 rounded-xl transition-all cursor-pointer ${
            isMobileDrawerOpen ? 'text-amber-600 font-extrabold' : 'text-slate-500 hover:text-blue-600'
          }`}
          title={isMobileDrawerOpen ? (isBn ? 'মেনু বন্ধ করুন' : 'Close Menu') : (isBn ? 'মেনু খুলুন' : 'Open Menu')}
        >
          <div
            className={`p-1 rounded-lg transition-colors ${
              isMobileDrawerOpen ? 'bg-amber-100 text-amber-700 shadow-xs' : ''
            }`}
          >
            {isMobileDrawerOpen ? (
              <X className="w-5 h-5 text-amber-700 stroke-[2.5]" />
            ) : (
              <Menu className="w-5 h-5 text-amber-500" />
            )}
          </div>
          <span className="text-[10px] tracking-tight mt-0.5 leading-tight">
            {isMobileDrawerOpen ? (isBn ? 'বন্ধ' : 'Close') : (isBn ? 'মেনু' : 'Menu')}
          </span>
        </button>
      </div>
    </nav>
  );
};
