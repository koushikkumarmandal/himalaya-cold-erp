"use client";

import { Download, FileText, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type DocType = "bond" | "receipt" | "invoice" | "gate-pass";

export function DocumentLinks({
  type,
  id,
  thermal = false,
  size = "sm",
  className,
}: {
  type: DocType;
  id: number;
  thermal?: boolean;
  size?: "sm" | "icon-sm" | "default";
  className?: string;
}) {
  const base = `/api/documents/${type}/${id}`;
  if (size === "icon-sm") {
    return (
      <div className={cn("flex items-center gap-1", className)} onClick={(e) => e.stopPropagation()}>
        <Button variant="ghost" size="icon-sm" asChild title="Open A4 PDF">
          <a href={`${base}?format=a4`} target="_blank" rel="noreferrer"><FileText /></a>
        </Button>
        {thermal && (
          <Button variant="ghost" size="icon-sm" asChild title="Thermal receipt PDF">
            <a href={`${base}?format=thermal`} target="_blank" rel="noreferrer"><Printer /></a>
          </Button>
        )}
      </div>
    );
  }
  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)} onClick={(e) => e.stopPropagation()}>
      <Button variant="outline" size={size} asChild>
        <a href={`${base}?format=a4`} target="_blank" rel="noreferrer"><Download /> A4 PDF</a>
      </Button>
      {thermal && (
        <Button variant="outline" size={size} asChild>
          <a href={`${base}?format=thermal`} target="_blank" rel="noreferrer"><Printer /> Thermal</a>
        </Button>
      )}
    </div>
  );
}
