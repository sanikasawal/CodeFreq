"use client";

// src/components/Dock.tsx — the global bottom nav, now built on the Magic UI Dock
// (macOS magnify). Keeps our icons + routes, recolored to the 2-color scheme.
// Items: Connect GitHub · Stations · Drops · Today's summary.

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Dock as MagicDock, DockIcon } from "@/components/ui/magic-dock";

export type DockProps = { onConnectGitHub?: () => void };

export function Dock({ onConnectGitHub }: DockProps) {
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const connect = () =>
    onConnectGitHub ? onConnectGitHub() : router.push("/?connect=1");
  const stationsActive = pathname === "/" || pathname.startsWith("/station");

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-5 z-40 flex justify-center">
      <MagicDock
        className="pointer-events-auto border-hairline bg-canvas/85 text-[#e03f4f] shadow-[0_10px_34px_-12px_rgba(224,63,79,0.35)] backdrop-blur-md"
        iconSize={44}
        iconMagnification={70}
        iconDistance={150}
      >
        <DockIcon
          onClick={connect}
          title="Connect GitHub"
          aria-label="Connect GitHub"
          className="hover:bg-[#e03f4f]/10"
        >
          <IconGit />
        </DockIcon>
        <DockLink href="/" active={stationsActive} label="Stations">
          <IconTower />
        </DockLink>
        <DockLink href="/drops" active={pathname.startsWith("/drops")} label="Drops">
          <IconMic />
        </DockLink>
        <DockLink
          href="/today"
          active={pathname.startsWith("/today")}
          label="Today's summary"
        >
          <IconBroadcast />
        </DockLink>
      </MagicDock>
    </div>
  );
}

function DockLink({
  href,
  active,
  label,
  children,
}: {
  href: string;
  active: boolean;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <DockIcon
      title={label}
      aria-label={label}
      className={active ? "bg-[#e03f4f]/12" : "hover:bg-[#e03f4f]/10"}
    >
      <Link
        href={href}
        aria-current={active ? "page" : undefined}
        className="grid h-full w-full place-items-center"
      >
        {children}
      </Link>
    </DockIcon>
  );
}

// ── icons (currentColor, sized relative so they magnify with the dock icon) ──
const S = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.7,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  className: "h-3/5 w-3/5",
};
function IconGit() {
  return (
    <svg {...S} aria-hidden>
      <circle cx="6" cy="6" r="2.4" />
      <circle cx="6" cy="18" r="2.4" />
      <circle cx="18" cy="9" r="2.4" />
      <path d="M6 8.4v7.2M18 11.4c0 3-2.4 4.6-6 4.6" />
    </svg>
  );
}
function IconTower() {
  return (
    <svg {...S} aria-hidden>
      <path d="M12 13v8M8.5 21h7M5 8a7 7 0 0 1 14 0M8 8a4 4 0 0 1 8 0" />
      <circle cx="12" cy="8" r="1.3" />
    </svg>
  );
}
function IconMic() {
  return (
    <svg {...S} aria-hidden>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </svg>
  );
}
function IconBroadcast() {
  return (
    <svg {...S} aria-hidden>
      <circle cx="12" cy="12" r="2.2" />
      <path d="M6.3 6.3a8 8 0 0 0 0 11.4M17.7 6.3a8 8 0 0 1 0 11.4M9.2 9.2a4 4 0 0 0 0 5.6M14.8 9.2a4 4 0 0 1 0 5.6" />
    </svg>
  );
}
