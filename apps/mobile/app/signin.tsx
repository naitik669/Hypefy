import { useLocalSearchParams } from "expo-router";
import { AddAccount } from "@/auth/AddAccount";
import { AuthCard } from "@/auth/AuthCard";
import { Gate } from "@/auth/Gate";

/** /signin, as the web has it: behind the invite wall, as the web's is. `?add=1` lists the accounts already here. */
export default function SignIn() {
  const { add } = useLocalSearchParams<{ add?: string }>();
  return <Gate>{add === "1" ? <AddAccount /> : <AuthCard mode="signin" />}</Gate>;
}
