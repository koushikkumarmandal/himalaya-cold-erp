import Link from "next/link";
import { ArrowLeft, Snowflake } from "lucide-react";

export default function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-md text-center">
        <div className="mx-auto mb-6 flex size-14 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-600 to-brand-800 shadow-lg shadow-brand-900/20">
          <Snowflake className="size-7 text-white" />
        </div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">Error 404</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">This page is not in cold storage</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">The page you requested does not exist or may have been moved. Go back to the operations dashboard to continue.</p>
        <Link href="/dashboard" className="mt-6 inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-5 text-sm font-medium text-primary-foreground shadow-sm hover:bg-brand-700">
          <ArrowLeft className="size-4" /> Back to dashboard
        </Link>
      </div>
    </div>
  );
}
