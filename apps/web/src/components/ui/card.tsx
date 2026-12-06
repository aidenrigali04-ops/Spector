import { cn } from "@/lib/cn";
import type { ComponentProps } from "react";

/** A surface: card colour, hairline border, 10px radius, no shadow. Slots are optional. */
export function Card({ className, ...props }: ComponentProps<"div">) {
  return (
    <div className={cn("flex flex-col rounded-control border border-border bg-card text-card-foreground", className)} {...props} />
  );
}

export function CardHeader({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex flex-col gap-1 px-5 pt-5", className)} {...props} />;
}

/** The card's heading. Defaults to an h3; pass `as` to fit the page's outline. */
export function CardTitle({
  as: Tag = "h3",
  className,
  ...props
}: ComponentProps<"h3"> & { as?: "h2" | "h3" | "h4" }) {
  return <Tag className={cn("text-base leading-6 font-medium tracking-headline", className)} {...props} />;
}

export function CardDescription({ className, ...props }: ComponentProps<"p">) {
  return <p className={cn("text-sm leading-6 text-muted-foreground", className)} {...props} />;
}

export function CardBody({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("px-5 py-4 text-sm leading-6", className)} {...props} />;
}

export function CardFooter({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex items-center gap-2 border-t border-border px-5 py-3", className)} {...props} />;
}
