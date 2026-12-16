import { DesktopSettingsNav } from "@/components/settings/DesktopSettingsNav";

/**
 * Every Settings page, with its sections listed down the left on a desktop
 * (ST1). The list is display:none below lg and on touch screens, so phones
 * see each page exactly as before.
 */
export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <DesktopSettingsNav />
      {children}
    </>
  );
}
