import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { api } from "@/lib/api";
import { clearCatalogSnapshot } from "@/lib/catalog-cache";
import type { PublicUser } from "@/lib/types";

export function useAuth() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      try {
        return await api.me();
      } catch {
        // Network/timeout failure means "no usable session" — never hang the UI.
        return { user: null } as { user: PublicUser | null };
      }
    },
    staleTime: Infinity,
    gcTime: 24 * 60 * 60 * 1000,
    retry: 1,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
    refetchOnReconnect: false,
  });

  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["me"] }),
      queryClient.invalidateQueries({ queryKey: ["wallet"] }),
      queryClient.invalidateQueries({ queryKey: ["banana-balance"] }),
      queryClient.invalidateQueries({ queryKey: ["orders"] }),
      queryClient.invalidateQueries({ queryKey: ["threads"] }),
      queryClient.invalidateQueries({ queryKey: ["reviews"] }),
    ]);

  /** Write the authoritative session payload straight into the cache. */
  const setSession = (data: { user: PublicUser | null; legacyClaimed?: boolean } | undefined) => {
    if (data && "user" in data) {
      queryClient.setQueryData(["me"], { user: data.user ?? null });
      if (data.legacyClaimed) {
        void invalidate();
        toast.success("تم العثور على بيانات حسابك السابق واستعادتها بنجاح 🍌", {
          duration: 6000,
        });
      }
    } else {
      void invalidate();
    }
  };

  const login = useMutation({
    mutationFn: ({ identifier, password }: { identifier: string; password: string }) =>
      api.login(identifier, password),
    onSuccess: (data) => setSession(data as { user: PublicUser | null }),
  });

  const sendOtp = useMutation({
    mutationFn: ({
      phone,
      purpose,
      channel = "telegram",
    }: {
      phone: string;
      purpose: "signup" | "reset" | "verify" | "login";
      channel?: "whatsapp" | "telegram";
    }) => api.sendOtp(phone, purpose, channel),
  });

  const verifyOtp = useMutation({
    mutationFn: (input: Parameters<typeof api.verifyOtp>[0]) => api.verifyOtp(input),
    onSuccess: (data: any) => {
      if (data?.user) setSession({ user: data.user, legacyClaimed: Boolean(data.legacyClaimed) });
    },
  });

  const register = useMutation({
    mutationFn: (input: { name: string; email: string; password: string; phone?: string }) =>
      api.register(input),
    onSuccess: (data) => setSession(data as { user: PublicUser | null }),
  });

  /** Sign in with a login code alone. */
  const codeLogin = useMutation({
    mutationFn: (code: string) => api.codeLogin(code),
    onSuccess: (data) => setSession(data as { user: PublicUser | null }),
  });

  /*
    A new login-code account. The session is NOT written here: the caller
    must first put the code on screen and hold the redirect, then hand the
    session over with `acceptSession` — written in that order, so no render
    can see a signed-in member without the code that opens their account.
  */
  const codeRegister = useMutation({
    mutationFn: (username: string) => api.codeRegister(username),
  });

  const logout = useMutation({
    /*
      This device's push subscription belongs to the member signing out: left
      in place, a shared phone or computer would keep showing them support
      replies. It is dropped first, while the session can still name it, and
      never allowed to hold the sign-out up for more than a moment.
    */
    mutationFn: async () => {
      await Promise.race([
        import("@/lib/web-push-browser").then((push) => push.disableBrowserPush()),
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ]).catch(() => undefined);
      return api.logout();
    },
    onSuccess: () => {
      queryClient.setQueryData(["me"], { user: null });
    },
    /*
      The catalogue a session was shown does not belong to the next one.

      `/api/data` answers admins and shoppers at the same URL, and the admin
      answer carries hidden products and raw variant rows with their costs.
      Two copies of it outlived the session that fetched it: the query cache,
      whose `gcTime` is a day, and the `localStorage` snapshot. Signing out
      cleared neither, so the shop that came back after an admin signed out on
      a shared machine was still the admin's.

      `onSettled` rather than `onSuccess`: a logout whose request failed may
      still have cleared the cookie, and the cost of dropping these when it did
      not is one refetch.
    */
    onSettled: () => {
      clearCatalogSnapshot();
      clearAdminDrafts();
      queryClient.removeQueries({ queryKey: ["store"] });
      for (const key of ["chat-first-page", "thread-messages", "admin-threads", "admin-orders", "threads", "orders"]) {
        queryClient.removeQueries({ queryKey: [key] });
      }
    },
  });

  /**
   * Safe profile sync: cancel any in-flight "me" fetch, apply an optimistic
   * patch, roll back on error, and commit the server copy on success.
   * This prevents a stale in-flight GET from overwriting a fresh update.
   */
  const updateProfile = useMutation({
    mutationFn: (patch: Record<string, unknown>) => api.updateProfile(patch),
    onMutate: async (patch) => {
      await queryClient.cancelQueries({ queryKey: ["me"] });
      const previous = queryClient.getQueryData<{ user: PublicUser | null }>(["me"]);
      if (previous?.user) {
        /*
          `settings` merges, as it does on the server: a save of `{ settings:
          { currency } }` used to replace the cached settings with that one key
          until the answer came back, so the theme, the music track and every
          other setting on screen flickered to their defaults on each save.
        */
        const settings = (patch as { settings?: Partial<PublicUser["settings"]> }).settings;
        queryClient.setQueryData(["me"], {
          user: {
            ...previous.user,
            ...(patch as Partial<PublicUser>),
            ...(settings && typeof settings === "object"
              ? { settings: { ...previous.user.settings, ...settings } }
              : {}),
          },
        });
      }
      return { previous };
    },
    onError: (_err, _patch, context) => {
      if (context?.previous) queryClient.setQueryData(["me"], context.previous);
    },
    onSuccess: (data) => {
      if (data?.user) queryClient.setQueryData(["me"], { user: data.user });
    },
  });

  const user: PublicUser | null = query.data?.user ?? null;

  return {
    user,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    login,
    register,
    codeLogin,
    codeRegister,
    acceptSession: setSession,
    refreshSession: () => queryClient.invalidateQueries({ queryKey: ["me"] }),
    logout,
    updateProfile,
    sendOtp,
    verifyOtp,
    refetch: invalidate,
  };
}

/** Unsent admin chat replies and recent chat searches (inbox) go with the session. */
function clearAdminDrafts(): void {
  /* localStorage too: a draft kept there by an earlier build must not linger. */
  for (const name of ["sessionStorage", "localStorage"] as const) {
    try {
      const store = window[name];
      for (let i = store.length - 1; i >= 0; i--) {
        const key = store.key(i);
        if (key?.startsWith("bn-admin-draft:") || key === "bn-admin-chat-search-recent")
          store.removeItem(key);
      }
    } catch {
      /* no storage: nothing was kept */
    }
  }
}
