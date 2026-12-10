"use client";

import { useState, type FormEvent } from "react";
import { ArrowLeft, Loader2 } from "lucide-react";

const API = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000/api/v1";

interface Toast { message: string; error?: boolean; }

function ToastMessage({ toast, onDismiss }: { toast: Toast; onDismiss: () => void }) {
  return <div className={`toast ${toast.error ? "error" : ""}`}><p>{toast.message}</p></div>;
}

export default function ForgotPasswordPage() {
  const [submitting, setSubmitting] = useState(false);
  const [contactMethod, setContactMethod] = useState<"" | "EMAIL" | "TELEGRAM">("");
  const [toast, setToast] = useState<Toast | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setToast(null);

    const formData = new FormData(event.currentTarget);
    const employeeId = formData.get("employeeId") as string;
    const contactMethod = formData.get("contactMethod") as string;
    const contactAddress = formData.get("contactAddress") as string;

    try {
      const res = await fetch(`${API}/password-resets/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ employeeId, contactMethod, contactAddress }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const message = Array.isArray(data?.message) ? data.message.join(" ") : data?.message;
        throw new Error(message ?? `The request could not be submitted (${res.status}).`);
      }
      if (!data?.success) throw new Error("The reset request was not accepted. Please try again or contact HR.");
      setToast({ message: data.message ?? "Your request has been sent to the hospital administrators for review." });
    } catch (error) {
      setToast({ message: (error as Error).message, error: true });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="login-screen">
      <section className="login-visual">
        <div className="login-brand">
          <img src="/hayat-logo-transparent.png" alt="Hayat Hospital logo" className="login-brand-logo" />
          <div>
            <strong>HAYAT HOSPITAL</strong>
            <span>Care starts with our people</span>
          </div>
        </div>
        <div className="login-copy">
          <div className="eyebrow">Password reset</div>
          <h1>Request a new password</h1>
          <p>Submit your employee ID and contact information. An administrator will review your request and send you a new password.</p>
        </div>
        <div className="login-note">Hospital operations &amp; leave portal · Addis Ababa, Ethiopia</div>
      </section>
      <section className="login-form-side">
        <form className="login-form" onSubmit={handleSubmit}>
          <div className="eyebrow">Password reset request</div>
          <h2>Forgot your password?</h2>
          <p>Enter your employee ID and preferred contact method to request a password reset.</p>
          
          <div className="field">
            <input
              className="input"
              name="employeeId"
              type="text"
              required
              minLength={10}
              maxLength={24}
              pattern="^HH/EMP/\d{3,}$"
              placeholder="e.g. HH/EMP/001"
              disabled={submitting}
              aria-label="Employee ID"
            />
          </div>

          <div className="field">
            <select className="select" name="contactMethod" value={contactMethod} onChange={(event) => setContactMethod(event.target.value as "" | "EMAIL" | "TELEGRAM")} required disabled={submitting} aria-label="Contact method">
              <option value="">Select contact method</option>
              <option value="TELEGRAM">Telegram username</option>
              <option value="EMAIL">Email address</option>
            </select>
          </div>

          <div className="field">
            <input
              className="input"
              name="contactAddress"
              type={contactMethod === "EMAIL" ? "email" : "text"}
              required
              minLength={contactMethod === "TELEGRAM" ? 5 : 3}
              maxLength={255}
              pattern={contactMethod === "TELEGRAM" ? "^@?[A-Za-z0-9_]{5,32}$" : undefined}
              placeholder={contactMethod === "EMAIL" ? "Enter your email address" : contactMethod === "TELEGRAM" ? "Enter your Telegram username" : "Select a contact method first"}
              disabled={submitting}
              aria-label="Contact address"
            />
          </div>

          <button
            className={`button ${submitting ? "!bg-teal-800 !text-white !opacity-90 !cursor-wait" : ""}`}
            type="submit"
            disabled={submitting}
          >
            {submitting ? <><Loader2 size={15} className="animate-spin" /> Submitting…</> : <>Submit request <ArrowLeft size={15} className="rotate-180" /></>}
          </button>

          <div className="login-foot">
            <a href="/" className="link-button">Back to login</a>
          </div>
        </form>
      </section>
      {toast && <ToastMessage toast={toast} onDismiss={() => setToast(null)} />}
    </main>
  );
}
