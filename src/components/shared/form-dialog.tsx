"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function FormDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  onSubmit,
  loading,
  submitLabel = "Save",
  cancelLabel = "Cancel",
  wide,
  error,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  onSubmit?: () => void;
  loading?: boolean;
  submitLabel?: string;
  cancelLabel?: string;
  wide?: boolean;
  error?: string | null;
}) {
  return (
    <Dialog open={open} onOpenChange={(v) => !loading && onOpenChange(v)}>
      <DialogContent className={cn("max-h-[92vh] overflow-y-auto", wide ? "max-w-3xl" : "max-w-xl")}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {onSubmit ? (
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              onSubmit();
            }}
          >
            <div className="space-y-5">{children}</div>
            {error && <p className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[13px] text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300">{error}</p>}
            <DialogFooter className="mt-6">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>{cancelLabel}</Button>
              <Button type="submit" disabled={loading}>{loading && <Loader2 className="size-4 animate-spin" />}{submitLabel}</Button>
            </DialogFooter>
          </form>
        ) : (
          <>
            <div className="space-y-5">{children}</div>
            {footer && <DialogFooter className="mt-6">{footer}</DialogFooter>}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
