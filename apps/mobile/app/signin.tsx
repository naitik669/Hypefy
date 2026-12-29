import { useLocalSearchParams } from "expo-router";
import { AddAccount } from "@/auth/AddAccount";
import { AuthCard } from "@/auth/AuthCard";

/**
 * /signin, as the web has it: in front of the invite wall, because a member is
 * already in. A new account Google starts here meets the wall at
 * /setup-profile. `?add=1` lists the accounts already here.
 */
export default function SignIn() {
  const { add } = useLocalSearchParams<{ add?: string }>();
  return add === "1" ? <AddAccount /> : <AuthCard mode="signin" />;
}
