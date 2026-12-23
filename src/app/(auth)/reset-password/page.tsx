import type { Metadata } from "next";
import { AuthCardFrame } from "@/components/auth/AuthCardFrame";
import { ResetPasswordCard } from "@/components/auth/ResetPasswordCard";

export const metadata: Metadata = {
  title: "Set a new password",
  robots: { index: false, follow: false },
};

export default function ResetPasswordPage() {
  return (
    <AuthCardFrame>
      <ResetPasswordCard />
    </AuthCardFrame>
  );
}
