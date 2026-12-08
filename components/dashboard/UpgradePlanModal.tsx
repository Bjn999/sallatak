"use client";

import React from "react";
import {
  UnifiedDepositModal,
  type SubmittedDeposit,
} from "@/components/dashboard/UnifiedDepositModal";

export type { SubmittedDeposit };

interface UpgradePlanModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  storeId: string;
  isRenewal?: boolean;
  defaultSenderName?: string;
  defaultSenderPhone?: string;
  onSuccess?: (deposit: SubmittedDeposit) => void;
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
