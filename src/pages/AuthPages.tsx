import { type FormEvent, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { Button, ErrorNote, Field, Input } from "../components/ui";
import { api, ApiError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { type FieldErrors, loginSchema, registerSchema, validate } from "../lib/schemas";

function AuthShell({ title, children, footer }: { title: string; children: React.ReactNode; footer: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-4 py-12">
      <div className="mb-6 flex items-center gap-2 text-lg font-semibold text-slate-900">
        <img src="/favicon.svg" alt="" className="size-8" /> RecallDB
      </div>
      <main className="w-full max-w-sm rounded-lg bg-white p-6 shadow-sm ring-1 ring-slate-200">
        <h1 className="mb-1 text-xl font-semibold text-slate-900">{title}</h1>
        <p className="mb-5 text-sm text-slate-600">Answers grounded in your documents, with every claim cited.</p>
        {children}
      </main>
      <p className="mt-4 text-sm text-slate-600">{footer}</p>
    </div>
  );
}

function useAfterAuth() {
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;
  return () => navigate(from && from !== "/login" ? from : "/workspaces", { replace: true });
}

export function LoginPage() {
  const { signIn } = useAuth();
  const done = useAfterAuth();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = validate(loginSchema, Object.fromEntries(new FormData(e.currentTarget)));
    setError(null);
    if (!v.ok) return setErrors(v.errors);
    setErrors({});
    setBusy(true);
    try {
      signIn(await api.auth.login(v.data.email, v.data.password));
      done();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell title="Sign in" footer={<>No account? <Link className="font-medium text-brand-700 hover:underline" to="/register">Create one</Link></>}>
      <form className="space-y-4" onSubmit={onSubmit} noValidate>
        <ErrorNote error={error} />
        <Field label="Email" error={errors.email}>
          {(id, d) => <Input id={id} name="email" type="email" autoComplete="email" aria-invalid={!!errors.email} aria-describedby={d} required />}
        </Field>
        <Field label="Password" error={errors.password}>
          {(id, d) => <Input id={id} name="password" type="password" autoComplete="current-password" aria-invalid={!!errors.password} aria-describedby={d} required />}
        </Field>
        <Button type="submit" className="w-full" busy={busy}>Sign in</Button>
      </form>
    </AuthShell>
  );
}

export function RegisterPage() {
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const [errors, setErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = validate(registerSchema, Object.fromEntries(new FormData(e.currentTarget)));
    setError(null);
    if (!v.ok) return setErrors(v.errors);
    setErrors({});
    setBusy(true);
    try {
      signIn(await api.auth.register({ email: v.data.email, password: v.data.password, display_name: v.data.display_name }));
      navigate("/workspaces", { replace: true });
    } catch (err) {
      if (err instanceof ApiError) setErrors(err.fieldErrors());
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell title="Create your account" footer={<>Already registered? <Link className="font-medium text-brand-700 hover:underline" to="/login">Sign in</Link></>}>
      <form className="space-y-4" onSubmit={onSubmit} noValidate>
        <ErrorNote error={error} />
        <Field label="Name" error={errors.display_name}>
          {(id, d) => <Input id={id} name="display_name" autoComplete="name" aria-invalid={!!errors.display_name} aria-describedby={d} />}
        </Field>
        <Field label="Email" error={errors.email}>
          {(id, d) => <Input id={id} name="email" type="email" autoComplete="email" aria-invalid={!!errors.email} aria-describedby={d} />}
        </Field>
        <Field label="Password" error={errors.password} hint="At least 10 characters">
          {(id, d) => <Input id={id} name="password" type="password" autoComplete="new-password" aria-invalid={!!errors.password} aria-describedby={d} />}
        </Field>
        <Field label="Confirm password" error={errors.confirm}>
          {(id, d) => <Input id={id} name="confirm" type="password" autoComplete="new-password" aria-invalid={!!errors.confirm} aria-describedby={d} />}
        </Field>
        <Button type="submit" className="w-full" busy={busy}>Create account</Button>
      </form>
    </AuthShell>
  );
}
