import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-control border text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60",
  {
    variants: {
      variant: {
        primary: "border-transparent bg-accent text-accent-fg hover:bg-accent-hover",
        secondary: "border-line-strong bg-surface text-fg hover:bg-hover",
        ghost: "border-transparent bg-transparent text-fg hover:bg-hover",
        danger: "border-danger bg-surface text-danger hover:bg-danger-soft",
      },
      size: {
        md: "min-h-11 px-4 sm:min-h-10",
        sm: "min-h-9 px-3",
        icon: "size-11 sm:size-10",
      },
    },
    defaultVariants: { variant: "secondary", size: "md" },
  },
);

export function Button({
  className,
  variant,
  size,
  type = "button",
  ...props
}: ComponentProps<"button"> & VariantProps<typeof buttonVariants>) {
  return (
    <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />
  );
}
