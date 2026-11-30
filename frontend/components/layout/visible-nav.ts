"use client";

import { DEFAULT_MODULES_BY_BUSINESS, type BusinessType, type SessionUser } from "@restrocore/types";
import { hasPermission } from "@/hooks/use-auth";
import { useBranch } from "@/hooks/use-branch";
import { useHotelSettings } from "@/hooks/use-hotel";
import { NAV_ITEMS } from "./nav-items";

/** Roles with this many screens or fewer (kitchen, housekeeping, delivery) get no sidebar. */
export const FOCUSED_MAX_SCREENS = 2;

export const isSuperUser = (user?: SessionUser) =>
  Boolean(user?.isSuperAdmin || user?.roleName === "SUPERADMIN");

/**
 * The screens this user may see: role permission AND the business's enabled
 * modules. Sidebar, mobile bar and the URL guard all read this one list.
 */
export function useVisibleNav(user?: SessionUser) {
  const { branchId } = useBranch();
  const { data: hotel } = useHotelSettings(branchId);
  const modules: readonly string[] = hotel?.enabledModules?.length
    ? hotel.enabledModules
    : DEFAULT_MODULES_BY_BUSINESS[(hotel?.businessType as BusinessType | undefined) ?? "RESTAURANT"];
  const isSuper = isSuperUser(user);
  const items = NAV_ITEMS.filter(
    (item) =>
      (!item.permission || isSuper || hasPermission(user, item.permission)) &&
      (!item.module || modules.includes(item.module)),
  );
  return { items, modules, isSuper, ready: Boolean(hotel) };
}
