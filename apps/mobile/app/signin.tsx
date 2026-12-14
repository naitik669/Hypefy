import { AuthCard } from "@/auth/AuthCard";
import { Gate } from "@/auth/Gate";

/** /signin, as the web has it: behind the invite wall, as the web's is. */
export default function SignIn() {
  return (
    <Gate>
      <AuthCard mode="signin" />
    </Gate>
  );
}
