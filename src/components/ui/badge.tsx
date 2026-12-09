import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset whitespace-nowrap",
  {
    variants: {
      variant: {
        default: "bg-brand-100 text-brand-700 ring-brand-600/20",
        slate: "bg-slate-100 text-slate-600 ring-slate-500/20",
        teal: "bg-teal-100 text-teal-700 ring-teal-600/20",
        amber: "bg-amber-100 text-amber-700 ring-amber-600/20",
        indigo: "bg-indigo-100 text-indigo-700 ring-indigo-600/20",
        rose: "bg-rose-100 text-rose-700 ring-rose-600/20",
        emerald: "bg-emerald-100 text-emerald-700 ring-emerald-600/20",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants };
