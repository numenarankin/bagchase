"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { tryCreateBrowserSupabaseClient } from "@/lib/supabase/client";
import { signOutAction } from "@/app/auth/actions";

export interface SessionUserProfile {
  id: string;
  fullName: string;
  email: string;
  avatarUrl: string | null;
  headline: string;
  onboardingCompleted: boolean;
}

export interface UserSessionSnapshot {
  configured: boolean;
  hydrated: boolean;
  user: SessionUserProfile | null;
}

export interface UserSessionContextValue extends UserSessionSnapshot {
  signingOut: boolean;
  signOut: () => Promise<void>;
  setSnapshot: React.Dispatch<React.SetStateAction<UserSessionSnapshot>>;
}

const DEFAULT_SNAPSHOT: UserSessionSnapshot = {
  configured: true,
  hydrated: false,
  user: null,
};

const UserSessionContext = React.createContext<UserSessionContextValue>({
  ...DEFAULT_SNAPSHOT,
  signingOut: false,
  signOut: async () => {},
  setSnapshot: () => {},
});

export function UserSessionProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [snapshot, setSnapshot] =
    React.useState<UserSessionSnapshot>(DEFAULT_SNAPSHOT);
  const [signingOut, setSigningOut] = React.useState(false);

  // Keep client-side auth transitions (sign in / sign out in another tab) in sync
  React.useEffect(() => {
    const supabase = tryCreateBrowserSupabaseClient();
    if (!supabase) return;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || !session?.user) {
        setSnapshot((prev) => ({
          ...prev,
          configured: true,
          hydrated: true,
          user: null,
        }));
      } else if (event === "SIGNED_IN" || event === "USER_UPDATED") {
        const authUser = session.user;
        const metaName = String(
          authUser.user_metadata?.full_name ??
            authUser.user_metadata?.name ??
            ""
        ).trim();
        setSnapshot((prev) => ({
          configured: true,
          hydrated: true,
          user: {
            id: authUser.id,
            fullName:
              prev.user?.id === authUser.id && prev.user.fullName
                ? prev.user.fullName
                : metaName || (authUser.email?.split("@")[0] ?? "Account"),
            email: prev.user?.email || authUser.email || "",
            avatarUrl:
              prev.user?.avatarUrl ??
              (typeof authUser.user_metadata?.avatar_url === "string"
                ? authUser.user_metadata.avatar_url
                : null),
            headline: prev.user?.headline ?? "",
            onboardingCompleted:
              prev.user?.onboardingCompleted ??
              authUser.user_metadata?.onboarding_completed === true,
          },
        }));
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  const signOut = React.useCallback(async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      const supabase = tryCreateBrowserSupabaseClient();
      if (supabase) {
        await supabase.auth.signOut();
      }
      setSnapshot((prev) => ({
        ...prev,
        hydrated: true,
        user: null,
      }));
      await signOutAction();
    } catch {
      router.push("/auth");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }, [router, signingOut]);

  const value = React.useMemo<UserSessionContextValue>(
    () => ({
      ...snapshot,
      signingOut,
      signOut,
      setSnapshot,
    }),
    [snapshot, signingOut, signOut]
  );

  return (
    <UserSessionContext.Provider value={value}>
      {children}
    </UserSessionContext.Provider>
  );
}

/**
 * Tiny client bridge rendered inside `<Suspense fallback={null}>` by the
 * Server Component `UserSessionHydrator` in `app/layout.tsx`.
 */
export function UserSessionSync({ state }: { state: UserSessionSnapshot }) {
  const { setSnapshot } = React.useContext(UserSessionContext);
  const { configured, hydrated, user } = state;
  const userId = user?.id;
  const fullName = user?.fullName;
  const email = user?.email;
  const avatarUrl = user?.avatarUrl ?? null;
  const headline = user?.headline;
  const onboardingCompleted = user?.onboardingCompleted;

  React.useEffect(() => {
    setSnapshot({
      configured,
      hydrated,
      user:
        userId !== undefined
          ? {
              id: userId,
              fullName: fullName ?? "",
              email: email ?? "",
              avatarUrl,
              headline: headline ?? "",
              onboardingCompleted: Boolean(onboardingCompleted),
            }
          : null,
    });
  }, [
    setSnapshot,
    configured,
    hydrated,
    userId,
    fullName,
    email,
    avatarUrl,
    headline,
    onboardingCompleted,
  ]);

  return null;
}

export function useUserSession(): UserSessionContextValue {
  return React.useContext(UserSessionContext);
}
