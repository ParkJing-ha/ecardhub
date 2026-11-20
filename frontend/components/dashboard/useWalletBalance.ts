"use client";

import { useEffect, useState } from "react";
import { getWalletTransactions, type WalletTransaction } from "@/lib/data";
import { DASHBOARD_DATA_CHANGED } from "@/lib/dashboard-updates";

interface WalletBalanceState {
  balance: number | null;
  error: string;
  loading: boolean;
}

function completedBalance(transactions: WalletTransaction[]): number {
  return transactions
    .filter((transaction) => transaction.status === "completed")
    .reduce((total, transaction) => (
      transaction.direction === "credit"
        ? total + transaction.amount
        : total - transaction.amount
    ), 0);
}

export function useWalletBalance(): WalletBalanceState {
  const [state, setState] = useState<WalletBalanceState>({
    balance: null,
    error: "",
    loading: true,
  });

  useEffect(() => {
    let active = true;
    let inFlight = false;
    let refreshQueued = false;

    const loadBalance = async () => {
      if (!active) return;
      if (inFlight) {
        refreshQueued = true;
        return;
      }
      inFlight = true;
      setState((previous) => ({ ...previous, loading: true }));

      try {
        const transactions = await getWalletTransactions();
        if (active) {
          setState({ balance: completedBalance(transactions), error: "", loading: false });
        }
      } catch (error) {
        if (active) {
          setState((previous) => ({
            ...previous,
            error: error instanceof Error ? error.message : "Unable to load wallet balance.",
            loading: false,
          }));
        }
      } finally {
        inFlight = false;
        if (active && refreshQueued) {
          refreshQueued = false;
          void loadBalance();
        }
      }
    };

    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") void loadBalance();
    };

    queueMicrotask(() => void loadBalance());
    const timer = window.setInterval(refreshIfVisible, 15_000);
    window.addEventListener("focus", refreshIfVisible);
    document.addEventListener("visibilitychange", refreshIfVisible);
    window.addEventListener(DASHBOARD_DATA_CHANGED, refreshIfVisible);

    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshIfVisible);
      document.removeEventListener("visibilitychange", refreshIfVisible);
      window.removeEventListener(DASHBOARD_DATA_CHANGED, refreshIfVisible);
    };
  }, []);

  return state;
}
