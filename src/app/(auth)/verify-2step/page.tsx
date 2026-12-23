import { CodeScreen } from "@/components/auth/CodeScreen";

/** "Email me a code" lands here. The address is older than the screen, and emails in flight use it. */
export default async function SignInCodePage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string }>;
}) {
  const { email } = await searchParams;
  return <CodeScreen kind="signin" email={email ?? ""} />;
}
