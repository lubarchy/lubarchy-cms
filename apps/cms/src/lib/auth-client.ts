export interface AuthUserDto {
  id: string;
  name: string;
  email: string;
}

export interface AuthSessionDto {
  user: AuthUserDto;
  session: {
    id: string;
    expiresAt: string;
  };
}

async function authFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/auth${path}`, {
    ...init,
    credentials: "include",
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
    cache: "no-store",
  });

  if (!res.ok) {
    let message = `Auth request failed (${res.status})`;
    try {
      const body = (await res.json()) as { message?: string };
      if (body?.message) message = body.message;
    } catch {
      // Ignore non-JSON error responses
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}

export const authClient = {
  getSession: async (): Promise<AuthSessionDto | null> => {
    try {
      const res = await fetch("/api/auth/get-session", {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) return null;
      const data = (await res.json()) as AuthSessionDto | null;
      return data?.user ? data : null;
    } catch {
      return null;
    }
  },
  signInEmail: (body: { email: string; password: string }) =>
    authFetch<AuthSessionDto>("/sign-in/email", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  signUpEmail: (body: { name: string; email: string; password: string }) =>
    authFetch<AuthSessionDto>("/sign-up/email", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  signOut: () =>
    authFetch<{ success?: boolean }>("/sign-out", {
      method: "POST",
    }),
};
