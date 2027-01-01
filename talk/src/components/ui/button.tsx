import type { ComponentProps } from "react";

export function Button({ className = "", ...props }: ComponentProps<"button">) {
  return <button className={`rounded px-3 py-2 text-sm ${className}`} {...props} />;
}

export const buttonVariants = () => "";
