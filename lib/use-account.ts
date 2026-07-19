"use client";

import { useCallback, useEffect, useState } from "react";
import type { Identity } from "@/lib/identity";

export type Account = {
  id: string;
  email: string;
  username: string | null;
  avatar: string | null;
  hubX: number | null;
  hubY: number | null;
};

/**
 * Opt-in permanent account, layered OVER anonymous identity — never replacing
 * it. Signed out (the default) the app behaves exactly as before: everything
 * lives in this browser session and vanishes on refresh. Signed in, the
 * profile/hub position/devices/history persist in Neon via /api/account.
 */
export function useAccount() {
  const [account, setAccount] = useState<Account | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/account")
      .then(res => res.json())
      .then(data => {
        if (!cancelled) setAccount(data?.user ?? null);
      })
      .catch(() => {})
      .finally(() => !cancelled && setReady(true));
    return () => {
      cancelled = true;
    };
  }, []);

  const call = useCallback(async (payload: Record<string, unknown>) => {
    const response = await fetch("/api/account", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data?.error ?? "Account request failed.");
    return data as { user?: Account };
  }, []);

  const signupEmail = useCallback(
    async (email: string, password: string, identity: Identity | null) => {
      const data = await call({ action: "signup", email, password, username: identity?.username, avatar: identity?.avatar });
      setAccount(data.user ?? null);
      return data.user ?? null;
    },
    [call],
  );

  const loginEmail = useCallback(
    async (email: string, password: string) => {
      const data = await call({ action: "login", email, password });
      setAccount(data.user ?? null);
      return data.user ?? null;
    },
    [call],
  );

  const loginGoogle = useCallback(
    async (credential: string, identity: Identity | null) => {
      const data = await call({ action: "google", credential, username: identity?.username, avatar: identity?.avatar });
      setAccount(data.user ?? null);
      return data.user ?? null;
    },
    [call],
  );

  const logout = useCallback(async () => {
    await call({ action: "logout" }).catch(() => {});
    setAccount(null);
  }, [call]);

  const saveProfile = useCallback(
    async (patch: { username?: string; avatar?: string; hubX?: number; hubY?: number }) => {
      const data = await call({ action: "profile", ...patch });
      if (data.user) setAccount(data.user);
    },
    [call],
  );

  return { account, ready, signupEmail, loginEmail, loginGoogle, logout, saveProfile };
}
