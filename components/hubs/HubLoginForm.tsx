"use client";

import { useState } from "react";

interface HubLoginFormProps {
  nextPath: string;
}

export default function HubLoginForm({ nextPath }: HubLoginFormProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error || "Login failed");
      }
      window.location.assign(nextPath || "/home");
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : "Login failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="w-full max-w-sm space-y-4">
      <div>
        <label className="block text-[10px] uppercase tracking-[0.22em] font-bold text-primary/45 mb-1">
          Email
        </label>
        <input
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          autoComplete="email"
          className="w-full border border-primary/15 bg-white px-3 py-2 text-sm text-primary outline-none focus:border-primary/40"
          required
        />
      </div>
      <div>
        <label className="block text-[10px] uppercase tracking-[0.22em] font-bold text-primary/45 mb-1">
          Password
        </label>
        <input
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="current-password"
          className="w-full border border-primary/15 bg-white px-3 py-2 text-sm text-primary outline-none focus:border-primary/40"
          required
        />
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
      <button
        type="submit"
        disabled={submitting}
        className="w-full bg-primary text-white px-4 py-2 text-[10px] uppercase tracking-[0.22em] font-bold disabled:opacity-50"
      >
        {submitting ? "Signing in..." : "Sign In"}
      </button>
    </form>
  );
}
