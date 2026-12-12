"use client";

import React from "react";
import {
  UnifiedDepositModal,
  type SubmittedDeposit,
} from "@/components/dashboard/UnifiedDepositModal";
import type { GiftCodeRedeemResult } from "@/lib/gift-codes";

export type { SubmittedDeposit };

interface UpgradePlanModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  storeId: string;
  storeName?: string;
  isRenewal?: boolean;
  targetPlanCode?: "basic_annual" | "pro_annual";
  currentPlanCode?: string;
  currentSubscriptionStatus?: string;
  currentSubscriptionExpiresAt?: string | null;
  defaultSenderName?: string;
  defaultSenderPhone?: string;
  initialGiftCode?: string;
  onSuccess?: (deposit: SubmittedDeposit) => void;
  onGiftRedeemed?: (result: GiftCodeRedeemResult) => Promise<void> | void;
}

export function UpgradePlanModal({
  isOpen,
  isRenewal = false,
  targetPlanCode,
  currentPlanCode,
  currentSubscriptionStatus,
  currentSubscriptionExpiresAt,
  ...rest
}: UpgradePlanModalProps) {
  return (
    <UnifiedDepositModal
      request={
        isOpen
          ? {
              kind: "plan_upgrade",
              isRenewal,
              targetPlanCode,
              currentPlanCode,
              currentSubscriptionStatus,
              currentSubscriptionExpiresAt,
            }
          : null
      }
      {...rest}
    />
  );
}
