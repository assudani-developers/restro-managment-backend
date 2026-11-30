import { BRAND } from "@/lib/brand";
import { cn } from "@/lib/utils";

export function Logo({
  className,
  size = 36,
  showText = false,
}: {
  className?: string;
  size?: number;
  showText?: boolean;
}) {
  return (
    <div className={cn("inline-flex items-center gap-2.5", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={BRAND.logo} alt={showText ? "" : BRAND.name} style={{ width: size, height: size }} className="shrink-0 rounded-lg bg-white object-contain" />
      {showText && <span className="text-lg font-bold tracking-tight text-slate-900">{BRAND.name}</span>}
    </div>
  );
}

/** Mark with the product name, for sign-in and public pages. */
export function LogoFull({ className }: { className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={BRAND.logoFull} alt={BRAND.name} className={cn("h-auto rounded-2xl bg-white object-contain", className)} />;
}
