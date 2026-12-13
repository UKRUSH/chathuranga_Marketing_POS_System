import type { ComponentProps, ReactNode } from "react";
import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

const styles = {
  info: { cls: "border-primary/30 bg-primary/8", icon: Info, iconCls: "text-primary" },
  success: { cls: "border-success/35 bg-success/10", icon: CircleCheck, iconCls: "text-success" },
  warning: { cls: "border-warning/50 bg-warning/12", icon: TriangleAlert, iconCls: "text-warning" },
  error: { cls: "border-destructive/35 bg-destructive/8", icon: CircleAlert, iconCls: "text-destructive" },
} as const;

export function Alert({
  variant = "info",
  title,
  children,
  className,
  ...props
}: Omit<ComponentProps<"div">, "title"> & { variant?: keyof typeof styles; title?: ReactNode }) {
  const { cls, icon: Icon, iconCls } = styles[variant];
  return (
    <div
      role={variant === "error" ? "alert" : "status"}
      className={cn("flex gap-3 rounded-2xl border p-4 text-sm backdrop-blur-md", cls, className)}
      {...props}
    >
      <Icon className={cn("mt-0.5 size-4 shrink-0", iconCls)} aria-hidden />
      <div className="grid gap-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className="text-foreground/85">{children}</div>}
      </div>
    </div>
  );
}
