import { router } from "expo-router";
import { Welcome } from "@/onboarding/Welcome";

/** The signed-out front door, as the web has it at /onboarding on a phone. */
export default function Onboarding() {
  return <Welcome onStart={() => router.push("/signup")} onSignIn={() => router.push("/signin")} />;
}
