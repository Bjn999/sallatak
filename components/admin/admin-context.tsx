"use client";

import React, { createContext, useCallback, useContext, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  NotificationsProvider,
  type NotificationRow,
} from "@/components/notifications/notifications-context";
import { AuthSessionGuard } from "@/components/auth/AuthSessionGuard";

export const ADMIN_DATA_UPDATED_EVENT = "sallatak:admin-data-updated";

export interface AdminUser {
  id: string;
  email: string;
  fullName: string;
}

export interface AdminBadges {
  pendingDeposits: number;
  newMessages: number;
}

export interface AdminContextValue {
  admin: AdminUser;
  badges: AdminBadges;
  refreshBadges: () => Promise<void>;
}

const AdminContext = createContext<AdminContextValue | null>(null);

export function AdminProvider({
  initialAdmin,
  initialBadges,
  children,
}: {
  initialAdmin: AdminUser;
  initialBadges: AdminBadges;
  children: React.ReactNode;
}) {
  const [badges, setBadges] = useState<AdminBadges>(initialBadges);

  const refreshBadges = useCallback(async () => {
    const db = createClient();
    const [{ count: pendingDeposits }, { count: newMessages }] =
      await Promise.all([
        db
          .from("deposit_requests")
          .select("id", { count: "exact", head: true })
          .eq("status", "pending"),
        db
          .from("contact_messages")
          .select("id", { count: "exact", head: true })
          .eq("status", "new"),
      ]);

    setBadges({
      pendingDeposits: pendingDeposits ?? 0,
      newMessages: newMessages ?? 0,
    });
  }, []);

  const handleAdminNotification = useCallback(
    (row: NotificationRow) => {
      void refreshBadges();
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent(ADMIN_DATA_UPDATED_EVENT, {
            detail: { type: row.type },
          })
        );
      }
    },
    [refreshBadges]
  );

  return (
    <AdminContext.Provider
      value={{ admin: initialAdmin, badges, refreshBadges }}
    >
      <AuthSessionGuard expectedUserId={initialAdmin.id} />
      <NotificationsProvider
        userId={initialAdmin.id}
        variant="admin"
        onNewNotification={handleAdminNotification}
      >
        {children}
      </NotificationsProvider>
    </AdminContext.Provider>
  );
}

export function useAdmin(): AdminContextValue {
  const ctx = useContext(AdminContext);
  if (!ctx) {
    throw new Error("useAdmin must be used inside AdminProvider");
  }
  return ctx;
}
