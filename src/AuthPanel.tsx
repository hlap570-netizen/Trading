"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { getSupabaseClient, isSupabaseConfigured } from "./supabase";

interface AuthPanelProps {
  serviceError?: string;
}

export default function AuthPanel({ serviceError = "" }: AuthPanelProps) {
  const router = useRouter();
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured) return;

    let active = true;
    const supabase = getSupabaseClient();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active && session) router.replace("/");
    });

    void supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) {
        console.error("Could not check the Supabase session on the sign-in page.", error);
        setError("Your sign-in session could not be checked. Please try again.");
      } else if (data.session) {
        router.replace("/");
      }
    }).catch((error: unknown) => {
      if (!active) return;
      console.error("Could not check the Supabase session on the sign-in page.", error);
      setError("Your sign-in session could not be checked. Please try again.");
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [router]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setIsSubmitting(true);

    try {
      const supabase = getSupabaseClient();
      const result = isSignUp
        ? await supabase.auth.signUp({ email, password })
        : await supabase.auth.signInWithPassword({ email, password });

      if (result.error) {
        setError(result.error.message);
      } else if (isSignUp && !result.data.session) {
        setMessage("Check your email to confirm your account, then sign in.");
      }
    } catch (submitError) {
      console.error("Could not authenticate with Supabase.", submitError);
      setError("Authentication could not be completed. Check your connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="auth-screen">
      <section className="auth-card" aria-labelledby="auth-title">
        <a className="brand auth-brand" href="/" aria-label="Northstar home">
          <span className="brand-mark">N</span>
          <span>northstar<span className="brand-period">.</span></span>
        </a>
        <p className="eyebrow">PAPER TRADING</p>
        <h1 id="auth-title">{isSignUp ? "Create your account" : "Welcome back"}</h1>
        <p className="auth-description">Sign in to sync your simulated portfolio and paper orders.</p>

        {(serviceError || !isSupabaseConfigured) && (
          <p className="auth-error" role="alert">
            {serviceError || "Supabase is not configured. Add the project URL and publishable key to .env.local, then restart the app."}
          </p>
        )}
        {error && <p className="auth-error" role="alert">{error}</p>}
        {message && <p className="auth-message" role="status">{message}</p>}

        <form className="auth-form" onSubmit={submit}>
          <label htmlFor="auth-email">Email</label>
          <input
            id="auth-email"
            autoComplete="email"
            type="email"
            required
            disabled={!isSupabaseConfigured || isSubmitting}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <label htmlFor="auth-password">Password</label>
          <input
            id="auth-password"
            autoComplete={isSignUp ? "new-password" : "current-password"}
            type="password"
            minLength={6}
            required
            disabled={!isSupabaseConfigured || isSubmitting}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          <button className="auth-submit" type="submit" disabled={!isSupabaseConfigured || isSubmitting}>
            {isSubmitting ? "Please wait…" : isSignUp ? "Create account" : "Sign in"}
          </button>
        </form>

        <p className="auth-switch">
          {isSignUp ? "Already have an account?" : "New to Northstar?"}{" "}
          <button
            type="button"
            onClick={() => {
              setIsSignUp(!isSignUp);
              setError("");
              setMessage("");
            }}
          >
            {isSignUp ? "Sign in" : "Create account"}
          </button>
        </p>
        <p className="auth-disclaimer">Demo only. No real orders are placed.</p>
      </section>
    </main>
  );
}
