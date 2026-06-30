"use client";

import { useState, useEffect, type FormEvent } from "react";

interface SimplePasswordGateProps {
  children: React.ReactNode;
}

const LEGACY_AUTH_KEY = "innate-main-auth";

export default function SimplePasswordGate({ children }: SimplePasswordGateProps) {
  const [authenticated, setAuthenticated] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let cancelled = false;

    // Pre-cookie versions of this gate kept a permanent localStorage flag.
    try {
      localStorage.removeItem(LEGACY_AUTH_KEY);
    } catch {
      // localStorage unavailable (e.g. blocked) — nothing to clean up.
    }

    async function checkSession() {
      try {
        const res = await fetch("/api/site-auth", {
          method: "GET",
          cache: "no-store",
          credentials: "include",
        });
        const data = await res.json();
        if (!cancelled && data?.authenticated) {
          setAuthenticated(true);
        }
      } catch {
        // Not authenticated; the form below handles login.
      } finally {
        if (!cancelled) setChecking(false);
      }
    }

    void checkSession();

    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const res = await fetch("/api/site-auth", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });

      const data = await res.json();

      if (data.success) {
        setAuthenticated(true);
      } else {
        setError(data.error || "Invalid password");
      }
    } catch {
      setError("Failed to authenticate. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  if (checking) {
    return (
      <div className="min-h-screen bg-cream flex items-center justify-center">
        <p className="text-gray-500 font-body">Loading...</p>
      </div>
    );
  }

  if (authenticated) {
    return <>{children}</>;
  }

  return (
    <div className="min-h-screen bg-cream flex items-center justify-center">
      <div className="bg-white p-8 shadow-lg w-full max-w-sm">
        <div className="flex items-center justify-center mb-6">
          <div className="w-10 h-10 bg-primary flex items-center justify-center">
            <span className="text-white font-display text-xl font-bold">
              IA
            </span>
          </div>
        </div>
        <h1 className="font-display text-2xl text-center text-primary mb-2">
          Innate AI Intelligence Hub
        </h1>
        <p className="text-sm text-gray-500 text-center mb-6 font-body">
          Enter your password to continue
        </p>
        <form onSubmit={handleSubmit}>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password"
            className="w-full px-4 py-3 border border-gray-200 font-body text-sm focus:outline-none focus:border-primary transition-colors"
            autoFocus
          />
          {error && (
            <p className="text-red-600 text-sm mt-2 font-body">{error}</p>
          )}
          <button
            type="submit"
            disabled={loading || !password}
            className="w-full mt-4 bg-primary text-white py-3 font-body text-sm font-medium hover:bg-primary-forest transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {loading ? "Authenticating..." : "Sign In"}
          </button>
        </form>
      </div>
    </div>
  );
}
