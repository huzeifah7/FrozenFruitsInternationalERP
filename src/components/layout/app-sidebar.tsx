'use client';

import * as React from 'react';
import Image from 'next/image';
import {
  Users,
  Settings,
  ShoppingCart,
  ShieldCheck,
  Truck,
  CircleDollarSign,
  ChevronRight,
  LayoutDashboard,
  Factory,
  Package,
} from 'lucide-react';

import {
  Sidebar,
  SidebarContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarGroup,
  SidebarRail,
  useSidebar,
} from '@/components/ui/sidebar';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { useAuthContext } from '@/components/auth-provider';
import { canList } from '@/lib/permissions';

const sidebarData = [
  {
    title: 'HR',
    icon: Users,
    items: [
      { title: 'Employees', url: '/hr/employees', moduleKey: 'hr.employees' },
      { title: 'Work Time Tracking', url: '/hr/time-tracking', moduleKey: 'hr.time-tracking' },
      { title: 'Pay slip', url: '/hr/pay-slips', moduleKey: 'hr.pay-slips' },
      { title: 'CNSS', url: '/hr/cnss', moduleKey: 'hr.cnss' },
      { title: 'Payslip Audit', url: '/hr/pay-slip-audit', moduleKey: 'hr.pay-slip-audit' },
      { title: 'Setting', url: '/hr/settings', moduleKey: 'hr.settings' },
    ],
  },
  {
    title: 'Sales',
    icon: ShoppingCart,
    items: [
      { title: 'Customers', url: '/sales/customers', moduleKey: 'sales.customers' },
      { title: 'Products', url: '/sales/products', moduleKey: 'sales.products' },
      { title: 'Contracts', url: '/sales/orders', moduleKey: 'sales.orders' },
    ],
  },
  {
    title: 'Quality',
    icon: ShieldCheck,
    items: [
      { title: 'Main Farms', url: '/quality/main-farms', moduleKey: 'quality.main-farms' },
      { title: 'Processing Lines', url: '/quality/lines', moduleKey: 'quality.lines' },
      { title: 'Small Farms', url: '/quality/small-farms', moduleKey: 'quality.small-farms' },
      { title: 'Lab Analysis', url: '/quality/lab', moduleKey: 'quality.lab' },
      { title: 'Quality Reports', url: '/quality/reports', moduleKey: 'quality.reports' },
      { title: 'Quality consumables', url: '/quality/consumables', moduleKey: 'quality.consumables' },
      { title: 'Quality Stock Situations', url: '/quality/stock', moduleKey: 'quality.stock' },
    ],
  },
  {
    title: 'Production',
    icon: Factory,
    items: [
      { title: 'Raw Materials', url: '/production/raw-materials', moduleKey: 'production.raw-materials' },
      { title: 'Production Output', url: '/production/output', moduleKey: 'production.output' },
      { title: 'Production Feeds', url: '/production/feeds', moduleKey: 'production.feeds' },
      { title: 'Daily Report', url: '/production/daily-reports', moduleKey: 'production.daily-reports' },
      { title: 'RM Stock', url: '/production/rm-stock', moduleKey: 'production.rm-stock' },
      { title: 'Stocks', url: '/production/inventories', moduleKey: 'production.inventories' },
    ],
  },
  {
    title: 'Procurement',
    icon: Truck,
    items: [
      { title: 'Raw Materials Pricing', url: '/procurement/prices', moduleKey: 'procurement.prices' },
      { title: 'Suppliers', url: '/procurement/suppliers', moduleKey: 'procurement.suppliers' },
      { title: 'Supplier Balances', url: '/procurement/suppliers-balance', moduleKey: 'procurement.suppliers-balance' },
    ],
  },
  {
    title: 'Supply Chain',
    icon: Package,
    items: [
      { title: 'Contracts', url: '/supply-chain/orders', moduleKey: 'supply-chain.orders' },
      { title: 'Packing Lists', url: '/supply-chain/packing-lists', moduleKey: 'supply-chain.packing-lists' },
      { title: 'Loadings', url: '/supply-chain/loadings', moduleKey: 'supply-chain.loadings' },
      { title: 'Suppliers', url: '/supply-chain/suppliers', moduleKey: 'supply-chain.suppliers' },
      { title: 'Consumables', url: '/supply-chain/consumables', moduleKey: 'supply-chain.consumables' },
      { title: 'Stock Situations', url: '/supply-chain/stock-situation', moduleKey: 'supply-chain.stock-situation' },
      { title: 'Inventories', url: '/supply-chain/stock-inventories', moduleKey: 'supply-chain.stock-inventories' },
    ],
  },
  {
    title: 'Finance',
    icon: CircleDollarSign,
    items: [
      { title: 'Expenses', url: '/finance/expenses', moduleKey: 'finance.expenses' },
      { title: 'Supplier', url: '/finance/suppliers', moduleKey: 'finance.suppliers' },
      { title: 'Suppliers situation', url: '/finance/suppliers-situation', moduleKey: 'finance.suppliersSituation' },
      { title: 'Cheque follow up', url: '/finance/cheque-follow-ups', moduleKey: 'finance.chequeFollowUp' },
      { title: 'Caisse Espece', url: '/finance/cash', moduleKey: 'finance.cash' },
      { title: 'Caisse Bank', url: '/finance/bank', moduleKey: 'finance.bank' },
      { title: 'Bank Account Transactions', url: '/finance/bank-account-transactions', moduleKey: 'finance.bank-account-transactions' },
      { title: 'Sales Invoice', url: '/finance/invoices', moduleKey: 'finance.salesInvoice' },
      { title: 'Customer Balances', url: '/finance/customer-balances', moduleKey: 'finance.customer-balances' },
    ],
  },
  {
    title: 'Settings',
    icon: Settings,
    items: [
      { title: 'Users', url: '/settings/users', moduleKey: 'settings.users' },
      { title: 'Payment Terms', url: '/settings/payment-terms', moduleKey: 'settings.payment-terms' },
      { title: 'Contact', url: '/settings/contact', moduleKey: 'settings.contact' },
      { title: 'Seasons', url: '/settings/seasons', moduleKey: 'settings.seasons' },
      { title: 'Exchange rate', url: '/settings/exchange-rate', moduleKey: 'settings.exchange-rate' },
    ],
  },
];

function isPathActive(pathname: string | null, url: string) {
  return Boolean(pathname && (pathname === url || pathname.startsWith(url + '/')));
}

export function AppSidebar() {
  const pathname = usePathname();
  const { profile } = useAuthContext();
  const { state, isMobile } = useSidebar();
  const isCollapsed = state === 'collapsed' && !isMobile;
  const showDashboard = canList(profile, 'dashboard');
  const isDashboardActive = pathname === '/overview';

  // Filter groups and items based on permissions
  const filteredSidebarData = React.useMemo(() => {
    return sidebarData
      .map((group) => {
        const visibleItems = group.items.filter((item) => canList(profile, item.moduleKey));
        return { ...group, items: visibleItems };
      })
      .filter((group) => group.items.length > 0);
  }, [profile]);

  // Track open accordion groups and auto-expand the group matching the active route
  const [openGroups, setOpenGroups] = React.useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const group of sidebarData) {
      if (group.items.some((item) => isPathActive(pathname, item.url))) {
        initial[group.title] = true;
      }
    }
    return initial;
  });

  React.useEffect(() => {
    setOpenGroups((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const group of filteredSidebarData) {
        if (group.items.some((item) => isPathActive(pathname, item.url)) && !next[group.title]) {
          next[group.title] = true;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [pathname, filteredSidebarData]);

  return (
    <Sidebar
      variant="sidebar"
      collapsible="icon"
      className="text-sidebar-foreground border-r border-sidebar-border shadow-2xl transition-all duration-300 [&_[data-sidebar=sidebar]]:bg-gradient-to-b [&_[data-sidebar=sidebar]]:from-[#193A7B] [&_[data-sidebar=sidebar]]:via-[#16346E] [&_[data-sidebar=sidebar]]:to-[#0F2552]"
    >
      {/* Header */}
      <SidebarHeader className="h-16 shrink-0 flex items-center justify-center border-b border-white/10 bg-[#0F2552]/25 px-3 group-data-[collapsible=icon]:px-0 overflow-hidden">
        <div className="flex items-center gap-3 w-full group-data-[collapsible=icon]:justify-center transition-all duration-300">
          <div className="relative h-9 w-9 shrink-0 bg-white rounded-xl flex items-center justify-center p-1 shadow-md shadow-[#0F2552]/50 ring-1 ring-white/25 transition-transform duration-200 hover:scale-105">
            <Image
              src="/FFI_main.png"
              alt="Frozen Fruits"
              width={28}
              height={28}
              className="h-full w-full object-contain"
              priority
            />
          </div>
          <div className="flex flex-col min-w-0 truncate group-data-[collapsible=icon]:hidden">
            <span className="font-extrabold text-[13px] tracking-tight text-white uppercase leading-none truncate">
              FROZEN FRUITS
            </span>
            <span className="flex items-center gap-1.5 text-[9px] font-semibold text-white/60 uppercase tracking-[0.18em] mt-1.5 leading-none">
              <span className="h-1.5 w-1.5 rounded-full bg-[#0284C7] shrink-0 shadow-[0_0_6px_#0284C7]" />
              <span className="truncate">ENTERPRISE ERP</span>
            </span>
          </div>
        </div>
      </SidebarHeader>

      {/* Navigation Content */}
      <SidebarContent className="sidebar-scrollbar gap-0 py-2.5 px-2.5 group-data-[collapsible=icon]:px-1.5">
        <SidebarGroup className="p-0">
          <SidebarMenu className="gap-1">
            {showDashboard && (
              <SidebarMenuItem>
                <SidebarMenuButton
                  asChild
                  tooltip="Dashboard"
                  isActive={isDashboardActive}
                  className={cn(
                    'group/nav h-10 rounded-xl px-2 transition-all duration-200',
                    'group-data-[collapsible=icon]:!size-9 group-data-[collapsible=icon]:!p-0 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:mx-auto',
                    'text-white/80 hover:bg-[#0F2552]/75 hover:text-white',
                    isDashboardActive &&
                      'bg-[#0284C7] text-white font-bold shadow-lg shadow-[#0F2552]/50 ring-1 ring-white/20 hover:bg-[#0284C7] hover:text-white'
                  )}
                >
                  <Link href="/overview" className="flex items-center gap-2.5">
                    <span
                      className={cn(
                        'flex size-7 shrink-0 items-center justify-center rounded-lg transition-colors duration-200',
                        'group-data-[collapsible=icon]:size-auto group-data-[collapsible=icon]:bg-transparent group-data-[collapsible=icon]:shadow-none',
                        isDashboardActive
                          ? 'bg-white/20 text-white'
                          : 'bg-white/[0.07] text-white/85 group-hover/nav:bg-white/10 group-hover/nav:text-white'
                      )}
                    >
                      <LayoutDashboard className="size-4 shrink-0" />
                    </span>
                    <span className="font-semibold text-[13px] tracking-wide group-data-[collapsible=icon]:hidden">
                      Dashboard
                    </span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            )}

            {filteredSidebarData.map((group) => {
              const isGroupActive = group.items.some((item) => isPathActive(pathname, item.url));

              if (isCollapsed) {
                return (
                  <SidebarMenuItem key={group.title}>
                    <DropdownMenu>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <DropdownMenuTrigger asChild>
                            <SidebarMenuButton
                              className={cn(
                                'group/nav h-10 rounded-xl px-2 transition-all duration-200',
                                'group-data-[collapsible=icon]:!size-9 group-data-[collapsible=icon]:!p-0 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:mx-auto',
                                'text-white/80 hover:bg-[#0F2552]/75 hover:text-white',
                                isGroupActive &&
                                  'bg-[#0284C7] text-white font-bold shadow-md shadow-[#0F2552]/50 ring-1 ring-white/20 hover:bg-[#0284C7] hover:text-white'
                              )}
                            >
                              <group.icon className="size-4 shrink-0" />
                              <span className="sr-only">{group.title}</span>
                            </SidebarMenuButton>
                          </DropdownMenuTrigger>
                        </TooltipTrigger>
                        <TooltipContent side="right" align="center">
                          {group.title}
                        </TooltipContent>
                      </Tooltip>

                      <DropdownMenuContent
                        side="right"
                        align="start"
                        sideOffset={10}
                        className="min-w-[210px] rounded-xl border border-white/15 bg-[#0F2552] p-1.5 text-white shadow-2xl"
                      >
                        <DropdownMenuLabel className="px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-[0.18em] text-white/55">
                          {group.title}
                        </DropdownMenuLabel>
                        <DropdownMenuSeparator className="my-1 bg-white/10" />
                        {group.items.map((subItem) => {
                          const isSubActive = isPathActive(pathname, subItem.url);
                          return (
                            <DropdownMenuItem
                              key={subItem.title}
                              asChild
                              className={cn(
                                'rounded-lg px-2.5 py-2 text-xs font-medium cursor-pointer transition-colors focus:bg-[#193A7B] focus:text-white',
                                isSubActive
                                  ? 'bg-[#0284C7] text-white font-semibold focus:bg-[#0284C7]'
                                  : 'text-white/80 hover:bg-[#193A7B] hover:text-white'
                              )}
                            >
                              <Link href={subItem.url} className="flex items-center gap-2">
                                <span
                                  className={cn(
                                    'size-1.5 rounded-full shrink-0',
                                    isSubActive ? 'bg-white' : 'bg-white/35'
                                  )}
                                />
                                <span className="truncate">{subItem.title}</span>
                              </Link>
                            </DropdownMenuItem>
                          );
                        })}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </SidebarMenuItem>
                );
              }

              const isOpen = Boolean(openGroups[group.title]);

              return (
                <Collapsible
                  key={group.title}
                  asChild
                  className="group/collapsible"
                  open={isOpen}
                  onOpenChange={(open) =>
                    setOpenGroups((prev) => ({ ...prev, [group.title]: open }))
                  }
                >
                  <SidebarMenuItem>
                    <CollapsibleTrigger asChild>
                      <SidebarMenuButton
                        tooltip={group.title}
                        className={cn(
                          'group/nav h-10 rounded-xl px-2 transition-all duration-200',
                          'text-white/80 hover:bg-[#0F2552]/75 hover:text-white',
                          isGroupActive &&
                            'bg-[#0F2552]/85 text-white font-bold ring-1 ring-white/15 shadow-sm hover:bg-[#0F2552] hover:text-white'
                        )}
                      >
                        <span
                          className={cn(
                            'flex size-7 shrink-0 items-center justify-center rounded-lg transition-colors duration-200',
                            isGroupActive
                              ? 'bg-[#0284C7] text-white shadow-sm shadow-[#0F2552]/60'
                              : 'bg-white/[0.07] text-white/85 group-hover/nav:bg-white/10 group-hover/nav:text-white'
                          )}
                        >
                          <group.icon className="size-4 shrink-0" />
                        </span>
                        <span className="font-semibold text-[13px] flex-1 tracking-wide truncate">
                          {group.title}
                        </span>
                        <ChevronRight className="size-3.5 text-white/50 transition-transform duration-200 ease-out group-hover/nav:text-white/80 group-data-[state=open]/collapsible:rotate-90" />
                      </SidebarMenuButton>
                    </CollapsibleTrigger>

                    <CollapsibleContent className="sidebar-collapsible-content group-data-[collapsible=icon]:hidden">
                      <SidebarMenuSub className="ml-[1.15rem] mr-0 border-l border-white/15 pl-2.5 pr-0 py-1 my-0.5 space-y-0.5">
                        {group.items.map((subItem) => {
                          const isSubActive = isPathActive(pathname, subItem.url);

                          return (
                            <SidebarMenuSubItem key={subItem.title}>
                              <SidebarMenuSubButton
                                asChild
                                isActive={isSubActive}
                                className={cn(
                                  'group/sub h-8 rounded-lg px-2.5 text-[12px] transition-all duration-150',
                                  'text-white/75 hover:text-white hover:bg-[#0F2552]/70',
                                  isSubActive &&
                                    'bg-[#0284C7] text-white font-semibold shadow-md shadow-[#0F2552]/40 ring-1 ring-white/20 hover:bg-[#0284C7] hover:text-white'
                                )}
                              >
                                <Link href={subItem.url} className="flex items-center gap-2.5">
                                  <span
                                    className={cn(
                                      'size-1.5 rounded-full shrink-0 transition-all duration-150',
                                      isSubActive
                                        ? 'bg-white scale-110 shadow-[0_0_6px_rgba(255,255,255,0.85)]'
                                        : 'bg-white/30 group-hover/sub:bg-[#0284C7] group-hover/sub:scale-110'
                                    )}
                                  />
                                  <span className="truncate">{subItem.title}</span>
                                </Link>
                              </SidebarMenuSubButton>
                            </SidebarMenuSubItem>
                          );
                        })}
                      </SidebarMenuSub>
                    </CollapsibleContent>
                  </SidebarMenuItem>
                </Collapsible>
              );
            })}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  );
}
