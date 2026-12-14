import { AuthCard } from "@/auth/AuthCard";
import { Gate } from "@/auth/Gate";

/** /signup, as the web has it: behind the invite wall, as the web's is. */
export default function SignUp() {
  return (
    <Gate>
      <AuthCard mode="signup" />
    </Gate>
  );
}
