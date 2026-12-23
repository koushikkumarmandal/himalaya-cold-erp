"use client";

import * as React from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { ArrowRight, Boxes, CircleDollarSign, Eye, EyeOff, HandCoins, Loader2, LockKeyhole, Mail, ScrollText, ShieldCheck, Snowflake, Truck, Warehouse } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { loginSchema } from "@/lib/validations";
import { cn } from "@/lib/utils";

const FEATURES = [
  { icon: ScrollText, title: "Digital potato bonds", text: "Season-wise numbering, QR codes and printable bonds." },
  { icon: Warehouse, title: "Live storage occupancy", text: "Shed, chamber and floor-level capacity control." },
  { icon: Boxes, title: "Packet traceability", text: "Every packet tracked from loading to release." },
  { icon: Truck, title: "Gate & truck movements", text: "Entry, exit and printable gate passes." },
  { icon: CircleDollarSign, title: "Billing & collections", text: "Invoices, advances, outstanding and receipts." },
  { icon: HandCoins, title: "Farmer loans", text: "Interest rules, repayments and adjustments." },
];

const DEMOS = [
  { label: "Super Admin", email: "admin@himalayacold.in", tone: "bg-emerald-400/15 text-emerald-200 border-emerald-300/20" },
  { label: "Manager", email: "manager@himalayacold.in", tone: "bg-sky-400/15 text-sky-200 border-sky-300/20" },
  { label: "Accountant", email: "accounts@himalayacold.in", tone: "bg-violet-400/15 text-violet-200 border-violet-300/20" },
  { label: "Gate Operator", email: "gate@himalayacold.in", tone: "bg-amber-400/15 text-amber-200 border-amber-300/20" },
];

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  function useDemo(demoEmail: string) {
    setEmail(demoEmail);
    setPassword("Admin@123");
    setError(null);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Enter a valid email and password");
      return;
    }
    setLoading(true);
    try {
      const res = await signIn("credentials", { redirect: false, email: parsed.data.email, password: parsed.data.password });
      if (res?.error) {
        setError(res.error === "CredentialsSignin" ? "Email or password is incorrect. Check your details and try again." : res.error);
        setLoading(false);
        return;
      }
      const params = new URLSearchParams(window.location.search);
      const callback = params.get("callbackUrl");
      const target = callback && callback.startsWith("/") && !callback.startsWith("//") ? callback : "/dashboard";
      router.replace(target);
      router.refresh();
    } catch {
      setError("Cannot reach the server. Check your connection and try again.");
      setLoading(false);
    }
  }

  return (
    <div className="grid min-h-screen bg-background lg:grid-cols-[1.04fr_0.96fr]">
      {/* Brand panel */}
      <section className="relative hidden overflow-hidden bg-[#0b1730] text-white lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute -left-28 -top-28 size-[520px] rounded-full bg-brand-500/30 blur-3xl" />
          <div className="absolute -bottom-40 -right-24 size-[460px] rounded-full bg-emerald-500/20 blur-3xl" />
          <div className="absolute inset-0 opacity-[0.07]" style={{ backgroundImage: "radial-gradient(circle at 1px 1px, white 1px, transparent 0)", backgroundSize: "28px 28px" }} />
        </div>
        <div className="relative z-10 flex flex-col px-12 py-10 xl:px-16">
          <div className="flex items-center gap-3">
            <span className="relative flex size-11 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-400 via-brand-600 to-brand-800 shadow-lg shadow-brand-950/50 ring-1 ring-white/20">
              <Snowflake className="size-6 text-white" />
              <span className="absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-[#0b1730] bg-emerald-400" />
            </span>
            <div>
              <p className="text-base font-bold leading-tight tracking-tight">Himalaya Cold Storage</p>
              <p className="text-[10px] font-medium uppercase tracking-[0.22em] text-blue-200/70">Potato Cold Storage ERP</p>
            </div>
          </div>

          <div className="mt-14 max-w-xl xl:mt-20">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.06] px-3 py-1 text-[11px] font-medium text-blue-100/90 backdrop-blur">
              <span className="size-1.5 rounded-full bg-emerald-400" /> Built for Indian cold storage businesses
            </span>
            <h1 className="mt-5 text-balance text-[40px] font-semibold leading-[1.08] tracking-tight xl:text-[46px]">
              Every bag, bond and rupee — under one roof.
            </h1>
            <p className="mt-5 max-w-lg text-[15px] leading-relaxed text-blue-100/70">
              Run farmer registration, potato deposits, shed allocation, truck loading, releases, billing, loans and reports from one operational control room.
            </p>
          </div>

          <div className="mt-10 grid max-w-2xl grid-cols-2 gap-3 xl:mt-12">
            {FEATURES.map((f) => (
              <div key={f.title} className="group rounded-xl border border-white/[0.08] bg-white/[0.04] p-3.5 backdrop-blur-sm transition-colors hover:bg-white/[0.07]">
                <div className="flex items-center gap-2.5">
                  <span className="flex size-8 items-center justify-center rounded-lg bg-blue-400/15 text-blue-200 ring-1 ring-blue-300/10"><f.icon className="size-4" /></span>
                  <p className="text-[13px] font-semibold text-white">{f.title}</p>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-blue-100/60">{f.text}</p>
              </div>
            ))}
          </div>
        </div>
        <div className="relative z-10 flex items-center justify-between border-t border-white/[0.07] px-12 py-5 text-[11px] text-blue-100/50 xl:px-16">
          <span>Season-wise records · Ledger-backed inventory · Role-based access</span>
          <span className="inline-flex items-center gap-1.5"><ShieldCheck className="size-3.5 text-emerald-300/80" /> Secure by design</span>
        </div>
      </section>

      {/* Form panel */}
      <section className="flex flex-col justify-center px-5 py-10 sm:px-10 lg:px-14 xl:px-20">
        <div className="mx-auto w-full max-w-[420px]">
          <div className="mb-9 flex items-center gap-3 lg:hidden">
            <span className="flex size-10 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-800 shadow-md"><Snowflake className="size-5 text-white" /></span>
            <div>
              <p className="text-sm font-bold leading-tight">Himalaya Cold Storage</p>
              <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">Potato Cold Storage ERP</p>
            </div>
          </div>

          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">Welcome back</p>
          <h2 className="mt-2 text-[28px] font-semibold tracking-tight text-foreground">Sign in to your workspace</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">Use your staff account to manage daily cold storage operations.</p>

          <form onSubmit={onSubmit} className="mt-8 space-y-4" noValidate>
            <div className="space-y-1.5">
              <Label htmlFor="email">Email address</Label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input id="email" type="email" autoComplete="email" placeholder="you@himalayacold.in" value={email} onChange={(e) => setEmail(e.target.value)} className="h-11 pl-10" required />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">Password</Label>
              <div className="relative">
                <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input id="password" type={showPassword ? "text" : "password"} autoComplete="current-password" placeholder="Enter your password" value={password} onChange={(e) => setPassword(e.target.value)} className="h-11 px-10" required />
                <button type="button" onClick={() => setShowPassword((s) => !s)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground transition-colors hover:text-foreground" aria-label={showPassword ? "Hide password" : "Show password"}>
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[13px] leading-relaxed text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                {error}
              </div>
            )}

            <Button type="submit" size="lg" className="mt-1 h-11 w-full text-sm shadow-md shadow-primary/20" disabled={loading}>
              {loading ? <><Loader2 className="size-4 animate-spin" /> Signing in…</> : <>Sign in to dashboard <ArrowRight className="size-4" /></>}
            </Button>
          </form>

          <div className="mt-8">
            <div className="relative">
              <div className="absolute inset-0 flex items-center"><span className="w-full border-t border-border" /></div>
              <div className="relative flex justify-center"><span className="bg-background px-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">Demo staff accounts</span></div>
            </div>
            <p className="mt-3 text-center text-xs text-muted-foreground">Select a role to fill the demo credentials. Password: <span className="font-mono font-medium text-foreground">Admin@123</span></p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {DEMOS.map((d) => (
                <button
                  key={d.email}
                  type="button"
                  onClick={() => useDemo(d.email)}
                  className={cn("flex items-center justify-between rounded-lg border border-border bg-card px-3 py-2 text-left text-xs font-medium text-foreground shadow-sm transition-all hover:border-primary/40 hover:bg-muted/60")}
                >
                  {d.label}
                  <ArrowRight className="size-3.5 text-muted-foreground" />
                </button>
              ))}
            </div>
            <p className="mt-3 text-center text-[11px] leading-relaxed text-muted-foreground">Accounts use role-based access. Other seeded roles: Warehouse Supervisor, Loading Operator and Unloading Operator.</p>
          </div>

          <p className="mt-9 text-center text-[11px] text-muted-foreground">Protected by secure sessions, rate-limited sign-in and server-side permissions.</p>
        </div>
      </section>
    </div>
  );
}
