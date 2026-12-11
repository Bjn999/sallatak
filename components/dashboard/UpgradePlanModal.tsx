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
  defaultSenderName?: string;
  defaultSenderPhone?: string;
  initialGiftCode?: string;
  onSuccess?: (deposit: SubmittedDeposit) => void;
  onGiftRedeemed?: (result: GiftCodeRedeemResult) => Promise<void> | void;
}

export function UpgradePlanModal({
  isOpen,
  isRenewal = false,
  ...rest
}: UpgradePlanModalProps) {
  return (
    <UnifiedDepositModal
      request={isOpen ? { kind: "plan_upgrade", isRenewal } : null}
      {...rest}
    />
  );
}
