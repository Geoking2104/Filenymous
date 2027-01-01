import type { ComponentProps } from "react";

export function Field({ label, ...props }: { label: string } & ComponentProps<"input">) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block">{label}</span>
      <input className="w-full rounded border px-2 py-1" {...props} />
    </label>
  );
}

export function Area({ label, ...props }: { label: string } & ComponentProps<"textarea">) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block">{label}</span>
      <textarea className="w-full rounded border px-2 py-1" {...props} />
    </label>
  );
}
